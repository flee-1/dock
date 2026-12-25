use crate::state::AppState;
use crate::win32::{self, to_wide_null, SETTINGS_AUMID};
use std::fs::File;
use std::io::BufWriter;
use std::path::{Path, PathBuf};
use tauri::State;
use windows::core::PCWSTR;
use windows::Win32::Foundation::SIZE;
use windows::Win32::Graphics::Gdi::{
    DeleteObject, GetDC, GetDIBits, GetObjectW, ReleaseDC, BITMAP, BITMAPINFO, BITMAPINFOHEADER,
    BI_RGB, DIB_RGB_COLORS, HBITMAP, HDC,
};
use windows::Win32::System::Com::{CoInitializeEx, CoUninitialize, COINIT_APARTMENTTHREADED};
use windows::Win32::UI::Shell::{
    IShellItemImageFactory, SHCreateItemFromParsingName, SHGetFileInfoW, SHFILEINFOW, SHGFI_ICON,
    SHGFI_LARGEICON, SIIGBF, SIIGBF_BIGGERSIZEOK, SIIGBF_ICONONLY, SIIGBF_RESIZETOFIT,
};
use windows::Win32::UI::WindowsAndMessaging::{
    DestroyIcon, GetIconInfo, PrivateExtractIconsW, HICON, ICONINFO,
};

fn fnv1a_hex(input: &str) -> String {
    let mut hash: u64 = 0xcbf29ce484222325;
    for b in input.as_bytes() {
        hash ^= *b as u64;
        hash = hash.wrapping_mul(0x100000001b3);
    }
    format!("{:016x}", hash)
}

fn cache_path_for(dir: &Path, key: &str, ext: &str) -> PathBuf {
    dir.join(format!("{}.{}", fnv1a_hex(key), ext))
}

fn source_cache_key(path: &str) -> String {
    let lower = path.to_ascii_lowercase();
    if win32::is_uri_or_shell(&lower) {
        return format!("v2:uri:{}", lower);
    }
    if let Ok(meta) = std::fs::metadata(path) {
        let mtime = meta
            .modified()
            .ok()
            .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
            .map(|d| d.as_secs())
            .unwrap_or(0);
        return format!("v2:file:{}:{}:{}", lower, mtime, meta.len());
    }
    format!("v2:raw:{}", lower)
}

fn has_visible_pixels(rgba: &[u8]) -> bool {
    rgba.chunks_exact(4).any(|px| px[3] > 16)
}

fn hbitmap_to_rgba(hbmp: HBITMAP) -> Result<(u32, u32, Vec<u8>), String> {
    unsafe {
        let mut bm = BITMAP::default();
        let got = GetObjectW(
            hbmp,
            std::mem::size_of::<BITMAP>() as i32,
            Some(&mut bm as *mut _ as *mut _),
        );
        if got == 0 || bm.bmWidth <= 0 || bm.bmHeight <= 0 {
            return Err("Invalid bitmap dimensions.".to_string());
        }

        let width = bm.bmWidth as u32;
        let height = bm.bmHeight as u32;

        let mut bmi = BITMAPINFO {
            bmiHeader: BITMAPINFOHEADER {
                biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
                biWidth: bm.bmWidth,
                biHeight: -bm.bmHeight,
                biPlanes: 1,
                biBitCount: 32,
                biCompression: BI_RGB.0,
                ..Default::default()
            },
            ..Default::default()
        };

        let mut bgra = vec![0u8; (width * height * 4) as usize];
        let hdc: HDC = GetDC(None);
        let lines = GetDIBits(
            hdc,
            hbmp,
            0,
            height,
            Some(bgra.as_mut_ptr() as *mut _),
            &mut bmi,
            DIB_RGB_COLORS,
        );
        ReleaseDC(None, hdc);

        if lines == 0 {
            return Err("GetDIBits failed.".to_string());
        }

        let has_alpha = bgra.chunks_exact(4).any(|px| px[3] != 0);
        let mut rgba = Vec::with_capacity(bgra.len());
        for px in bgra.chunks_exact(4) {
            let (mut b, mut g, mut r, mut a) = (px[0], px[1], px[2], px[3]);
            if !has_alpha {
                a = 255;
            } else if a > 0 && a < 255 {
                let af = a as f32 / 255.0;
                r = ((r as f32 / af).min(255.0)) as u8;
                g = ((g as f32 / af).min(255.0)) as u8;
                b = ((b as f32 / af).min(255.0)) as u8;
            }
            rgba.push(r);
            rgba.push(g);
            rgba.push(b);
            rgba.push(a);
        }

        if !has_visible_pixels(&rgba) {
            return Err("Extracted icon bitmap was completely transparent.".to_string());
        }

        Ok((width, height, rgba))
    }
}

fn hicon_to_rgba(hicon: HICON) -> Result<(u32, u32, Vec<u8>), String> {
    unsafe {
        let mut info = ICONINFO::default();
        if GetIconInfo(hicon, &mut info).is_err() || info.hbmColor.0.is_null() {
            if !info.hbmMask.0.is_null() {
                let _ = DeleteObject(info.hbmMask);
            }
            if !info.hbmColor.0.is_null() {
                let _ = DeleteObject(info.hbmColor);
            }
            return Err("Icon bitmap unavailable.".to_string());
        }
        let res = hbitmap_to_rgba(info.hbmColor);
        let _ = DeleteObject(info.hbmColor);
        if !info.hbmMask.0.is_null() {
            let _ = DeleteObject(info.hbmMask);
        }
        res
    }
}

fn save_png(path: &Path, width: u32, height: u32, rgba: &[u8]) -> Result<(), String> {
    let file = File::create(path).map_err(|e| e.to_string())?;
    let w = BufWriter::new(file);
    let mut encoder = png::Encoder::new(w, width, height);
    encoder.set_color(png::ColorType::Rgba);
    encoder.set_depth(png::BitDepth::Eight);
    let mut writer = encoder.write_header().map_err(|e| e.to_string())?;
    writer.write_image_data(rgba).map_err(|e| e.to_string())
}

fn extract_via_shell_factory(path: &str, flags: SIIGBF) -> Result<(u32, u32, Vec<u8>), String> {
    unsafe {
        let hr = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
        let should_uninit = hr.is_ok();
        let res = (|| -> Result<(u32, u32, Vec<u8>), String> {
            let wide = to_wide_null(path);
            let factory: IShellItemImageFactory =
                SHCreateItemFromParsingName(PCWSTR(wide.as_ptr()), None)
                    .map_err(|e| e.to_string())?;
            let hbmp = factory
                .GetImage(SIZE { cx: 128, cy: 128 }, flags)
                .map_err(|e| e.to_string())?;
            let rgba = hbitmap_to_rgba(hbmp);
            let _ = DeleteObject(hbmp);
            rgba
        })();
        if should_uninit {
            CoUninitialize();
        }
        res
    }
}

fn extract_via_private_extract(path: &str) -> Result<(u32, u32, Vec<u8>), String> {
    unsafe {
        let wide = to_wide_null(path);
        if wide.len() > 260 {
            return Err("Path exceeds MAX_PATH for icon extraction.".to_string());
        }
        let mut sz_filename = [0u16; 260];
        sz_filename[..wide.len()].copy_from_slice(&wide);
        let mut hicons = [HICON::default(); 1];
        let mut icon_id: u32 = 0;
        let count = PrivateExtractIconsW(
            &sz_filename,
            0,
            128,
            128,
            Some(&mut hicons),
            Some(&mut icon_id),
            1,
        );
        if count == 0 || hicons[0].0.is_null() {
            return Err("No icon found in file.".to_string());
        }
        let hicon = hicons[0];
        let res = hicon_to_rgba(hicon);
        let _ = DestroyIcon(hicon);
        res
    }
}

fn extract_via_shgetfileinfo(path: &str) -> Result<(u32, u32, Vec<u8>), String> {
    unsafe {
        let wide = to_wide_null(path);
        let mut sfi = SHFILEINFOW::default();
        let ret = SHGetFileInfoW(
            PCWSTR(wide.as_ptr()),
            windows::Win32::Storage::FileSystem::FILE_FLAGS_AND_ATTRIBUTES(0),
            Some(&mut sfi),
            std::mem::size_of::<SHFILEINFOW>() as u32,
            SHGFI_ICON | SHGFI_LARGEICON,
        );
        if ret == 0 || sfi.hIcon.0.is_null() {
            return Err("SHGetFileInfoW failed.".to_string());
        }
        let res = hicon_to_rgba(sfi.hIcon);
        let _ = DestroyIcon(sfi.hIcon);
        res
    }
}

fn resolve_icon_source_path(raw: &str) -> String {
    let expanded = win32::expand_env_vars(raw.trim());
    let lower = expanded.to_ascii_lowercase();
    if lower.starts_with("ms-settings:") {
        return format!("shell:AppsFolder\\{}", SETTINGS_AUMID);
    }
    // WindowsApps execution alias stubs (e.g. wt.exe) return blank generic window icons;
    // map them to their real AppsFolder package entry for authentic high-DPI artwork.
    if lower.contains("\\microsoft\\windowsapps\\") && lower.ends_with(".exe") {
        let exe_stem = Path::new(&lower)
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("");
        let target_needle = match exe_stem {
            "wt" => "microsoft.windowsterminal",
            "notepad" => "microsoft.windowsnotepad",
            "mspaint" => "microsoft.paint",
            "calc" => "microsoft.windowscalculator",
            "snippingtool" => "microsoft.screensketch",
            other => other,
        };
        if !target_needle.is_empty() {
            if let Some(found) = win32::list_installed_applications().into_iter().find(|a| {
                a.path.to_ascii_lowercase().contains(target_needle)
            }) {
                return found.path;
            }
        }
    }
    expanded
}

fn extract_best_rgba(path: &str) -> Result<(u32, u32, Vec<u8>), String> {
    // 1. High-DPI Shell Item Icon Only (best quality for .exe, .lnk, UWP, Store, Explorer)
    if let Ok(img) = extract_via_shell_factory(path, SIIGBF_ICONONLY | SIIGBF_BIGGERSIZEOK) {
        return Ok(img);
    }
    // 2. Fallback for packaged/UWP apps exposing tile logos rather than classic icon resources
    if let Ok(img) = extract_via_shell_factory(path, SIIGBF_BIGGERSIZEOK | SIIGBF_RESIZETOFIT) {
        return Ok(img);
    }
    // 3. Fallback: resolve .lnk target executable and use PrivateExtractIconsW
    if !win32::is_uri_or_shell(path) {
        if let Some(target) = win32::resolve_lnk_target(path) {
            if let Ok(img) = extract_via_private_extract(&target) {
                return Ok(img);
            }
            if let Ok(img) =
                extract_via_shell_factory(&target, SIIGBF_ICONONLY | SIIGBF_BIGGERSIZEOK)
            {
                return Ok(img);
            }
        }
        if let Ok(img) = extract_via_private_extract(path) {
            return Ok(img);
        }
        if let Ok(img) = extract_via_shgetfileinfo(path) {
            return Ok(img);
        }
    }
    Err(format!("No icon could be extracted for {}", path))
}

fn base64_encode(bytes: &[u8]) -> String {
    const TABLE: &[u8; 64] =
        b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for chunk in bytes.chunks(3) {
        let b0 = chunk[0] as u32;
        let b1 = if chunk.len() > 1 { chunk[1] as u32 } else { 0 };
        let b2 = if chunk.len() > 2 { chunk[2] as u32 } else { 0 };
        let n = (b0 << 16) | (b1 << 8) | b2;
        out.push(TABLE[((n >> 18) & 63) as usize] as char);
        out.push(TABLE[((n >> 12) & 63) as usize] as char);
        out.push(if chunk.len() > 1 {
            TABLE[((n >> 6) & 63) as usize] as char
        } else {
            '='
        });
        out.push(if chunk.len() > 2 {
            TABLE[(n & 63) as usize] as char
        } else {
            '='
        });
    }
    out
}

#[tauri::command]
pub async fn extract_app_icon(
    state: State<'_, AppState>,
    path: String,
) -> Result<String, String> {
    let cache_dir = state.icon_cache_dir.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let resolved = resolve_icon_source_path(&path);
        if resolved.is_empty() {
            return Err("Empty path.".to_string());
        }

        let key = source_cache_key(&resolved);
        let dest = cache_path_for(&cache_dir, &key, "png");
        if dest.exists() {
            return Ok(dest.to_string_lossy().into_owned());
        }

        let _ = std::fs::create_dir_all(&cache_dir);
        let (w, h, rgba) = extract_best_rgba(&resolved)?;
        save_png(&dest, w, h, &rgba)?;
        Ok(dest.to_string_lossy().into_owned())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn get_app_icon_data_url(
    state: State<'_, AppState>,
    path: String,
) -> Result<String, String> {
    let cache_dir = state.icon_cache_dir.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let resolved = resolve_icon_source_path(&path);
        if resolved.is_empty() {
            return Err("Empty path.".to_string());
        }
        let key = source_cache_key(&resolved);
        let dest = cache_path_for(&cache_dir, &key, "png");
        if !dest.exists() {
            let _ = std::fs::create_dir_all(&cache_dir);
            let (w, h, rgba) = extract_best_rgba(&resolved)?;
            save_png(&dest, w, h, &rgba)?;
        }
        let bytes = std::fs::read(&dest).map_err(|e| e.to_string())?;
        Ok(format!("data:image/png;base64,{}", base64_encode(&bytes)))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn read_icon_data_url(state: State<AppState>, path: String) -> Result<String, String> {
    let cache_root = std::fs::canonicalize(&state.icon_cache_dir)
        .map_err(|e| format!("Icon cache unavailable: {}", e))?;
    let target =
        std::fs::canonicalize(path.trim()).map_err(|e| format!("Icon file not found: {}", e))?;
    if !target.starts_with(&cache_root) {
        return Err("Access denied outside icon cache.".to_string());
    }
    let bytes = std::fs::read(&target).map_err(|e| e.to_string())?;
    let mime = match target
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())
        .as_deref()
    {
        Some("png") => "image/png",
        Some("svg") => "image/svg+xml",
        Some("ico") => "image/x-icon",
        Some("jpg") | Some("jpeg") => "image/jpeg",
        Some("webp") => "image/webp",
        _ => "application/octet-stream",
    };
    Ok(format!("data:{};base64,{}", mime, base64_encode(&bytes)))
}

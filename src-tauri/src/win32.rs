use crate::state::{AppState, MonitorInfo, TrackedApp};
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::ffi::OsString;
use std::os::windows::ffi::{OsStrExt, OsStringExt};
use std::path::Path;
use std::sync::atomic::Ordering;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager};
use windows::core::{PCWSTR, PWSTR};
use windows::Win32::Foundation::{CloseHandle, BOOL, HWND, LPARAM, POINT, RECT, TRUE};
use windows::Win32::Graphics::Dwm::{
    DwmGetWindowAttribute, DwmSetWindowAttribute, DWMWA_CLOAKED,
    DWMWA_WINDOW_CORNER_PREFERENCE, DWMWCP_DONOTROUND,
};
use windows::Win32::Graphics::Gdi::{
    EnumDisplayMonitors, GetMonitorInfoW, MonitorFromPoint, HDC, HMONITOR, MONITORINFOEXW,
    MONITOR_DEFAULTTOPRIMARY,
};
use windows::Win32::System::Com::{
    CoCreateInstance, CoInitializeEx, CoTaskMemFree, CoUninitialize, IPersistFile,
    CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED, STGM_READ,
};
use windows::Win32::System::Registry::{
    RegCloseKey, RegDeleteValueW, RegOpenKeyExW, RegQueryValueExW, RegSetValueExW, HKEY,
    HKEY_CURRENT_USER, KEY_READ, KEY_WRITE, REG_SZ,
};
use windows::Win32::System::Threading::{
    OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32,
    PROCESS_QUERY_LIMITED_INFORMATION,
};
use windows::Win32::UI::HiDpi::{GetDpiForMonitor, MDT_EFFECTIVE_DPI};
use windows::Win32::UI::Shell::Common::COMDLG_FILTERSPEC;
use windows::Win32::UI::Shell::{
    ApplicationActivationManager, BHID_EnumItems, FOLDERID_AppsFolder, FileOpenDialog,
    IApplicationActivationManager, IEnumShellItems, IFileOpenDialog, IShellItem, IShellLinkW,
    SHEmptyRecycleBinW, SHGetKnownFolderItem, ShellExecuteW, ShellLink, AO_NONE,
    FOS_FILEMUSTEXIST, FOS_FORCEFILESYSTEM, FOS_NOCHANGEDIR, FOS_PATHMUSTEXIST, FOS_PICKFOLDERS,
    KF_FLAG_DEFAULT, SIGDN_DESKTOPABSOLUTEPARSING, SIGDN_FILESYSPATH, SIGDN_NORMALDISPLAY,
};
use windows::Win32::UI::WindowsAndMessaging::{
    BringWindowToTop, EnumWindows, GetClassNameW, GetCursorPos, GetForegroundWindow,
    GetWindowLongPtrW, GetWindowRect, GetWindowTextW, GetWindowThreadProcessId, IsIconic,
    IsWindowVisible, SetForegroundWindow, SetWindowLongPtrW, SetWindowPos, ShowWindow, GWL_EXSTYLE,
    HWND_NOTOPMOST, HWND_TOPMOST, SWP_FRAMECHANGED, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE,
    SWP_NOZORDER, SWP_SHOWWINDOW, SW_RESTORE, SW_SHOW, WS_EX_APPWINDOW, WS_EX_LAYERED,
    WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW, WS_EX_TOPMOST, WS_EX_TRANSPARENT,
};

const RUN_KEY_PATH: &str = "Software\\Microsoft\\Windows\\CurrentVersion\\Run";
const STARTUP_VALUE_NAME: &str = "the untitled dock";
const EDGE_MARGIN_DIP: f64 = 0.0;
const HIDE_PEEK_TRIGGER_PX: i32 = 8;

pub const SETTINGS_AUMID: &str =
    "windows.immersivecontrolpanel_cw5n1h2txyewy!microsoft.windows.immersivecontrolpanel";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstalledAppInfo {
    pub name: String,
    pub path: String,
    pub is_packaged: bool,
}

pub fn to_wide_null(s: &str) -> Vec<u16> {
    std::ffi::OsStr::new(s)
        .encode_wide()
        .chain(std::iter::once(0))
        .collect()
}

pub fn from_wide_slice(buf: &[u16]) -> String {
    let end = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
    OsString::from_wide(&buf[..end])
        .to_string_lossy()
        .into_owned()
}

unsafe fn pwstr_to_string_and_free(pwstr: PWSTR) -> Option<String> {
    if pwstr.0.is_null() {
        return None;
    }
    let mut len = 0usize;
    while *pwstr.0.add(len) != 0 {
        len += 1;
    }
    let s = OsString::from_wide(std::slice::from_raw_parts(pwstr.0, len))
        .to_string_lossy()
        .into_owned();
    CoTaskMemFree(Some(pwstr.0 as *const _));
    if s.is_empty() {
        None
    } else {
        Some(s)
    }
}

pub fn hwnd_from_window(window: &tauri::WebviewWindow) -> Option<HWND> {
    window.hwnd().ok().map(|h| HWND(h.0))
}

pub fn apply_dock_window_styles(hwnd: HWND, always_on_top: bool) {
    unsafe {
        let ex_style = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
        let desired = (ex_style & !(WS_EX_APPWINDOW.0 as isize))
            | (WS_EX_TOOLWINDOW.0 as isize)
            | (WS_EX_NOACTIVATE.0 as isize)
            | (WS_EX_LAYERED.0 as isize);
        if desired != ex_style {
            SetWindowLongPtrW(hwnd, GWL_EXSTYLE, desired);
        }

        let corner_pref = DWMWCP_DONOTROUND;
        let _ = DwmSetWindowAttribute(
            hwnd,
            DWMWA_WINDOW_CORNER_PREFERENCE,
            &corner_pref as *const _ as *const _,
            std::mem::size_of_val(&corner_pref) as u32,
        );

        let z_insert = if always_on_top {
            HWND_TOPMOST
        } else {
            HWND_NOTOPMOST
        };
        let _ = SetWindowPos(
            hwnd,
            z_insert,
            0,
            0,
            0,
            0,
            SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_FRAMECHANGED,
        );
    }
}

pub fn set_always_on_top(hwnd: HWND, always_on_top: bool) {
    unsafe {
        let z_insert = if always_on_top {
            HWND_TOPMOST
        } else {
            HWND_NOTOPMOST
        };
        let _ = SetWindowPos(hwnd, z_insert, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
    }
}

pub fn apply_popup_window_styles(hwnd: HWND) {
    unsafe {
        let ex_style = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
        let desired = (ex_style & !(WS_EX_APPWINDOW.0 as isize)) | (WS_EX_TOOLWINDOW.0 as isize);
        if desired != ex_style {
            SetWindowLongPtrW(hwnd, GWL_EXSTYLE, desired);
        }
        let corner_pref = DWMWCP_DONOTROUND;
        let _ = DwmSetWindowAttribute(
            hwnd,
            DWMWA_WINDOW_CORNER_PREFERENCE,
            &corner_pref as *const _ as *const _,
            std::mem::size_of_val(&corner_pref) as u32,
        );
    }
}

pub fn apply_settings_window_styles(hwnd: HWND) {
    unsafe {
        let corner_pref = DWMWCP_DONOTROUND;
        let _ = DwmSetWindowAttribute(
            hwnd,
            DWMWA_WINDOW_CORNER_PREFERENCE,
            &corner_pref as *const _ as *const _,
            std::mem::size_of_val(&corner_pref) as u32,
        );
    }
}

pub fn set_click_through(hwnd: HWND, transparent: bool) {
    unsafe {
        let ex_style = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
        let has = (ex_style & (WS_EX_TRANSPARENT.0 as isize)) != 0;
        if has == transparent {
            return;
        }
        let next = if transparent {
            ex_style | (WS_EX_TRANSPARENT.0 as isize)
        } else {
            ex_style & !(WS_EX_TRANSPARENT.0 as isize)
        };
        SetWindowLongPtrW(hwnd, GWL_EXSTYLE, next);
    }
}

pub fn enumerate_monitors() -> Vec<MonitorInfo> {
    unsafe extern "system" fn callback(
        hmon: HMONITOR,
        _hdc: HDC,
        _rect: *mut RECT,
        data: LPARAM,
    ) -> BOOL {
        let list = &mut *(data.0 as *mut Vec<MonitorInfo>);
        let mut info = MONITORINFOEXW::default();
        info.monitorInfo.cbSize = std::mem::size_of::<MONITORINFOEXW>() as u32;
        if GetMonitorInfoW(hmon, &mut info.monitorInfo as *mut _).as_bool() {
            let mut dpi_x: u32 = 96;
            let mut dpi_y: u32 = 96;
            let _ = GetDpiForMonitor(hmon, MDT_EFFECTIVE_DPI, &mut dpi_x, &mut dpi_y);
            let scale = (dpi_x as f64 / 96.0).max(1.0);
            let dev_name = from_wide_slice(&info.szDevice);
            let mon = info.monitorInfo.rcMonitor;
            let work = info.monitorInfo.rcWork;
            let is_primary = (info.monitorInfo.dwFlags & 1) != 0;
            list.push(MonitorInfo {
                id: dev_name.clone(),
                name: if is_primary {
                    format!("Primary ({}x{})", mon.right - mon.left, mon.bottom - mon.top)
                } else {
                    format!(
                        "{} ({}x{})",
                        dev_name.trim_start_matches("\\\\.\\"),
                        mon.right - mon.left,
                        mon.bottom - mon.top
                    )
                },
                x: mon.left,
                y: mon.top,
                width: mon.right - mon.left,
                height: mon.bottom - mon.top,
                work_x: work.left,
                work_y: work.top,
                work_width: work.right - work.left,
                work_height: work.bottom - work.top,
                scale_factor: scale,
                is_primary,
            });
        }
        TRUE
    }

    let mut monitors: Vec<MonitorInfo> = Vec::new();
    unsafe {
        let _ = EnumDisplayMonitors(
            HDC::default(),
            None,
            Some(callback),
            LPARAM(&mut monitors as *mut _ as isize),
        );
    }

    if monitors.is_empty() {
        monitors.push(MonitorInfo {
            id: "primary".to_string(),
            name: "Primary".to_string(),
            x: 0,
            y: 0,
            width: 1920,
            height: 1080,
            work_x: 0,
            work_y: 0,
            work_width: 1920,
            work_height: 1040,
            scale_factor: 1.0,
            is_primary: true,
        });
    }

    monitors.sort_by(|a, b| b.is_primary.cmp(&a.is_primary).then_with(|| a.x.cmp(&b.x)));
    monitors
}

pub fn pick_target_monitor(monitor_id: Option<&str>) -> MonitorInfo {
    let monitors = enumerate_monitors();
    if let Some(id) = monitor_id {
        if let Some(found) = monitors.iter().find(|m| m.id == id) {
            return found.clone();
        }
    }
    if let Some(primary) = monitors.iter().find(|m| m.is_primary) {
        return primary.clone();
    }
    unsafe {
        let hmon = MonitorFromPoint(POINT { x: 0, y: 0 }, MONITOR_DEFAULTTOPRIMARY);
        let mut info = MONITORINFOEXW::default();
        info.monitorInfo.cbSize = std::mem::size_of::<MONITORINFOEXW>() as u32;
        if GetMonitorInfoW(hmon, &mut info.monitorInfo as *mut _).as_bool() {
            let mut dpi_x: u32 = 96;
            let mut dpi_y: u32 = 96;
            let _ = GetDpiForMonitor(hmon, MDT_EFFECTIVE_DPI, &mut dpi_x, &mut dpi_y);
            let mon = info.monitorInfo.rcMonitor;
            let work = info.monitorInfo.rcWork;
            return MonitorInfo {
                id: from_wide_slice(&info.szDevice),
                name: "Primary".to_string(),
                x: mon.left,
                y: mon.top,
                width: mon.right - mon.left,
                height: mon.bottom - mon.top,
                work_x: work.left,
                work_y: work.top,
                work_width: work.right - work.left,
                work_height: work.bottom - work.top,
                scale_factor: (dpi_x as f64 / 96.0).max(1.0),
                is_primary: true,
            };
        }
    }
    monitors[0].clone()
}

pub fn position_dock_window(
    hwnd: HWND,
    position: &str,
    monitor_id: Option<&str>,
    logical_w: f64,
    logical_h: f64,
    always_on_top: bool,
    keep_visibility: bool,
) -> MonitorInfo {
    let mon = pick_target_monitor(monitor_id);
    let scale = mon.scale_factor;
    let edge = crate::state::normalize_position(position);

    let margin = (EDGE_MARGIN_DIP * scale).round() as i32;
    let max_w = (mon.work_width - margin * 2).max(120);
    let max_h = (mon.work_height - margin * 2).max(120);
    let phys_w = ((logical_w * scale).round() as i32).min(max_w);
    let phys_h = ((logical_h * scale).round() as i32).min(max_h);

    let (x, y) = match edge {
        "top" => (
            mon.work_x + (mon.work_width - phys_w) / 2,
            mon.work_y + margin,
        ),
        "left" => (
            mon.work_x + margin,
            mon.work_y + (mon.work_height - phys_h) / 2,
        ),
        "right" => (
            mon.work_x + mon.work_width - phys_w - margin,
            mon.work_y + (mon.work_height - phys_h) / 2,
        ),
        _ => (
            mon.work_x + (mon.work_width - phys_w) / 2,
            mon.work_y + mon.work_height - phys_h - margin,
        ),
    };

    unsafe {
        if keep_visibility {
            if let Some(cur) = get_window_rect(hwnd) {
                let ex = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
                let has_topmost = (ex & (WS_EX_TOPMOST.0 as isize)) != 0;
                if cur.left == x
                    && cur.top == y
                    && cur.right == x + phys_w
                    && cur.bottom == y + phys_h
                    && has_topmost == always_on_top
                {
                    return mon;
                }
            }
        }
        let mut flags = SWP_NOACTIVATE;
        if !keep_visibility {
            flags |= SWP_SHOWWINDOW;
        }
        let z_insert = if always_on_top {
            HWND_TOPMOST
        } else {
            flags |= SWP_NOZORDER;
            HWND_NOTOPMOST
        };
        let _ = SetWindowPos(hwnd, z_insert, x, y, phys_w, phys_h, flags);
    }

    mon
}

pub fn get_window_rect(hwnd: HWND) -> Option<RECT> {
    let mut rect = RECT::default();
    unsafe {
        if GetWindowRect(hwnd, &mut rect).is_ok() {
            Some(rect)
        } else {
            None
        }
    }
}

pub fn get_cursor_pos() -> Option<POINT> {
    let mut pt = POINT::default();
    unsafe {
        if GetCursorPos(&mut pt).is_ok() {
            Some(pt)
        } else {
            None
        }
    }
}

fn is_shell_or_desktop_class(class_name: &str) -> bool {
    matches!(
        class_name,
        "Progman"
            | "WorkerW"
            | "Shell_TrayWnd"
            | "Shell_SecondaryTrayWnd"
            | "Windows.UI.Core.CoreWindow"
            | "DV2ControlHost"
            | "NotifyIconOverflowWindow"
            | "MultitaskingViewFrame"
    )
}

pub fn is_foreground_fullscreen(dock_hwnd: HWND, monitor: &MonitorInfo, self_pid: u32) -> bool {
    unsafe {
        let fg = GetForegroundWindow();
        if fg.0.is_null() || fg == dock_hwnd {
            return false;
        }
        if !IsWindowVisible(fg).as_bool() || IsIconic(fg).as_bool() {
            return false;
        }

        let mut pid: u32 = 0;
        GetWindowThreadProcessId(fg, Some(&mut pid));
        if pid == self_pid || pid == 0 {
            return false;
        }

        let mut class_buf = [0u16; 128];
        let len = GetClassNameW(fg, &mut class_buf);
        let class_name = from_wide_slice(&class_buf[..len as usize]);
        if is_shell_or_desktop_class(&class_name) {
            return false;
        }

        let mut rect = RECT::default();
        if GetWindowRect(fg, &mut rect).is_err() {
            return false;
        }

        let tolerance = 2;
        rect.left <= monitor.x + tolerance
            && rect.top <= monitor.y + tolerance
            && rect.right >= monitor.x + monitor.width - tolerance
            && rect.bottom >= monitor.y + monitor.height - tolerance
    }
}

pub fn resolve_lnk_target(lnk_path: &str) -> Option<String> {
    if !lnk_path.to_ascii_lowercase().ends_with(".lnk") {
        return None;
    }
    unsafe {
        let hr = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
        let should_uninit = hr.is_ok();
        let result = (|| -> Option<String> {
            let link: IShellLinkW = CoCreateInstance(&ShellLink, None, CLSCTX_INPROC_SERVER).ok()?;
            let persist: IPersistFile = windows::core::Interface::cast(&link).ok()?;
            let wide = to_wide_null(lnk_path);
            persist.Load(PCWSTR(wide.as_ptr()), STGM_READ).ok()?;
            let mut buf = [0u16; 1024];
            link.GetPath(&mut buf, std::ptr::null_mut(), 0).ok()?;
            let target = from_wide_slice(&buf);
            if target.trim().is_empty() {
                None
            } else {
                Some(expand_env_vars(&target))
            }
        })();
        if should_uninit {
            CoUninitialize();
        }
        result
    }
}

pub fn expand_env_vars(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let mut chars = input.chars().peekable();
    while let Some(ch) = chars.next() {
        if ch == '%' {
            let mut name = String::new();
            let mut closed = false;
            for next in chars.by_ref() {
                if next == '%' {
                    closed = true;
                    break;
                }
                name.push(next);
            }
            if closed && !name.is_empty() {
                if let Ok(val) = std::env::var(&name) {
                    out.push_str(&val);
                } else {
                    out.push('%');
                    out.push_str(&name);
                    out.push('%');
                }
            } else {
                out.push('%');
                out.push_str(&name);
            }
        } else {
            out.push(ch);
        }
    }
    out
}

pub fn is_uri_or_shell(path: &str) -> bool {
    let lower = path.trim().to_ascii_lowercase();
    lower.starts_with("shell:")
        || lower.starts_with("ms-settings:")
        || lower.starts_with("http://")
        || lower.starts_with("https://")
}

pub fn is_apps_folder_uri(path: &str) -> bool {
    path.trim()
        .to_ascii_lowercase()
        .starts_with("shell:appsfolder\\")
}

fn activate_packaged_app(aumid: &str) -> Result<(), String> {
    unsafe {
        let hr = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
        let should_uninit = hr.is_ok();
        let res = (|| -> Result<(), String> {
            let manager: IApplicationActivationManager = CoCreateInstance(
                &ApplicationActivationManager,
                None,
                CLSCTX_INPROC_SERVER,
            )
            .map_err(|e| e.to_string())?;
            let wide_id = to_wide_null(aumid);
            manager
                .ActivateApplication(PCWSTR(wide_id.as_ptr()), PCWSTR::null(), AO_NONE)
                .map_err(|e| e.to_string())?;
            Ok(())
        })();
        if should_uninit {
            CoUninitialize();
        }
        res
    }
}

pub fn list_installed_applications() -> Vec<InstalledAppInfo> {
    let handle = std::thread::spawn(|| -> Vec<InstalledAppInfo> {
        let mut apps = Vec::new();
        let mut seen = HashSet::new();

        unsafe {
            let hr = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
            let should_uninit = hr.is_ok();

            let res = (|| -> windows::core::Result<()> {
                let folder: IShellItem =
                    SHGetKnownFolderItem(&FOLDERID_AppsFolder, KF_FLAG_DEFAULT, None)?;
                let enum_items: IEnumShellItems =
                    folder.BindToHandler(None, &BHID_EnumItems)?;

                loop {
                    let mut batch: [Option<IShellItem>; 32] = Default::default();
                    let mut fetched = 0u32;
                    let hr = enum_items.Next(&mut batch, Some(&mut fetched));
                    if fetched == 0 {
                        break;
                    }
                    for slot in batch.iter().take(fetched as usize) {
                        let Some(item) = slot else { continue };
                        let name = item
                            .GetDisplayName(SIGDN_NORMALDISPLAY)
                            .ok()
                            .and_then(|p| pwstr_to_string_and_free(p));
                        let parsing = item
                            .GetDisplayName(SIGDN_DESKTOPABSOLUTEPARSING)
                            .ok()
                            .and_then(|p| pwstr_to_string_and_free(p));

                        let (Some(name), Some(parsing)) = (name, parsing) else {
                            continue;
                        };
                        let name = name.trim().to_string();
                        let parsing = parsing.trim().to_string();
                        if name.is_empty() || parsing.is_empty() {
                            continue;
                        }

                        // Skip obvious non-application entries
                        let lower_name = name.to_ascii_lowercase();
                        if lower_name.contains("uninstall ")
                            || lower_name.starts_with("uninstall")
                            || lower_name.ends_with(" documentation")
                            || lower_name.ends_with(" help")
                            || lower_name.ends_with(" release notes")
                            || lower_name.contains("readme")
                        {
                            continue;
                        }

                        let uri = if parsing.to_ascii_lowercase().starts_with("shell:")
                            || Path::new(&parsing).exists()
                        {
                            parsing.clone()
                        } else {
                            format!("shell:AppsFolder\\{}", parsing)
                        };

                        let dedup_key = format!("{}|{}", lower_name, uri.to_ascii_lowercase());
                        if !seen.insert(dedup_key) {
                            continue;
                        }

                        let is_packaged = parsing.contains('!') && !parsing.contains('\\');
                        apps.push(InstalledAppInfo {
                            name,
                            path: uri,
                            is_packaged,
                        });
                    }
                    if hr.is_err() || fetched < batch.len() as u32 {
                        break;
                    }
                }
                Ok(())
            })();

            let _ = res;
            if should_uninit {
                CoUninitialize();
            }
        }

        // Deduplicate entries with identical display name (prefer desktop or packaged cleanly)
        let mut by_name: HashSet<String> = HashSet::new();
        let mut unique = Vec::with_capacity(apps.len());
        // Sort so cleaner apps with explicit paths come consistently
        apps.sort_by(|a, b| {
            a.name
                .to_ascii_lowercase()
                .cmp(&b.name.to_ascii_lowercase())
        });
        for app in apps {
            let k = app.name.to_ascii_lowercase();
            if by_name.insert(k) {
                unique.push(app);
            }
        }
        unique
    });

    handle.join().unwrap_or_default()
}

pub fn launch_target(raw_path: &str) -> Result<(), String> {
    let trimmed = raw_path.trim();
    if trimmed.is_empty() {
        return Err("Application path is empty.".to_string());
    }

    let path = expand_env_vars(trimmed);

    // Prefer native IApplicationActivationManager for shell:AppsFolder\<AUMID>
    if is_apps_folder_uri(&path) {
        let aumid = &path[17..]; // len("shell:AppsFolder\\")
        if activate_packaged_app(aumid).is_ok() {
            return Ok(());
        }
    }

    if !is_uri_or_shell(&path) && !Path::new(&path).exists() {
        return Err(format!("Path not found: {}", path));
    }

    let wide_path = to_wide_null(&path);
    let wide_op = to_wide_null("open");

    let work_dir_wide = if !is_uri_or_shell(&path) {
        Path::new(&path)
            .parent()
            .filter(|p| p.exists())
            .and_then(|p| p.to_str())
            .map(to_wide_null)
    } else {
        None
    };

    let ret = unsafe {
        ShellExecuteW(
            HWND::default(),
            PCWSTR(wide_op.as_ptr()),
            PCWSTR(wide_path.as_ptr()),
            PCWSTR::null(),
            work_dir_wide
                .as_ref()
                .map(|w| PCWSTR(w.as_ptr()))
                .unwrap_or(PCWSTR::null()),
            SW_SHOW,
        )
    };

    let code = ret.0 as isize;
    if code <= 32 {
        let msg = match code {
            0 => "Out of memory or system resources.",
            2 => "File not found.",
            3 => "Path not found.",
            5 => "Access denied.",
            11 => "Invalid executable file.",
            31 => "No application is associated with this file.",
            _ => "Windows could not open this item.",
        };
        return Err(format!("{} (code {})", msg, code));
    }

    Ok(())
}

pub fn reveal_in_explorer(raw_path: &str) -> Result<(), String> {
    let path = expand_env_vars(raw_path.trim());
    if is_uri_or_shell(&path) {
        return Err("File location is not available for this system or Store app.".to_string());
    }
    let p = Path::new(&path);
    if !p.exists() {
        return Err(format!("Path not found: {}", path));
    }
    let op = to_wide_null("open");
    let exe = to_wide_null("explorer.exe");
    let args = if p.is_dir() {
        to_wide_null(&format!("\"{}\"", path))
    } else {
        to_wide_null(&format!("/select,\"{}\"", path))
    };
    let ret = unsafe {
        ShellExecuteW(
            HWND::default(),
            PCWSTR(op.as_ptr()),
            PCWSTR(exe.as_ptr()),
            PCWSTR(args.as_ptr()),
            PCWSTR::null(),
            SW_SHOW,
        )
    };
    if (ret.0 as isize) <= 32 {
        return Err("Could not open File Explorer.".to_string());
    }
    Ok(())
}

pub fn empty_recycle_bin() -> Result<(), String> {
    let hr = unsafe { SHEmptyRecycleBinW(HWND::default(), PCWSTR::null(), 0) };
    if hr.is_ok() {
        Ok(())
    } else {
        Err("Recycle Bin was empty or operation was cancelled.".to_string())
    }
}

pub fn pick_dialog(
    title: &str,
    filter_name: Option<&str>,
    filter_spec: Option<&str>,
    pick_folder: bool,
) -> Result<Option<String>, String> {
    let title = title.to_string();
    let filter_name = filter_name.map(|s| s.to_string());
    let filter_spec = filter_spec.map(|s| s.to_string());

    let handle = std::thread::spawn(move || -> Result<Option<String>, String> {
        unsafe {
            let hr = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
            let should_uninit = hr.is_ok();

            let res = (|| -> Result<Option<String>, String> {
                let dialog: IFileOpenDialog =
                    CoCreateInstance(&FileOpenDialog, None, CLSCTX_INPROC_SERVER)
                        .map_err(|e| e.to_string())?;

                let mut options = dialog.GetOptions().map_err(|e| e.to_string())?;
                options |= FOS_NOCHANGEDIR | FOS_FORCEFILESYSTEM | FOS_PATHMUSTEXIST;
                if pick_folder {
                    options |= FOS_PICKFOLDERS;
                } else {
                    options |= FOS_FILEMUSTEXIST;
                }
                dialog.SetOptions(options).map_err(|e| e.to_string())?;

                let wide_title = to_wide_null(&title);
                dialog
                    .SetTitle(PCWSTR(wide_title.as_ptr()))
                    .map_err(|e| e.to_string())?;

                if let (Some(name), Some(spec)) = (filter_name, filter_spec) {
                    let wide_name = to_wide_null(&name);
                    let wide_spec = to_wide_null(&spec);
                    let filters = [COMDLG_FILTERSPEC {
                        pszName: PCWSTR(wide_name.as_ptr()),
                        pszSpec: PCWSTR(wide_spec.as_ptr()),
                    }];
                    dialog.SetFileTypes(&filters).map_err(|e| e.to_string())?;
                }

                if dialog.Show(HWND::default()).is_err() {
                    return Ok(None);
                }

                let item: IShellItem = dialog.GetResult().map_err(|e| e.to_string())?;
                let pwstr: PWSTR = item
                    .GetDisplayName(SIGDN_FILESYSPATH)
                    .map_err(|e| e.to_string())?;
                Ok(pwstr_to_string_and_free(pwstr))
            })();

            if should_uninit {
                CoUninitialize();
            }
            res
        }
    });

    handle
        .join()
        .map_err(|_| "File picker thread panicked.".to_string())?
}

pub fn is_startup_enabled() -> bool {
    unsafe {
        let mut hkey = HKEY::default();
        let subkey = to_wide_null(RUN_KEY_PATH);
        if RegOpenKeyExW(
            HKEY_CURRENT_USER,
            PCWSTR(subkey.as_ptr()),
            0,
            KEY_READ,
            &mut hkey,
        )
        .is_err()
        {
            return false;
        }
        let val_name = to_wide_null(STARTUP_VALUE_NAME);
        let res = RegQueryValueExW(hkey, PCWSTR(val_name.as_ptr()), None, None, None, None);
        let _ = RegCloseKey(hkey);
        res.is_ok()
    }
}

pub fn set_startup_enabled(enabled: bool) -> Result<(), String> {
    unsafe {
        let mut hkey = HKEY::default();
        let subkey = to_wide_null(RUN_KEY_PATH);
        RegOpenKeyExW(
            HKEY_CURRENT_USER,
            PCWSTR(subkey.as_ptr()),
            0,
            KEY_WRITE,
            &mut hkey,
        )
        .ok()
        .map_err(|e| format!("Could not open startup registry key: {}", e))?;

        let val_name = to_wide_null(STARTUP_VALUE_NAME);
        let result = if enabled {
            let exe = std::env::current_exe().map_err(|e| e.to_string())?;
            let quoted = format!("\"{}\"", exe.display());
            let data = to_wide_null(&quoted);
            let bytes = std::slice::from_raw_parts(data.as_ptr() as *const u8, data.len() * 2);
            RegSetValueExW(hkey, PCWSTR(val_name.as_ptr()), 0, REG_SZ, Some(bytes))
                .ok()
                .map_err(|e| format!("Could not write startup entry: {}", e))
        } else {
            let _ = RegDeleteValueW(hkey, PCWSTR(val_name.as_ptr()));
            Ok(())
        };

        let _ = RegCloseKey(hkey);
        result
    }
}

struct WindowSnapshot {
    hwnd: HWND,
    exe_lower: String,
    class_name: String,
    title_lower: String,
}

fn snapshot_visible_windows(self_pid: u32) -> Vec<WindowSnapshot> {
    struct Ctx {
        self_pid: u32,
        list: Vec<WindowSnapshot>,
    }

    unsafe extern "system" fn callback(hwnd: HWND, lparam: LPARAM) -> BOOL {
        let ctx = &mut *(lparam.0 as *mut Ctx);
        if !IsWindowVisible(hwnd).as_bool() {
            return TRUE;
        }
        let ex_style = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
        if (ex_style & (WS_EX_TOOLWINDOW.0 as isize)) != 0 {
            return TRUE;
        }

        let mut cloaked: u32 = 0;
        if DwmGetWindowAttribute(
            hwnd,
            DWMWA_CLOAKED,
            &mut cloaked as *mut _ as *mut _,
            std::mem::size_of::<u32>() as u32,
        )
        .is_ok()
            && cloaked != 0
        {
            return TRUE;
        }

        let mut pid: u32 = 0;
        GetWindowThreadProcessId(hwnd, Some(&mut pid));
        if pid == 0 || pid == ctx.self_pid {
            return TRUE;
        }

        let mut class_buf = [0u16; 128];
        let clen = GetClassNameW(hwnd, &mut class_buf);
        let class_name = from_wide_slice(&class_buf[..clen as usize]);
        if is_shell_or_desktop_class(&class_name) {
            return TRUE;
        }

        let mut title_buf = [0u16; 256];
        let tlen = GetWindowTextW(hwnd, &mut title_buf);
        let title_lower = from_wide_slice(&title_buf[..tlen as usize]).to_ascii_lowercase();

        let mut exe_lower = String::new();
        if let Ok(handle) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) {
            let mut path_buf = [0u16; 1024];
            let mut size = path_buf.len() as u32;
            if QueryFullProcessImageNameW(
                handle,
                PROCESS_NAME_WIN32,
                PWSTR(path_buf.as_mut_ptr()),
                &mut size,
            )
            .is_ok()
            {
                exe_lower = from_wide_slice(&path_buf[..size as usize]).to_ascii_lowercase();
            }
            let _ = CloseHandle(handle);
        }

        if !exe_lower.is_empty() {
            ctx.list.push(WindowSnapshot {
                hwnd,
                exe_lower,
                class_name,
                title_lower,
            });
        }
        TRUE
    }

    let mut ctx = Ctx {
        self_pid,
        list: Vec::new(),
    };
    unsafe {
        let _ = EnumWindows(Some(callback), LPARAM(&mut ctx as *mut _ as isize));
    }
    ctx.list
}

fn match_snapshot(item: &TrackedApp, snap: &WindowSnapshot) -> bool {
    let raw_lower = item.path.trim().to_ascii_lowercase();

    if raw_lower == "shell:recyclebinfolder" {
        return snap.class_name == "CabinetWClass" && snap.title_lower.contains("recycle bin");
    }
    if raw_lower.starts_with("ms-settings:") || raw_lower.contains("immersivecontrolpanel") {
        return snap.exe_lower.ends_with("systemsettings.exe")
            || (snap.class_name == "ApplicationFrameWindow" && snap.title_lower == "settings");
    }
    if raw_lower.contains("microsoft.windows.explorer") {
        return snap.class_name == "CabinetWClass" && !snap.title_lower.contains("recycle bin");
    }
    if raw_lower.contains("microsoft.windowsterminal") {
        return snap.exe_lower.ends_with("\\windowsterminal.exe");
    }
    if raw_lower.contains("microsoft.windowscalculator") {
        return snap.exe_lower.ends_with("\\calculatorapp.exe")
            || (snap.class_name == "ApplicationFrameWindow" && snap.title_lower == "calculator");
    }
    if raw_lower.contains("microsoft.windows.photos") {
        return snap.exe_lower.ends_with("\\photos.exe")
            || (snap.class_name == "ApplicationFrameWindow" && snap.title_lower.contains("photos"));
    }
    if raw_lower.contains("spotify") {
        return snap.exe_lower.ends_with("\\spotify.exe");
    }
    if raw_lower.contains("discord") {
        return snap.exe_lower.ends_with("\\discord.exe");
    }
    if raw_lower.contains("steam") {
        return snap.exe_lower.ends_with("\\steam.exe")
            || snap.exe_lower.ends_with("\\steamwebhelper.exe");
    }

    // Handle desktop AppsFolder entries whose AUMID ends with `.exe` or known keyword
    if raw_lower.starts_with("shell:appsfolder\\") {
        let aumid = &raw_lower[17..];
        if aumid.contains("chrome") && snap.exe_lower.ends_with("\\chrome.exe") {
            return true;
        }
        if aumid.contains("msedge") && snap.exe_lower.ends_with("\\msedge.exe") {
            return true;
        }
        if aumid.contains("firefox") && snap.exe_lower.ends_with("\\firefox.exe") {
            return true;
        }
        if aumid.contains("visualstudiocode") && snap.exe_lower.ends_with("\\code.exe") {
            return true;
        }
        if aumid.contains("winword") && snap.exe_lower.ends_with("\\winword.exe") {
            return true;
        }
        if aumid.contains("excel") && snap.exe_lower.ends_with("\\excel.exe") {
            return true;
        }
        if aumid.contains("powerpnt") && snap.exe_lower.ends_with("\\powerpnt.exe") {
            return true;
        }
        if aumid.contains("notepad") && snap.exe_lower.ends_with("\\notepad.exe") {
            return true;
        }
        if aumid.ends_with(".exe") {
            let expanded = expand_env_vars(aumid);
            if let Some(name) = Path::new(&expanded).file_name().and_then(|n| n.to_str()) {
                return snap.exe_lower.ends_with(&format!("\\{}", name));
            }
        }
        return false;
    }

    let candidate = item
        .resolved_target
        .as_deref()
        .unwrap_or(&item.path)
        .trim()
        .to_ascii_lowercase();

    let is_explorer_exe = candidate.ends_with("\\explorer.exe") || candidate == "explorer.exe";
    let is_folder = !is_uri_or_shell(&candidate) && Path::new(&candidate).is_dir();
    if is_explorer_exe {
        return snap.class_name == "CabinetWClass" && !snap.title_lower.contains("recycle bin");
    }
    if is_folder {
        let leaf = Path::new(&candidate)
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or("")
            .to_ascii_lowercase();
        return snap.class_name == "CabinetWClass"
            && !leaf.is_empty()
            && snap.title_lower.contains(&leaf);
    }

    if candidate.ends_with(".exe") {
        if snap.exe_lower == candidate {
            return true;
        }
        if candidate.ends_with("\\wt.exe") || candidate == "wt.exe" {
            return snap.exe_lower.ends_with("\\windowsterminal.exe");
        }
        if let Some(target_name) = Path::new(&candidate).file_name().and_then(|n| n.to_str()) {
            if !target_name.is_empty()
                && !matches!(
                    target_name,
                    "explorer.exe" | "rundll32.exe" | "cmd.exe" | "powershell.exe"
                )
                && snap.exe_lower.ends_with(&format!("\\{}", target_name))
            {
                return true;
            }
            if target_name == "cmd.exe" && snap.exe_lower.ends_with("\\cmd.exe") {
                return true;
            }
            if target_name == "powershell.exe"
                && (snap.exe_lower.ends_with("\\powershell.exe")
                    || snap.exe_lower.ends_with("\\pwsh.exe"))
            {
                return true;
            }
        }
    }

    false
}

pub fn detect_running_ids(items: &[TrackedApp], self_pid: u32) -> Vec<String> {
    if items.is_empty() {
        return Vec::new();
    }
    let snaps = snapshot_visible_windows(self_pid);
    let mut ids: Vec<String> = Vec::new();
    let mut seen: HashSet<String> = HashSet::new();
    for item in items {
        if snaps.iter().any(|s| match_snapshot(item, s)) && seen.insert(item.id.clone()) {
            ids.push(item.id.clone());
        }
    }
    ids.sort();
    ids
}

pub fn focus_application(item: &TrackedApp, self_pid: u32) -> bool {
    let snaps = snapshot_visible_windows(self_pid);
    if let Some(snap) = snaps.iter().find(|s| match_snapshot(item, s)) {
        unsafe {
            if IsIconic(snap.hwnd).as_bool() {
                let _ = ShowWindow(snap.hwnd, SW_RESTORE);
            }
            let _ = BringWindowToTop(snap.hwnd);
            let _ = SetForegroundWindow(snap.hwnd);
        }
        return true;
    }
    false
}

pub fn start_dock_watcher(app_handle: AppHandle) {
    let self_pid = std::process::id();

    std::thread::spawn(move || {
        let mut last_running_check = Instant::now() - Duration::from_secs(5);
        let mut last_hide_request: Option<Instant> = None;
        let mut last_emitted_reveal = true;
        let mut last_emitted_fullscreen = false;

        loop {
            let state = app_handle.state::<AppState>();
            if state.is_stopping() {
                break;
            }

            let Some(main_win) = app_handle.get_webview_window("main") else {
                std::thread::sleep(Duration::from_millis(120));
                continue;
            };
            let Some(hwnd) = hwnd_from_window(&main_win) else {
                std::thread::sleep(Duration::from_millis(120));
                continue;
            };

            let dock_visible = state.dock_visible.load(Ordering::Relaxed);
            if dock_visible {
                let always_on_top = state.always_on_top.load(Ordering::Relaxed);

                // Re-assert native dock styles if tao/Windows ever reset them
                unsafe {
                    let ex = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
                    let required = (WS_EX_TOOLWINDOW.0 as isize) | (WS_EX_NOACTIVATE.0 as isize);
                    let has_topmost = (ex & (WS_EX_TOPMOST.0 as isize)) != 0;
                    if (ex & required) != required
                        || (ex & (WS_EX_APPWINDOW.0 as isize)) != 0
                        || has_topmost != always_on_top
                    {
                        apply_dock_window_styles(hwnd, always_on_top);
                    }
                }

                let position = state.position.lock().unwrap().clone();
                let monitor_id = state.monitor_id.lock().unwrap().clone();
                let monitor = pick_target_monitor(monitor_id.as_deref());
                let auto_hide = state.auto_hide.load(Ordering::Relaxed);
                let menu_open = state.menu_open.load(Ordering::Relaxed);
                let drag_active = state.drag_active.load(Ordering::Relaxed);

                let fs_hidden = !menu_open
                    && !drag_active
                    && is_foreground_fullscreen(hwnd, &monitor, self_pid);
                state.fullscreen_hidden.store(fs_hidden, Ordering::Relaxed);
                if fs_hidden != last_emitted_fullscreen {
                    last_emitted_fullscreen = fs_hidden;
                    let _ = app_handle.emit("fullscreen-hidden", fs_hidden);
                }

                if let (Some(pt), Some(win_rect)) = (get_cursor_pos(), get_window_rect(hwnd)) {
                    let scale = monitor.scale_factor;
                    let cap_opt = state.capsule_rect.lock().unwrap().clone();
                    let pad = (10.0 * scale).round() as i32;

                    let over_capsule = if let Some(cap) = cap_opt {
                        let left = win_rect.left + (cap.x * scale).round() as i32 - pad;
                        let top = win_rect.top + (cap.y * scale).round() as i32 - pad;
                        let right =
                            win_rect.left + ((cap.x + cap.width) * scale).round() as i32 + pad;
                        let bottom =
                            win_rect.top + ((cap.y + cap.height) * scale).round() as i32 + pad;
                        pt.x >= left && pt.x <= right && pt.y >= top && pt.y <= bottom
                    } else {
                        false
                    };

                    let edge = crate::state::normalize_position(&position);
                    let in_x_band = {
                        let center = monitor.work_x + monitor.work_width / 2;
                        (pt.x - center).abs() <= (monitor.work_width / 3).max(260)
                    };
                    let in_y_band = {
                        let center = monitor.work_y + monitor.work_height / 2;
                        (pt.y - center).abs() <= (monitor.work_height / 3).max(260)
                    };
                    let near_edge = match edge {
                        "top" => {
                            in_x_band
                                && pt.y >= monitor.y
                                && pt.y <= (monitor.work_y + HIDE_PEEK_TRIGGER_PX)
                        }
                        "left" => {
                            in_y_band
                                && pt.x >= monitor.x
                                && pt.x <= (monitor.work_x + HIDE_PEEK_TRIGGER_PX)
                        }
                        "right" => {
                            in_y_band
                                && pt.x >= (monitor.work_x + monitor.work_width - HIDE_PEEK_TRIGGER_PX)
                                && pt.x <= (monitor.x + monitor.width)
                        }
                        _ => {
                            in_x_band
                                && pt.y >= (monitor.work_y + monitor.work_height - HIDE_PEEK_TRIGGER_PX)
                                && pt.y <= (monitor.y + monitor.height)
                        }
                    };

                    let revealed = if fs_hidden {
                        false
                    } else if !auto_hide
                        || menu_open
                        || drag_active
                        || over_capsule
                        || near_edge
                    {
                        last_hide_request = None;
                        true
                    } else {
                        let start = last_hide_request.get_or_insert_with(Instant::now);
                        start.elapsed() < Duration::from_millis(380)
                    };

                    state.dock_revealed.store(revealed, Ordering::Relaxed);
                    if revealed != last_emitted_reveal {
                        last_emitted_reveal = revealed;
                        let _ = app_handle.emit("auto-hide-state", revealed);
                    }

                    let should_click_through = fs_hidden
                        || (!drag_active && !menu_open && (!revealed || !over_capsule));
                    let prev_ct = state
                        .last_click_through
                        .swap(should_click_through, Ordering::Relaxed);
                    if prev_ct != should_click_through {
                        set_click_through(hwnd, should_click_through);
                    }
                }
            }

            if last_running_check.elapsed() >= Duration::from_millis(1200) {
                last_running_check = Instant::now();
                let tracked = state.tracked_apps.lock().unwrap().clone();
                let next_ids = detect_running_ids(&tracked, self_pid);
                let mut prev_ids = state.running_ids.lock().unwrap();
                if *prev_ids != next_ids {
                    *prev_ids = next_ids.clone();
                    drop(prev_ids);
                    let _ = app_handle.emit("running-apps-changed", next_ids);
                }
            }

            let sleep_ms = if state.auto_hide.load(Ordering::Relaxed) {
                32
            } else {
                28
            };
            std::thread::sleep(Duration::from_millis(sleep_ms));
        }
    });
}

use crate::state::{AppState, TrackedApp};
use crate::win32::{self, InstalledAppInfo, SETTINGS_AUMID};
use serde::{Deserialize, Serialize};
use std::path::Path;
use tauri::State;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DefaultAppSeed {
    pub id: String,
    pub name: String,
    pub path: String,
    pub is_trash: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PickedApp {
    pub name: String,
    pub path: String,
    pub resolved_target: Option<String>,
    pub is_folder: bool,
}

fn clean_display_name(path: &str) -> String {
    let p = Path::new(path);
    let stem = p
        .file_stem()
        .or_else(|| p.file_name())
        .and_then(|s| s.to_str())
        .unwrap_or("Application");
    match stem.to_ascii_lowercase().as_str() {
        "chrome" => "Google Chrome".to_string(),
        "msedge" => "Microsoft Edge".to_string(),
        "firefox" => "Firefox".to_string(),
        "brave" => "Brave".to_string(),
        "explorer" => "File Explorer".to_string(),
        "wt" => "Terminal".to_string(),
        "powershell" | "pwsh" => "PowerShell".to_string(),
        "code" => "Visual Studio Code".to_string(),
        "vlc" => "VLC".to_string(),
        "spotify" => "Spotify".to_string(),
        "discord" => "Discord".to_string(),
        "steam" => "Steam".to_string(),
        _ => {
            let mut chars = stem.chars();
            match chars.next() {
                Some(first) if first.is_ascii_lowercase() => {
                    format!("{}{}", first.to_ascii_uppercase(), chars.as_str())
                }
                _ => stem.to_string(),
            }
        }
    }
}

fn first_existing(candidates: &[String]) -> Option<String> {
    candidates.iter().find(|p| Path::new(p).exists()).cloned()
}

#[tauri::command]
pub fn get_default_applications() -> Vec<DefaultAppSeed> {
    let mut items = Vec::new();
    let local_app_data = std::env::var("LOCALAPPDATA").unwrap_or_default();
    let program_files = std::env::var("ProgramFiles").unwrap_or_else(|_| "C:\\Program Files".into());
    let program_files_x86 =
        std::env::var("ProgramFiles(x86)").unwrap_or_else(|_| "C:\\Program Files (x86)".into());
    let windir = std::env::var("WINDIR").unwrap_or_else(|_| "C:\\Windows".into());

    // 1. File Explorer
    let explorer = format!("{}\\explorer.exe", windir);
    if Path::new(&explorer).exists() {
        items.push(DefaultAppSeed {
            id: "default-explorer".into(),
            name: "File Explorer".into(),
            path: explorer,
            is_trash: false,
        });
    }

    // 2. Installed Browser
    let browser_candidates = vec![
        format!("{}\\Google\\Chrome\\Application\\chrome.exe", program_files),
        format!("{}\\Google\\Chrome\\Application\\chrome.exe", program_files_x86),
        format!("{}\\BraveSoftware\\Brave-Browser\\Application\\brave.exe", program_files),
        format!("{}\\Mozilla Firefox\\firefox.exe", program_files),
        format!("{}\\Microsoft\\Edge\\Application\\msedge.exe", program_files_x86),
        format!("{}\\Microsoft\\Edge\\Application\\msedge.exe", program_files),
    ];
    if let Some(browser_path) = first_existing(&browser_candidates) {
        items.push(DefaultAppSeed {
            id: "default-browser".into(),
            name: clean_display_name(&browser_path),
            path: browser_path,
            is_trash: false,
        });
    }

    // 3. Terminal (prefer real AppsFolder packaged app so Windows returns the authentic Terminal icon)
    let installed_terminal = win32::list_installed_applications()
        .into_iter()
        .find(|a| {
            let lower = a.path.to_ascii_lowercase();
            lower.contains("microsoft.windowsterminal")
        });
    let wt_path = format!("{}\\Microsoft\\WindowsApps\\wt.exe", local_app_data);
    let ps_path = format!(
        "{}\\System32\\WindowsPowerShell\\v1.0\\powershell.exe",
        windir
    );
    let term_path = if let Some(pkg) = installed_terminal {
        Some(pkg.path)
    } else if Path::new(&wt_path).exists() {
        Some(wt_path)
    } else if Path::new(&ps_path).exists() {
        Some(ps_path)
    } else {
        None
    };
    if let Some(path) = term_path {
        items.push(DefaultAppSeed {
            id: "default-terminal".into(),
            name: "Terminal".into(),
            path,
            is_trash: false,
        });
    }

    // 4. VS Code / Cursor (if installed)
    let code_candidates = vec![
        format!("{}\\Programs\\Microsoft VS Code\\Code.exe", local_app_data),
        format!("{}\\Microsoft VS Code\\Code.exe", program_files),
        format!("{}\\Programs\\cursor\\Cursor.exe", local_app_data),
    ];
    if let Some(code_path) = first_existing(&code_candidates) {
        items.push(DefaultAppSeed {
            id: "default-code".into(),
            name: clean_display_name(&code_path),
            path: code_path,
            is_trash: false,
        });
    }

    // 5. Spotify (if installed)
    let spotify_path = format!("{}\\Spotify\\Spotify.exe", std::env::var("APPDATA").unwrap_or_default());
    if Path::new(&spotify_path).exists() {
        items.push(DefaultAppSeed {
            id: "default-spotify".into(),
            name: "Spotify".into(),
            path: spotify_path,
            is_trash: false,
        });
    }

    // 6. Windows Settings (real packaged system app)
    items.push(DefaultAppSeed {
        id: "default-settings".into(),
        name: "Settings".into(),
        path: format!("shell:AppsFolder\\{}", SETTINGS_AUMID),
        is_trash: false,
    });

    items
}

#[tauri::command]
pub async fn list_installed_applications() -> Vec<InstalledAppInfo> {
    win32::list_installed_applications()
}

#[tauri::command]
pub fn launch_application(path: String) -> Result<(), String> {
    win32::launch_target(&path)
}

#[tauri::command]
pub fn focus_application(path: String) -> bool {
    let resolved = win32::resolve_lnk_target(&path);
    let item = TrackedApp {
        id: "focus".into(),
        path,
        resolved_target: resolved,
    };
    win32::focus_application(&item, std::process::id())
}

#[tauri::command]
pub fn reveal_in_explorer(path: String) -> Result<(), String> {
    win32::reveal_in_explorer(&path)
}

#[tauri::command]
pub fn empty_trash() -> Result<(), String> {
    win32::empty_recycle_bin()
}

fn build_picked_app(path: String) -> Result<PickedApp, String> {
    let trimmed = path.trim().to_string();
    let p = Path::new(&trimmed);
    if !win32::is_uri_or_shell(&trimmed) && !p.exists() {
        return Err(format!("Path does not exist: {}", trimmed));
    }
    let is_folder = !win32::is_uri_or_shell(&trimmed) && p.is_dir();
    let resolved_target = win32::resolve_lnk_target(&trimmed);
    Ok(PickedApp {
        name: clean_display_name(&trimmed),
        path: trimmed,
        resolved_target,
        is_folder,
    })
}

#[tauri::command]
pub fn pick_application() -> Result<Option<PickedApp>, String> {
    let selected = win32::pick_dialog(
        "Select application or shortcut",
        Some("Applications (*.exe;*.lnk;*.bat;*.cmd)"),
        Some("*.exe;*.lnk;*.bat;*.cmd"),
        false,
    )?;
    match selected {
        Some(path) => Ok(Some(build_picked_app(path)?)),
        None => Ok(None),
    }
}

#[tauri::command]
pub fn pick_folder() -> Result<Option<PickedApp>, String> {
    let selected = win32::pick_dialog("Select folder", None, None, true)?;
    match selected {
        Some(path) => Ok(Some(build_picked_app(path)?)),
        None => Ok(None),
    }
}

#[tauri::command]
pub fn inspect_dropped_path(path: String) -> Result<PickedApp, String> {
    build_picked_app(path)
}

#[tauri::command]
pub fn sync_tracked_apps(state: State<AppState>, items: Vec<TrackedApp>) {
    let resolved: Vec<TrackedApp> = items
        .into_iter()
        .map(|mut item| {
            if item.resolved_target.is_none() && item.path.to_ascii_lowercase().ends_with(".lnk") {
                item.resolved_target = win32::resolve_lnk_target(&item.path);
            }
            item
        })
        .collect();
    *state.tracked_apps.lock().unwrap() = resolved;
}

#[tauri::command]
pub fn get_running_apps(state: State<AppState>) -> Vec<String> {
    let tracked = state.tracked_apps.lock().unwrap().clone();
    let ids = win32::detect_running_ids(&tracked, std::process::id());
    *state.running_ids.lock().unwrap() = ids.clone();
    ids
}

#[tauri::command]
pub fn get_startup_enabled() -> bool {
    win32::is_startup_enabled()
}

#[tauri::command]
pub fn set_startup_enabled(enabled: bool) -> Result<(), String> {
    win32::set_startup_enabled(enabled)
}

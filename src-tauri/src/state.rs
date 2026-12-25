use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LogicalRect {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MonitorInfo {
    pub id: String,
    pub name: String,
    pub x: i32,
    pub y: i32,
    pub width: i32,
    pub height: i32,
    pub work_x: i32,
    pub work_y: i32,
    pub work_width: i32,
    pub work_height: i32,
    pub scale_factor: f64,
    pub is_primary: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TrackedApp {
    pub id: String,
    pub path: String,
    pub resolved_target: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ContextMenuPayload {
    pub kind: String, // "dock" | "item"
    pub item_id: Option<String>,
    pub item_name: Option<String>,
    pub item_path: Option<String>,
    pub item_native_icon_path: Option<String>,
    pub is_running: bool,
    pub is_trash: bool,
    pub theme: String,
    pub auto_hide: bool,
    pub position: String, // "top" | "bottom" | "left" | "right"
    pub screen_x: f64,
    pub screen_y: f64,
}

pub fn normalize_position(raw: &str) -> &'static str {
    match raw.trim().to_ascii_lowercase().as_str() {
        "top" => "top",
        "left" => "left",
        "right" => "right",
        _ => "bottom",
    }
}

pub struct AppState {
    pub capsule_rect: Mutex<Option<LogicalRect>>,
    pub window_logical_size: Mutex<(f64, f64)>,
    pub position: Mutex<String>,
    pub monitor_id: Mutex<Option<String>>,
    pub auto_hide: AtomicBool,
    pub always_on_top: AtomicBool,
    pub menu_open: AtomicBool,
    pub drag_active: AtomicBool,
    pub dock_visible: AtomicBool,
    pub dock_revealed: AtomicBool,
    pub last_click_through: AtomicBool,
    pub fullscreen_hidden: AtomicBool,
    pub tracked_apps: Mutex<Vec<TrackedApp>>,
    pub running_ids: Mutex<Vec<String>>,
    pub watcher_stop: AtomicBool,
    pub context_menu_payload: Mutex<Option<ContextMenuPayload>>,
    pub icon_cache_dir: PathBuf,
}

impl AppState {
    pub fn new() -> Self {
        let local_app_data = std::env::var_os("LOCALAPPDATA")
            .map(PathBuf::from)
            .unwrap_or_else(std::env::temp_dir);
        let icon_cache_dir = local_app_data.join("the-untitled-dock").join("icons");
        let _ = std::fs::create_dir_all(&icon_cache_dir);

        Self {
            capsule_rect: Mutex::new(None),
            window_logical_size: Mutex::new((420.0, 148.0)),
            position: Mutex::new("bottom".to_string()),
            monitor_id: Mutex::new(None),
            auto_hide: AtomicBool::new(false),
            always_on_top: AtomicBool::new(true),
            menu_open: AtomicBool::new(false),
            drag_active: AtomicBool::new(false),
            dock_visible: AtomicBool::new(true),
            dock_revealed: AtomicBool::new(true),
            last_click_through: AtomicBool::new(false),
            fullscreen_hidden: AtomicBool::new(false),
            tracked_apps: Mutex::new(Vec::new()),
            running_ids: Mutex::new(Vec::new()),
            watcher_stop: AtomicBool::new(false),
            context_menu_payload: Mutex::new(None),
            icon_cache_dir,
        }
    }

    pub fn is_stopping(&self) -> bool {
        self.watcher_stop.load(Ordering::Relaxed)
    }
}

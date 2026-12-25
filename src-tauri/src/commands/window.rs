use crate::state::{normalize_position, AppState, ContextMenuPayload, LogicalRect, MonitorInfo};
use crate::win32;
use std::sync::atomic::Ordering;
use tauri::{
    window::Color, AppHandle, Emitter, Manager, State, WebviewUrl, WebviewWindowBuilder,
};

const MENU_WIDTH: f64 = 248.0;
const MENU_HEIGHT_DOCK: f64 = 233.0;
const SETTINGS_WIDTH: f64 = 456.0;
const SETTINGS_HEIGHT: f64 = 692.0;

#[tauri::command]
pub fn get_monitors() -> Vec<MonitorInfo> {
    win32::enumerate_monitors()
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub fn update_dock_layout(
    app: AppHandle,
    state: State<AppState>,
    width: f64,
    height: f64,
    capsule_x: f64,
    capsule_y: f64,
    capsule_w: f64,
    capsule_h: f64,
    position: String,
    monitor_id: Option<String>,
) {
    let norm_pos = normalize_position(&position).to_string();
    let w = width.max(120.0);
    let h = height.max(120.0);
    *state.window_logical_size.lock().unwrap() = (w, h);
    *state.capsule_rect.lock().unwrap() = Some(LogicalRect {
        x: capsule_x,
        y: capsule_y,
        width: capsule_w,
        height: capsule_h,
    });
    *state.position.lock().unwrap() = norm_pos.clone();
    *state.monitor_id.lock().unwrap() = monitor_id.clone();

    let always_on_top = state.always_on_top.load(Ordering::Relaxed);
    if let Some(main_win) = app.get_webview_window("main") {
        if let Some(hwnd) = win32::hwnd_from_window(&main_win) {
            win32::position_dock_window(
                hwnd,
                &norm_pos,
                monitor_id.as_deref(),
                w,
                h,
                always_on_top,
                true,
            );
        }
    }
}

#[tauri::command]
pub fn set_dock_behavior(
    app: AppHandle,
    state: State<AppState>,
    auto_hide: bool,
    always_on_top: bool,
    position: String,
    monitor_id: Option<String>,
) {
    let norm_pos = normalize_position(&position).to_string();
    state.auto_hide.store(auto_hide, Ordering::Relaxed);
    state.always_on_top.store(always_on_top, Ordering::Relaxed);
    *state.position.lock().unwrap() = norm_pos.clone();
    *state.monitor_id.lock().unwrap() = monitor_id.clone();

    if !auto_hide {
        state.dock_revealed.store(true, Ordering::Relaxed);
        let _ = app.emit("auto-hide-state", true);
    }

    let (w, h) = *state.window_logical_size.lock().unwrap();
    if let Some(main_win) = app.get_webview_window("main") {
        if let Some(hwnd) = win32::hwnd_from_window(&main_win) {
            win32::set_always_on_top(hwnd, always_on_top);
            win32::position_dock_window(
                hwnd,
                &norm_pos,
                monitor_id.as_deref(),
                w,
                h,
                always_on_top,
                true,
            );
        }
    }
}

#[tauri::command]
pub fn set_drag_active(app: AppHandle, state: State<AppState>, active: bool) {
    state.drag_active.store(active, Ordering::Relaxed);
    if active {
        if let Some(main_win) = app.get_webview_window("main") {
            if let Some(hwnd) = win32::hwnd_from_window(&main_win) {
                state.last_click_through.store(false, Ordering::Relaxed);
                win32::set_click_through(hwnd, false);
            }
        }
    }
}

#[tauri::command]
pub fn emit_store_changed(app: AppHandle) {
    let _ = app.emit("dock-store-changed", ());
}

#[tauri::command]
pub fn show_dock(app: AppHandle, state: State<AppState>) {
    state.dock_visible.store(true, Ordering::Relaxed);
    state.dock_revealed.store(true, Ordering::Relaxed);
    let always_on_top = state.always_on_top.load(Ordering::Relaxed);
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.show();
        if let Some(hwnd) = win32::hwnd_from_window(&win) {
            win32::apply_dock_window_styles(hwnd, always_on_top);
            let pos = state.position.lock().unwrap().clone();
            let mon = state.monitor_id.lock().unwrap().clone();
            let (w, h) = *state.window_logical_size.lock().unwrap();
            win32::position_dock_window(hwnd, &pos, mon.as_deref(), w, h, always_on_top, true);
        }
    }
    let _ = app.emit("auto-hide-state", true);
}

#[tauri::command]
pub fn hide_dock(app: AppHandle, state: State<AppState>) {
    state.dock_visible.store(false, Ordering::Relaxed);
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.hide();
    }
}

pub fn create_or_show_settings(
    app: &AppHandle,
    focus_item_id: Option<String>,
    initial_view: Option<String>,
) -> Result<(), String> {
    if let Some(existing) = app.get_webview_window("settings") {
        let _ = existing.show();
        let _ = existing.set_focus();
        if let Some(hwnd) = win32::hwnd_from_window(&existing) {
            let _ = unsafe { windows::Win32::UI::WindowsAndMessaging::SetForegroundWindow(hwnd) };
        }
        if let Some(id) = focus_item_id {
            let _ = existing.emit("settings-focus-item", id);
        }
        if let Some(view) = initial_view {
            let _ = existing.emit("settings-open-view", view);
        }
        return Ok(());
    }

    let state = app.state::<AppState>();
    let mon_id = state.monitor_id.lock().unwrap().clone();
    let mon = win32::pick_target_monitor(mon_id.as_deref());
    let scale = mon.scale_factor;
    let work_x = mon.work_x as f64 / scale;
    let work_y = mon.work_y as f64 / scale;
    let work_w = mon.work_width as f64 / scale;
    let work_h = mon.work_height as f64 / scale;
    let win_w = SETTINGS_WIDTH;
    let win_h = SETTINGS_HEIGHT.min((work_h - 16.0).max(480.0));
    let x = work_x + (work_w - win_w) / 2.0;
    let y = work_y + (work_h - win_h) / 2.0;

    let mut init_script = "window.__UNTITLED_WINDOW__ = 'settings';".to_string();
    if let Some(ref id) = focus_item_id {
        let json_id = serde_json::to_string(id).unwrap_or_else(|_| "null".to_string());
        init_script.push_str(&format!(" window.__UNTITLED_FOCUS_ITEM__ = {};", json_id));
    }
    if let Some(ref view) = initial_view {
        let json_view = serde_json::to_string(view).unwrap_or_else(|_| "null".to_string());
        init_script.push_str(&format!(" window.__UNTITLED_INITIAL_VIEW__ = {};", json_view));
    }

    let win = WebviewWindowBuilder::new(app, "settings", WebviewUrl::App("index.html".into()))
        .title("the untitled dock — settings")
        .inner_size(win_w, win_h)
        .position(x, y)
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .resizable(false)
        .maximizable(false)
        .minimizable(false)
        .skip_taskbar(false)
        .always_on_top(false)
        .background_color(Color(0, 0, 0, 0))
        .initialization_script(&init_script)
        .build()
        .map_err(|e| format!("Could not open settings window: {}", e))?;

    if let Some(hwnd) = win32::hwnd_from_window(&win) {
        win32::apply_settings_window_styles(hwnd);
        let _ = unsafe { windows::Win32::UI::WindowsAndMessaging::SetForegroundWindow(hwnd) };
    }
    let _ = win.set_focus();
    Ok(())
}

#[tauri::command]
pub async fn open_settings_window(
    app: AppHandle,
    focus_item_id: Option<String>,
    initial_view: Option<String>,
) -> Result<(), String> {
    create_or_show_settings(&app, focus_item_id, initial_view)
}

pub fn prewarm_context_menu(app: &AppHandle) {
    if app.get_webview_window("menu").is_some() {
        return;
    }
    if let Ok(win) = WebviewWindowBuilder::new(app, "menu", WebviewUrl::App("index.html".into()))
        .title("menu")
        .inner_size(MENU_WIDTH, MENU_HEIGHT_DOCK)
        .position(-10000.0, -10000.0)
        .visible(false)
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .resizable(false)
        .maximizable(false)
        .minimizable(false)
        .skip_taskbar(true)
        .always_on_top(true)
        .background_color(Color(0, 0, 0, 0))
        .initialization_script("window.__UNTITLED_WINDOW__ = 'menu';")
        .build()
    {
        if let Some(hwnd) = win32::hwnd_from_window(&win) {
            win32::apply_popup_window_styles(hwnd);
        }
    }
}

#[tauri::command]
pub fn reveal_context_menu(app: AppHandle, state: State<AppState>) {
    if !state.menu_open.load(Ordering::Relaxed) {
        return;
    }
    if let Some(win) = app.get_webview_window("menu") {
        let _ = win.show();
        if let Some(hwnd) = win32::hwnd_from_window(&win) {
            win32::apply_popup_window_styles(hwnd);
            let _ = unsafe { windows::Win32::UI::WindowsAndMessaging::SetForegroundWindow(hwnd) };
        }
        let _ = win.set_focus();
    }
}

#[tauri::command]
pub async fn open_context_menu(
    app: AppHandle,
    state: State<'_, AppState>,
    payload: ContextMenuPayload,
) -> Result<(), String> {
    // Exact symmetric height for item menu header + actions + outer shadow margin
    let height = if payload.kind == "item" {
        let base = 248.0;
        if payload.is_running {
            base + 34.0
        } else {
            base
        }
    } else {
        MENU_HEIGHT_DOCK
    };

    *state.context_menu_payload.lock().unwrap() = Some(payload.clone());
    state.menu_open.store(true, Ordering::Relaxed);

    let mon_id = state.monitor_id.lock().unwrap().clone();
    let mon = win32::pick_target_monitor(mon_id.as_deref());
    let scale = mon.scale_factor;
    let edge = normalize_position(&payload.position);

    let cursor = win32::get_cursor_pos();
    let (cx_phys, cy_phys) = if let Some(pt) = cursor {
        (pt.x as f64, pt.y as f64)
    } else {
        (payload.screen_x * scale, payload.screen_y * scale)
    };

    let w_phys = MENU_WIDTH * scale;
    let h_phys = height * scale;
    let gap_phys = 8.0 * scale;
    let min_x = mon.work_x as f64;
    let max_x = mon.work_x as f64 + mon.work_width as f64 - w_phys;
    let min_y = mon.work_y as f64;
    let max_y = mon.work_y as f64 + mon.work_height as f64 - h_phys;

    // Anchor the visible menu card cleanly outside the visible dock capsule on all 4 edges
    let dock_bounds = app
        .get_webview_window("main")
        .and_then(|w| win32::hwnd_from_window(&w))
        .and_then(win32::get_window_rect);
    let capsule = state.capsule_rect.lock().unwrap().clone();

    let (raw_x, raw_y) = match (dock_bounds, capsule) {
        (Some(wr), Some(cap)) => match edge {
            "top" => (
                cx_phys - w_phys / 2.0,
                wr.top as f64 + (cap.y + cap.height) * scale + gap_phys - 18.0 * scale,
            ),
            "left" => (
                wr.left as f64 + (cap.x + cap.width) * scale + gap_phys - 18.0 * scale,
                cy_phys - h_phys / 2.0,
            ),
            "right" => (
                wr.left as f64 + cap.x * scale - gap_phys - w_phys + 18.0 * scale,
                cy_phys - h_phys / 2.0,
            ),
            _ => (
                cx_phys - w_phys / 2.0,
                wr.top as f64 + cap.y * scale - gap_phys - h_phys + 22.0 * scale,
            ),
        },
        _ => match edge {
            "top" => (cx_phys - w_phys / 2.0, cy_phys + 12.0 * scale),
            "left" => (cx_phys + 12.0 * scale, cy_phys - h_phys / 2.0),
            "right" => (cx_phys - w_phys - 12.0 * scale, cy_phys - h_phys / 2.0),
            _ => (cx_phys - w_phys / 2.0, cy_phys - h_phys - 12.0 * scale),
        },
    };

    let target_x = raw_x.clamp(min_x, max_x.max(min_x));
    let target_y = raw_y.clamp(min_y, max_y.max(min_y));

    if let Some(existing) = app.get_webview_window("menu") {
        if let Some(hwnd) = win32::hwnd_from_window(&existing) {
            win32::apply_popup_window_styles(hwnd);
            let _ = unsafe {
                windows::Win32::UI::WindowsAndMessaging::SetWindowPos(
                    hwnd,
                    windows::Win32::UI::WindowsAndMessaging::HWND_TOPMOST,
                    target_x.round() as i32,
                    target_y.round() as i32,
                    w_phys.round() as i32,
                    h_phys.round() as i32,
                    windows::Win32::UI::WindowsAndMessaging::SWP_NOACTIVATE,
                )
            };
        }
        // Frontend updates DOM with the new payload and calls reveal_context_menu on next frame
        let _ = existing.emit("context-menu-payload", payload);
        return Ok(());
    }

    let win = WebviewWindowBuilder::new(&app, "menu", WebviewUrl::App("index.html".into()))
        .title("menu")
        .inner_size(MENU_WIDTH, height)
        .position(target_x / scale, target_y / scale)
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .resizable(false)
        .maximizable(false)
        .minimizable(false)
        .skip_taskbar(true)
        .always_on_top(true)
        .background_color(Color(0, 0, 0, 0))
        .initialization_script("window.__UNTITLED_WINDOW__ = 'menu';")
        .build()
        .map_err(|e| format!("Could not open context menu: {}", e))?;

    if let Some(hwnd) = win32::hwnd_from_window(&win) {
        win32::apply_popup_window_styles(hwnd);
        let _ = unsafe {
            windows::Win32::UI::WindowsAndMessaging::SetWindowPos(
                hwnd,
                windows::Win32::UI::WindowsAndMessaging::HWND_TOPMOST,
                target_x.round() as i32,
                target_y.round() as i32,
                w_phys.round() as i32,
                h_phys.round() as i32,
                windows::Win32::UI::WindowsAndMessaging::SWP_SHOWWINDOW,
            )
        };
        let _ = unsafe { windows::Win32::UI::WindowsAndMessaging::SetForegroundWindow(hwnd) };
    }
    let _ = win.set_focus();
    Ok(())
}

#[tauri::command]
pub fn get_context_menu_payload(state: State<AppState>) -> Option<ContextMenuPayload> {
    state.context_menu_payload.lock().unwrap().clone()
}

#[tauri::command]
pub fn close_context_menu(app: AppHandle, state: State<AppState>) {
    state.menu_open.store(false, Ordering::Relaxed);
    if let Some(win) = app.get_webview_window("menu") {
        let _ = win.hide();
    }
}

#[tauri::command]
pub fn notify_menu_action(app: AppHandle, action: String, item_id: Option<String>) {
    let state = app.state::<AppState>();
    state.menu_open.store(false, Ordering::Relaxed);
    if let Some(win) = app.get_webview_window("menu") {
        let _ = win.hide();
    }
    let _ = app.emit(
        "dock-menu-action",
        serde_json::json!({ "action": action, "itemId": item_id }),
    );
}

#[tauri::command]
pub fn quit_app(app: AppHandle, state: State<AppState>) {
    state.watcher_stop.store(true, Ordering::Relaxed);
    app.exit(0);
}

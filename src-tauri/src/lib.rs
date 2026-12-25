mod commands;
mod state;
mod win32;

use state::AppState;
use std::sync::atomic::Ordering;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{DragDropEvent, Emitter, Manager, RunEvent, WindowEvent};

pub fn run() {
    let app_state = AppState::new();

    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            let state = app.state::<AppState>();
            state.dock_visible.store(true, Ordering::Relaxed);
            state.dock_revealed.store(true, Ordering::Relaxed);
            if let Some(win) = app.get_webview_window("main") {
                let _ = win.show();
                let _ = app.emit("auto-hide-state", true);
            }
        }))
        .plugin(tauri_plugin_store::Builder::new().build())
        .manage(app_state)
        .invoke_handler(tauri::generate_handler![
            commands::applications::get_default_applications,
            commands::applications::list_installed_applications,
            commands::applications::launch_application,
            commands::applications::focus_application,
            commands::applications::reveal_in_explorer,
            commands::applications::empty_trash,
            commands::applications::pick_application,
            commands::applications::pick_folder,
            commands::applications::inspect_dropped_path,
            commands::applications::sync_tracked_apps,
            commands::applications::get_running_apps,
            commands::applications::get_startup_enabled,
            commands::applications::set_startup_enabled,
            commands::icons::extract_app_icon,
            commands::icons::get_app_icon_data_url,
            commands::icons::read_icon_data_url,
            commands::window::get_monitors,
            commands::window::update_dock_layout,
            commands::window::set_dock_behavior,
            commands::window::set_drag_active,
            commands::window::emit_store_changed,
            commands::window::show_dock,
            commands::window::hide_dock,
            commands::window::open_settings_window,
            commands::window::open_context_menu,
            commands::window::reveal_context_menu,
            commands::window::get_context_menu_payload,
            commands::window::close_context_menu,
            commands::window::notify_menu_action,
            commands::window::quit_app,
        ])
        .setup(|app| {
            let app_handle = app.handle().clone();

            // Set up system tray icon
            let show_item = MenuItem::with_id(app, "show", "Show Dock", true, None::<&str>)?;
            let add_item = MenuItem::with_id(app, "add", "Add Application…", true, None::<&str>)?;
            let settings_item = MenuItem::with_id(app, "settings", "Settings", true, None::<&str>)?;
            let sep = PredefinedMenuItem::separator(app)?;
            let quit_item = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
            let tray_menu = Menu::with_items(
                app,
                &[&show_item, &add_item, &settings_item, &sep, &quit_item],
            )?;

            let mut tray_builder = TrayIconBuilder::with_id("main-tray")
                .tooltip("the untitled dock")
                .menu(&tray_menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| {
                    match event.id.as_ref() {
                        "show" => {
                            let state = app.state::<AppState>();
                            state.dock_visible.store(true, Ordering::Relaxed);
                            state.dock_revealed.store(true, Ordering::Relaxed);
                            if let Some(win) = app.get_webview_window("main") {
                                let _ = win.show();
                                if let Some(hwnd) = win32::hwnd_from_window(&win) {
                                    let aot = state.always_on_top.load(Ordering::Relaxed);
                                    win32::apply_dock_window_styles(hwnd, aot);
                                    let pos = state.position.lock().unwrap().clone();
                                    let mon = state.monitor_id.lock().unwrap().clone();
                                    let (w, h) = *state.window_logical_size.lock().unwrap();
                                    win32::position_dock_window(hwnd, &pos, mon.as_deref(), w, h, aot, true);
                                }
                            }
                            let _ = app.emit("auto-hide-state", true);
                        }
                        "add" => {
                            let handle = app.clone();
                            tauri::async_runtime::spawn(async move {
                                let _ = commands::window::create_or_show_settings(
                                    &handle,
                                    None,
                                    Some("picker".to_string()),
                                );
                            });
                        }
                        "settings" => {
                            let handle = app.clone();
                            tauri::async_runtime::spawn(async move {
                                let _ = commands::window::create_or_show_settings(
                                    &handle,
                                    None,
                                    None,
                                );
                            });
                        }
                        "quit" => {
                            app.state::<AppState>()
                                .watcher_stop
                                .store(true, Ordering::Relaxed);
                            app.exit(0);
                        }
                        _ => {}
                    }
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        let app = tray.app_handle();
                        let state = app.state::<AppState>();
                        let visible = state.dock_visible.load(Ordering::Relaxed);
                        if !visible {
                            state.dock_visible.store(true, Ordering::Relaxed);
                            state.dock_revealed.store(true, Ordering::Relaxed);
                            if let Some(win) = app.get_webview_window("main") {
                                let _ = win.show();
                            }
                            let _ = app.emit("auto-hide-state", true);
                        } else {
                            let handle = app.clone();
                            tauri::async_runtime::spawn(async move {
                                let _ = commands::window::create_or_show_settings(
                                    &handle,
                                    None,
                                    None,
                                );
                            });
                        }
                    }
                });

            if let Some(icon) = app.default_window_icon() {
                tray_builder = tray_builder.icon(icon.clone());
            }
            let _tray = tray_builder.build(app)?;

            // Configure main dock window native Win32 behavior
            if let Some(main_win) = app.get_webview_window("main") {
                let _ = main_win.show();
                if let Some(hwnd) = win32::hwnd_from_window(&main_win) {
                    win32::apply_dock_window_styles(hwnd, true);
                    win32::position_dock_window(hwnd, "bottom", None, 440.0, 148.0, true, false);
                }

                // Native OS drag-and-drop onto dock to add apps/folders
                let drop_handle = app_handle.clone();
                main_win.on_window_event(move |event| match event {
                    WindowEvent::DragDrop(DragDropEvent::Drop { paths, .. }) => {
                        let string_paths: Vec<String> = paths
                            .iter()
                            .map(|p| p.to_string_lossy().into_owned())
                            .collect();
                        if !string_paths.is_empty() {
                            let _ = drop_handle.emit("files-dropped", string_paths);
                        }
                    }
                    WindowEvent::DragDrop(DragDropEvent::Enter { .. }) => {
                        let _ = drop_handle.emit("file-drag-hover", true);
                    }
                    WindowEvent::DragDrop(DragDropEvent::Leave) => {
                        let _ = drop_handle.emit("file-drag-hover", false);
                    }
                    _ => {}
                });
            }

            // Pre-warm the hidden right-click menu shortly after launch so first open is instant
            let prewarm_handle = app_handle.clone();
            std::thread::spawn(move || {
                std::thread::sleep(std::time::Duration::from_millis(600));
                let _ = prewarm_handle.run_on_main_thread({
                    let h = prewarm_handle.clone();
                    move || {
                        commands::window::prewarm_context_menu(&h);
                    }
                });
            });

            win32::start_dock_watcher(app_handle);
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building the untitled dock")
        .run(|app, event| {
            if let RunEvent::Exit = event {
                app.state::<AppState>()
                    .watcher_stop
                    .store(true, Ordering::Relaxed);
            }
        });
}

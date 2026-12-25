import { invoke } from "@tauri-apps/api/core";
import type {
  ContextMenuPayload,
  DefaultAppSeed,
  DockPosition,
  InstalledAppInfo,
  MonitorInfo,
  PickedApp,
} from "../types/dock";

export interface TrackedAppInput {
  id: string;
  path: string;
  resolvedTarget?: string;
}

export const ipc = {
  getDefaultApplications: () =>
    invoke<DefaultAppSeed[]>("get_default_applications"),

  listInstalledApplications: () =>
    invoke<InstalledAppInfo[]>("list_installed_applications"),

  launchApplication: (path: string) =>
    invoke<void>("launch_application", { path }),

  focusApplication: (path: string) =>
    invoke<boolean>("focus_application", { path }),

  revealInExplorer: (path: string) =>
    invoke<void>("reveal_in_explorer", { path }),

  emptyTrash: () => invoke<void>("empty_trash"),

  pickApplication: () => invoke<PickedApp | null>("pick_application"),

  pickFolder: () => invoke<PickedApp | null>("pick_folder"),

  inspectDroppedPath: (path: string) =>
    invoke<PickedApp>("inspect_dropped_path", { path }),

  extractAppIcon: (path: string) =>
    invoke<string>("extract_app_icon", { path }),

  getAppIconDataUrl: (path: string) =>
    invoke<string>("get_app_icon_data_url", { path }),

  readIconDataUrl: (path: string) =>
    invoke<string>("read_icon_data_url", { path }),

  syncTrackedApps: (items: TrackedAppInput[]) =>
    invoke<void>("sync_tracked_apps", { items }),

  getRunningApps: () => invoke<string[]>("get_running_apps"),

  getStartupEnabled: () => invoke<boolean>("get_startup_enabled"),

  setStartupEnabled: (enabled: boolean) =>
    invoke<void>("set_startup_enabled", { enabled }),

  getMonitors: () => invoke<MonitorInfo[]>("get_monitors"),

  updateDockLayout: (params: {
    width: number;
    height: number;
    capsuleX: number;
    capsuleY: number;
    capsuleW: number;
    capsuleH: number;
    position: DockPosition;
    monitorId: string | null;
  }) => invoke<void>("update_dock_layout", params),

  setDockBehavior: (
    autoHide: boolean,
    alwaysOnTop: boolean,
    position: DockPosition,
    monitorId: string | null
  ) =>
    invoke<void>("set_dock_behavior", {
      autoHide,
      alwaysOnTop,
      position,
      monitorId,
    }),

  setDragActive: (active: boolean) =>
    invoke<void>("set_drag_active", { active }),

  emitStoreChanged: () => invoke<void>("emit_store_changed"),

  openSettingsWindow: (
    focusItemId?: string,
    initialView?: "settings" | "apps" | "picker"
  ) =>
    invoke<void>("open_settings_window", {
      focusItemId: focusItemId ?? null,
      initialView: initialView ?? null,
    }),

  openContextMenu: (payload: ContextMenuPayload) =>
    invoke<void>("open_context_menu", { payload }),

  revealContextMenu: () => invoke<void>("reveal_context_menu"),

  getContextMenuPayload: () =>
    invoke<ContextMenuPayload | null>("get_context_menu_payload"),

  closeContextMenu: () => invoke<void>("close_context_menu"),

  notifyMenuAction: (action: string, itemId: string | null) =>
    invoke<void>("notify_menu_action", { action, itemId }),

  hideDock: () => invoke<void>("hide_dock"),

  showDock: () => invoke<void>("show_dock"),

  quitApp: () => invoke<void>("quit_app"),
};

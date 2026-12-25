export type ThemeMode = "dark" | "light";

export type DockPosition = "top" | "bottom" | "left" | "right";

export type DockStyle = "classic" | "island" | "translucent";

export interface DockAppItem {
  id: string;
  name: string;
  path: string;
  resolvedTarget?: string;
  nativeIconPath?: string;
  isTrash?: boolean;
}

export interface DockSettings {
  theme: ThemeMode;
  style: DockStyle;
  position: DockPosition;
  monitorId: string | null;
  iconSize: number; // 28 to 64
  iconSpacing: number; // 2 to 20
  autoHide: boolean;
  alwaysOnTop: boolean;
  startWithWindows: boolean;
}

export interface PersistedDockState {
  version: number;
  items: DockAppItem[];
  settings: DockSettings;
}

export interface MonitorInfo {
  id: string;
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
  workX: number;
  workY: number;
  workWidth: number;
  workHeight: number;
  scaleFactor: number;
  isPrimary: boolean;
}

export interface DefaultAppSeed {
  id: string;
  name: string;
  path: string;
  isTrash: boolean;
}

export interface InstalledAppInfo {
  name: string;
  path: string;
  isPackaged: boolean;
}

export interface PickedApp {
  name: string;
  path: string;
  resolvedTarget: string | null;
  isFolder: boolean;
}

export interface ContextMenuPayload {
  kind: "dock" | "item";
  itemId: string | null;
  itemName: string | null;
  itemPath: string | null;
  itemNativeIconPath: string | null;
  isRunning: boolean;
  isTrash: boolean;
  theme: ThemeMode;
  autoHide: boolean;
  position: DockPosition;
  screenX: number;
  screenY: number;
}

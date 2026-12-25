import type { DockPosition, DockSettings, DockStyle } from "../types/dock";

export const STORE_FILE = "dock-config.json";
export const STORE_KEY = "dockState";
export const SCHEMA_VERSION = 7;

export const DEFAULT_SETTINGS: DockSettings = {
  theme: "dark",
  style: "classic",
  position: "bottom",
  monitorId: null,
  iconSize: 42,
  iconSpacing: 8,
  autoHide: false,
  alwaysOnTop: true,
  startWithWindows: false,
};

export type DockSizePreset = "compact" | "default";

export const SIZE_PRESETS: Record<
  DockSizePreset,
  { iconSize: number; iconSpacing: number }
> = {
  compact: { iconSize: 34, iconSpacing: 5 },
  default: { iconSize: 42, iconSpacing: 8 },
};

export function detectSizePreset(iconSize: number): DockSizePreset {
  return iconSize <= 37 ? "compact" : "default";
}

export function normalizeDockStyle(raw: string | undefined | null): DockStyle {
  const lower = (raw ?? "").toLowerCase();
  if (lower === "island") return "island";
  if (lower === "translucent") return "translucent";
  return "classic";
}

export function normalizeDockPosition(raw: string | undefined | null): DockPosition {
  const lower = (raw ?? "").toLowerCase();
  if (lower === "top") return "top";
  if (lower === "left") return "left";
  if (lower === "right") return "right";
  return "bottom";
}

export function isVerticalPosition(pos: DockPosition): boolean {
  return pos === "left" || pos === "right";
}

export function createItemId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `item-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

/**
 * Reference-matched stadium capsule proportions adapted cleanly for horizontal
 * (top / bottom) and vertical (left / right) orientations.
 */
export function computeDockMetrics(
  iconSize: number,
  iconSpacing: number,
  position: DockPosition,
  style: DockStyle = "classic"
) {
  const size = Math.max(28, Math.min(64, Math.round(iconSize)));
  const rawGap = Math.max(2, Math.min(20, Math.round(iconSpacing)));
  const vertical = isVerticalPosition(position);

  const isIsland = style === "island";
  const gap = isIsland ? Math.max(2, Math.round(rawGap * 0.65)) : rawGap;
  const crossPad = isIsland
    ? Math.max(6, Math.round(size * 0.14))
    : Math.max(10, Math.round(size * 0.36));
  const mainPad = isIsland
    ? Math.max(8, Math.round(size * 0.28))
    : Math.max(12, Math.round(size * 0.44));
  const padX = vertical ? crossPad : mainPad;
  const padY = vertical ? mainPad : crossPad;
  const thickness = size + crossPad * 2;
  const radius = Math.round(thickness * (isIsland ? 0.5 : 0.45));

  return { iconSize: size, gap, padX, padY, crossPad, radius, vertical };
}

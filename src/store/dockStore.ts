import { create } from "zustand";
import { load, type Store } from "@tauri-apps/plugin-store";
import { arrayMove } from "@dnd-kit/sortable";
import type {
  DockAppItem,
  DockSettings,
  InstalledAppInfo,
  PersistedDockState,
} from "../types/dock";
import {
  DEFAULT_SETTINGS,
  SCHEMA_VERSION,
  SIZE_PRESETS,
  STORE_FILE,
  STORE_KEY,
  createItemId,
  detectSizePreset,
  normalizeDockPosition,
  normalizeDockStyle,
} from "../utils/defaults";
import { ipc } from "../utils/tauri";

let storePromise: Promise<Store> | null = null;

function getStore(): Promise<Store> {
  if (!storePromise) {
    storePromise = load(STORE_FILE, { autoSave: false, defaults: {} });
  }
  return storePromise;
}

async function readPersisted(): Promise<PersistedDockState | null> {
  const store = await getStore();
  try {
    await store.reload();
  } catch {
    return null;
  }
  const data = await store.get<PersistedDockState>(STORE_KEY);
  if (!data || !Array.isArray(data.items) || !data.settings) {
    return null;
  }
  return data;
}

async function writePersisted(items: DockAppItem[], settings: DockSettings) {
  const store = await getStore();
  const payload: PersistedDockState = {
    version: SCHEMA_VERSION,
    items,
    settings,
  };
  await store.set(STORE_KEY, payload);
  await store.save();
  await ipc.emitStoreChanged();
}

interface DockStoreState {
  hydrated: boolean;
  items: DockAppItem[];
  settings: DockSettings;
  runningIds: string[];
  isRevealed: boolean;
  isFullscreenHidden: boolean;
  toastMessage: string | null;

  hydrate: () => Promise<void>;
  reloadFromDisk: () => Promise<void>;
  setRunningIds: (ids: string[]) => void;
  setRevealed: (revealed: boolean) => void;
  setFullscreenHidden: (hidden: boolean) => void;
  showToast: (msg: string) => void;
  clearToast: () => void;

  updateSettings: (partial: Partial<DockSettings>) => Promise<void>;
  reorderItems: (activeId: string, overId: string) => Promise<void>;
  addItemFromPath: (path: string) => Promise<DockAppItem | null>;
  addInstalledApp: (app: InstalledAppInfo) => Promise<DockAppItem | null>;
  addPickedApplication: () => Promise<DockAppItem | null>;
  addPickedFolder: () => Promise<DockAppItem | null>;
  removeItem: (id: string) => Promise<void>;
  refreshNativeIcons: () => Promise<void>;
  resetDefaults: () => Promise<void>;
}

let toastTimer: number | null = null;

function sanitizeItem(
  raw: Partial<DockAppItem> & { id: string; name: string; path: string }
): DockAppItem {
  return {
    id: raw.id,
    name: raw.name,
    path: raw.path,
    resolvedTarget: raw.resolvedTarget,
    nativeIconPath: raw.nativeIconPath,
    isTrash: raw.isTrash,
  };
}

export const useDockStore = create<DockStoreState>((set, get) => ({
  hydrated: false,
  items: [],
  settings: DEFAULT_SETTINGS,
  runningIds: [],
  isRevealed: true,
  isFullscreenHidden: false,
  toastMessage: null,

  hydrate: async () => {
    try {
      const existing = await readPersisted();
      let startupEnabled = false;
      try {
        startupEnabled = await ipc.getStartupEnabled();
      } catch {
        startupEnabled = false;
      }

      if (existing && existing.items.length > 0) {
        const sanitizedItems = existing.items.map((it) => sanitizeItem(it));
        const normalizedPos = normalizeDockPosition(existing.settings.position);
        const needsSave =
          (existing.version ?? 1) < SCHEMA_VERSION ||
          normalizedPos !== existing.settings.position;

        const preset = detectSizePreset(
          existing.settings.iconSize ?? DEFAULT_SETTINGS.iconSize
        );
        const mergedSettings: DockSettings = {
          theme: existing.settings.theme === "light" ? "light" : "dark",
          style: normalizeDockStyle(existing.settings.style),
          position: normalizedPos,
          monitorId: existing.settings.monitorId ?? null,
          iconSize: SIZE_PRESETS[preset].iconSize,
          iconSpacing: SIZE_PRESETS[preset].iconSpacing,
          autoHide: Boolean(existing.settings.autoHide),
          alwaysOnTop: existing.settings.alwaysOnTop ?? true,
          startWithWindows: startupEnabled,
        };

        set({
          items: sanitizedItems,
          settings: mergedSettings,
          hydrated: true,
        });
        document.documentElement.dataset.theme = mergedSettings.theme;

        if (needsSave) {
          await writePersisted(sanitizedItems, mergedSettings);
        }

        await ipc.syncTrackedApps(
          sanitizedItems.map((it) => ({
            id: it.id,
            path: it.path,
            resolvedTarget: it.resolvedTarget,
          }))
        );
        void get().refreshNativeIcons();
        return;
      }

      const seeds = await ipc.getDefaultApplications();
      const initialItems: DockAppItem[] = seeds.map((seed) => ({
        id: seed.id,
        name: seed.name,
        path: seed.path,
        isTrash: seed.isTrash,
      }));
      const initialSettings: DockSettings = {
        ...DEFAULT_SETTINGS,
        startWithWindows: startupEnabled,
      };
      set({
        items: initialItems,
        settings: initialSettings,
        hydrated: true,
      });
      document.documentElement.dataset.theme = initialSettings.theme;
      await writePersisted(initialItems, initialSettings);
      await ipc.syncTrackedApps(
        initialItems.map((it) => ({ id: it.id, path: it.path }))
      );
      void get().refreshNativeIcons();
    } catch (err) {
      set({ hydrated: true });
      get().showToast(`Init failed: ${String(err)}`);
    }
  },

  reloadFromDisk: async () => {
    try {
      const existing = await readPersisted();
      if (!existing) return;
      const sanitizedItems = existing.items.map((it) => sanitizeItem(it));
      const preset = detectSizePreset(
        existing.settings.iconSize ?? DEFAULT_SETTINGS.iconSize
      );
      const mergedSettings: DockSettings = {
        ...DEFAULT_SETTINGS,
        ...existing.settings,
        style: normalizeDockStyle(existing.settings.style),
        position: normalizeDockPosition(existing.settings.position),
        iconSize: SIZE_PRESETS[preset].iconSize,
        iconSpacing: SIZE_PRESETS[preset].iconSpacing,
      };
      set({
        items: sanitizedItems,
        settings: mergedSettings,
      });
      document.documentElement.dataset.theme = mergedSettings.theme;
      await ipc.syncTrackedApps(
        sanitizedItems.map((it) => ({
          id: it.id,
          path: it.path,
          resolvedTarget: it.resolvedTarget,
        }))
      );
    } catch {
      // Ignore transient reload collisions
    }
  },

  setRunningIds: (ids) => {
    const prev = get().runningIds;
    if (prev.length === ids.length && prev.every((v, i) => v === ids[i])) {
      return;
    }
    set({ runningIds: ids });
  },

  setRevealed: (revealed) => set({ isRevealed: revealed }),

  setFullscreenHidden: (hidden) => set({ isFullscreenHidden: hidden }),

  showToast: (msg) => {
    if (toastTimer !== null) {
      window.clearTimeout(toastTimer);
    }
    set({ toastMessage: msg });
    toastTimer = window.setTimeout(() => {
      set({ toastMessage: null });
      toastTimer = null;
    }, 2800);
  },

  clearToast: () => {
    if (toastTimer !== null) {
      window.clearTimeout(toastTimer);
      toastTimer = null;
    }
    set({ toastMessage: null });
  },

  updateSettings: async (partial) => {
    const prevSettings = get().settings;
    const nextSettings: DockSettings = { ...prevSettings, ...partial };

    if (typeof partial.startWithWindows === "boolean") {
      try {
        await ipc.setStartupEnabled(partial.startWithWindows);
      } catch (err) {
        get().showToast(`Startup setting failed: ${String(err)}`);
        nextSettings.startWithWindows = prevSettings.startWithWindows;
      }
    }

    set({ settings: nextSettings });
    document.documentElement.dataset.theme = nextSettings.theme;

    const items = get().items;
    await writePersisted(items, nextSettings);
  },

  reorderItems: async (activeId, overId) => {
    if (activeId === overId) return;
    const items = get().items;
    const oldIndex = items.findIndex((i) => i.id === activeId);
    const newIndex = items.findIndex((i) => i.id === overId);
    if (oldIndex === -1 || newIndex === -1) return;

    const updated = arrayMove(items, oldIndex, newIndex);
    set({ items: updated });
    await writePersisted(updated, get().settings);
  },

  addItemFromPath: async (rawPath) => {
    try {
      const picked = await ipc.inspectDroppedPath(rawPath);
      const current = get().items;
      const existing = current.find(
        (it) => it.path.toLowerCase() === picked.path.toLowerCase()
      );
      if (existing) {
        get().showToast(`${picked.name} is already in the dock`);
        return existing;
      }

      let nativeIconPath: string | undefined;
      try {
        nativeIconPath = await ipc.extractAppIcon(picked.path);
      } catch {
        nativeIconPath = undefined;
      }

      const newItem: DockAppItem = {
        id: createItemId(),
        name: picked.name,
        path: picked.path,
        resolvedTarget: picked.resolvedTarget ?? undefined,
        nativeIconPath,
        isTrash: false,
      };

      const next = [...current, newItem];
      set({ items: next });
      await writePersisted(next, get().settings);
      await ipc.syncTrackedApps(
        next.map((it) => ({
          id: it.id,
          path: it.path,
          resolvedTarget: it.resolvedTarget,
        }))
      );
      return newItem;
    } catch (err) {
      get().showToast(`Could not add item: ${String(err)}`);
      return null;
    }
  },

  addInstalledApp: async (app) => {
    const current = get().items;
    const existing = current.find(
      (it) =>
        it.path.toLowerCase() === app.path.toLowerCase() ||
        it.name.toLowerCase() === app.name.toLowerCase()
    );
    if (existing) {
      get().showToast(`${app.name} is already in the dock`);
      return existing;
    }

    let nativeIconPath: string | undefined;
    try {
      nativeIconPath = await ipc.extractAppIcon(app.path);
    } catch {
      nativeIconPath = undefined;
    }

    const newItem: DockAppItem = {
      id: createItemId(),
      name: app.name,
      path: app.path,
      nativeIconPath,
      isTrash: false,
    };

    const next = [...current, newItem];
    set({ items: next });
    await writePersisted(next, get().settings);
    await ipc.syncTrackedApps(
      next.map((it) => ({
        id: it.id,
        path: it.path,
        resolvedTarget: it.resolvedTarget,
      }))
    );
    return newItem;
  },

  addPickedApplication: async () => {
    try {
      const picked = await ipc.pickApplication();
      if (!picked) return null;
      return await get().addItemFromPath(picked.path);
    } catch (err) {
      get().showToast(`Could not open picker: ${String(err)}`);
      return null;
    }
  },

  addPickedFolder: async () => {
    try {
      const picked = await ipc.pickFolder();
      if (!picked) return null;
      return await get().addItemFromPath(picked.path);
    } catch (err) {
      get().showToast(`Could not open folder picker: ${String(err)}`);
      return null;
    }
  },

  removeItem: async (id) => {
    const next = get().items.filter((it) => it.id !== id);
    set({ items: next });
    await writePersisted(next, get().settings);
    await ipc.syncTrackedApps(
      next.map((it) => ({
        id: it.id,
        path: it.path,
        resolvedTarget: it.resolvedTarget,
      }))
    );
  },

  refreshNativeIcons: async () => {
    const current = get().items;
    let changed = false;
    const next = await Promise.all(
      current.map(async (item) => {
        try {
          const freshPath = await ipc.extractAppIcon(item.path);
          if (freshPath !== item.nativeIconPath) {
            changed = true;
            return { ...item, nativeIconPath: freshPath };
          }
        } catch {
          // Leave existing or monogram fallback quietly
        }
        return item;
      })
    );
    if (changed) {
      set({ items: next });
      await writePersisted(next, get().settings);
    }
  },

  resetDefaults: async () => {
    const seeds = await ipc.getDefaultApplications();
    const freshItems: DockAppItem[] = seeds.map((seed) => ({
      id: seed.id,
      name: seed.name,
      path: seed.path,
      isTrash: seed.isTrash,
    }));
    const freshSettings: DockSettings = {
      ...DEFAULT_SETTINGS,
      startWithWindows: get().settings.startWithWindows,
    };
    set({ items: freshItems, settings: freshSettings });
    document.documentElement.dataset.theme = freshSettings.theme;
    await writePersisted(freshItems, freshSettings);
    await ipc.syncTrackedApps(
      freshItems.map((it) => ({ id: it.id, path: it.path }))
    );
    void get().refreshNativeIcons();
  },
}));

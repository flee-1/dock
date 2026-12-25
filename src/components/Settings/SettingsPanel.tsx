import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import {
  DndContext,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useDockStore } from "../../store/dockStore";
import { useAnimatedToast } from "../../hooks/useAnimatedToast";
import type {
  DockAppItem,
  DockPosition,
  DockStyle,
  InstalledAppInfo,
  MonitorInfo,
} from "../../types/dock";
import {
  SIZE_PRESETS,
  detectSizePreset,
  type DockSizePreset,
} from "../../utils/defaults";
import { ipc } from "../../utils/tauri";
import { NativeAppIcon } from "../AppIcon/NativeAppIcon";
import {
  UiAppearanceIcon,
  UiAppsIcon,
  UiBackIcon,
  UiBehaviorIcon,
  UiCheckIcon,
  UiCloseIcon,
  UiFolderOpenIcon,
  UiGripIcon,
  UiPlusIcon,
  UiPositionIcon,
  UiRestoreIcon,
  UiSearchIcon,
  UiSlidersIcon,
  UiSystemIcon,
  UiTrashIcon,
} from "../UiIcons";

type TabKey = "settings" | "apps";
type ViewKey = "settings" | "apps" | "picker";

const VIEW_ORDER: Record<ViewKey, number> = {
  settings: 0,
  apps: 1,
  picker: 2,
};

interface StylePickerProps {
  value: DockStyle;
  onChange: (style: DockStyle) => void;
}

function DockStylePicker({ value, onChange }: StylePickerProps) {
  const styles: Array<{ key: DockStyle; label: string }> = [
    { key: "classic", label: "Classic" },
    { key: "island", label: "Island" },
    { key: "translucent", label: "Translucent" },
  ];

  return (
    <div className="style-picker-wrap">
      <div
        className="style-picker-grid"
        role="radiogroup"
        aria-label="Dock style"
      >
        {styles.map((opt) => {
          const active = value === opt.key;
          return (
            <button
              key={opt.key}
              type="button"
              role="radio"
              aria-checked={active}
              className={`style-card${active ? " is-active" : ""}`}
              onClick={() => onChange(opt.key)}
            >
              <div className="style-card-stage" aria-hidden="true">
                <div className={`style-mini-dock is-${opt.key}`}>
                  <span className="style-mini-tile" />
                  <span className="style-mini-tile" />
                  <span className="style-mini-tile" />
                  <span className="style-mini-tile" />
                </div>
              </div>
              <span
                className={`style-card-label${active ? " is-active" : ""}`}
              >
                {opt.label}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

interface EdgePickerProps {
  value: DockPosition;
  onChange: (pos: DockPosition) => void;
}

function DockPositionPicker({ value, onChange }: EdgePickerProps) {
  const edges: Array<{ key: DockPosition; label: string }> = [
    { key: "top", label: "Top" },
    { key: "left", label: "Left" },
    { key: "right", label: "Right" },
    { key: "bottom", label: "Bottom" },
  ];

  return (
    <div className="edge-picker-wrap">
      <div className="edge-screen" role="radiogroup" aria-label="Dock position">
        <button
          type="button"
          role="radio"
          aria-checked={value === "top"}
          aria-label="Top"
          className={`edge-pill edge-top${value === "top" ? " is-active" : ""}`}
          onClick={() => onChange("top")}
        />
        <button
          type="button"
          role="radio"
          aria-checked={value === "left"}
          aria-label="Left"
          className={`edge-pill edge-left${value === "left" ? " is-active" : ""}`}
          onClick={() => onChange("left")}
        />
        <button
          type="button"
          role="radio"
          aria-checked={value === "right"}
          aria-label="Right"
          className={`edge-pill edge-right${value === "right" ? " is-active" : ""}`}
          onClick={() => onChange("right")}
        />
        <button
          type="button"
          role="radio"
          aria-checked={value === "bottom"}
          aria-label="Bottom"
          className={`edge-pill edge-bottom${value === "bottom" ? " is-active" : ""}`}
          onClick={() => onChange("bottom")}
        />
      </div>
      <div className="edge-labels">
        {edges.map((e) => (
          <button
            key={e.key}
            type="button"
            className={`edge-label-btn${value === e.key ? " is-active" : ""}`}
            onClick={() => onChange(e.key)}
          >
            {e.label}
          </button>
        ))}
      </div>
    </div>
  );
}

interface SortableAppRowProps {
  item: DockAppItem;
  isRemoving: boolean;
  onRemove: () => void;
}

function SortableAppRow({ item, isRemoving, onRemove }: SortableAppRowProps) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: item.id });

  const style: CSSProperties = {
    transform: CSS.Translate.toString(transform),
    transition: isDragging ? undefined : transition,
    opacity: isDragging ? 0.72 : undefined,
    zIndex: isDragging ? 20 : undefined,
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={`list-row-collapse${isRemoving ? " is-removing" : ""}`}
    >
      <div className="list-row-collapse-inner">
        <div className="list-row app-row">
          <button
            type="button"
            className="drag-handle"
            aria-label={`Reorder ${item.name}`}
            {...attributes}
            {...listeners}
          >
            <UiGripIcon />
          </button>

          <div className="app-row-preview">
            <NativeAppIcon
              name={item.name}
              path={item.path}
              nativeIconPath={item.nativeIconPath}
            />
          </div>

          <div className="app-row-info">
            <div className="app-row-name">{item.name}</div>
            <div className="app-row-path">
              {item.path.toLowerCase().startsWith("shell:")
                ? "Windows application"
                : item.path}
            </div>
          </div>

          <button
            type="button"
            className="icon-action-btn"
            aria-label={`Remove ${item.name}`}
            onClick={onRemove}
            disabled={isRemoving}
          >
            <UiTrashIcon />
          </button>
        </div>
      </div>
    </div>
  );
}

export function SettingsPanel() {
  const hydrated = useDockStore((s) => s.hydrated);
  const items = useDockStore((s) => s.items);
  const settings = useDockStore((s) => s.settings);
  const updateSettings = useDockStore((s) => s.updateSettings);
  const reorderItems = useDockStore((s) => s.reorderItems);
  const addInstalledApp = useDockStore((s) => s.addInstalledApp);
  const addPickedApplication = useDockStore((s) => s.addPickedApplication);
  const removeItem = useDockStore((s) => s.removeItem);
  const resetDefaults = useDockStore((s) => s.resetDefaults);
  const reloadFromDisk = useDockStore((s) => s.reloadFromDisk);
  const showToast = useDockStore((s) => s.showToast);
  const toastMessage = useDockStore((s) => s.toastMessage);
  const toast = useAnimatedToast(toastMessage);

  const initialView = (window as { __UNTITLED_INITIAL_VIEW__?: string })
    .__UNTITLED_INITIAL_VIEW__;
  const [tab, setTab] = useState<TabKey>(() =>
    initialView === "apps" || initialView === "picker" ? "apps" : "settings"
  );
  const [pickingApps, setPickingApps] = useState(
    () => initialView === "picker"
  );
  const [monitors, setMonitors] = useState<MonitorInfo[]>([]);
  const [installedApps, setInstalledApps] = useState<InstalledAppInfo[]>([]);
  const [loadingApps, setLoadingApps] = useState(false);
  const [query, setQuery] = useState("");
  const [removingIds, setRemovingIds] = useState<Set<string>>(() => new Set());
  const removeTimersRef = useRef<number[]>([]);

  const viewKey: ViewKey =
    tab === "settings" ? "settings" : pickingApps ? "picker" : "apps";
  const prevViewRef = useRef<ViewKey | null>(null);
  const slideDir =
    !prevViewRef.current || prevViewRef.current === viewKey
      ? ""
      : VIEW_ORDER[viewKey] > VIEW_ORDER[prevViewRef.current]
        ? "from-right"
        : "from-left";

  useEffect(() => {
    if (hydrated) {
      prevViewRef.current = viewKey;
    }
  }, [hydrated, viewKey]);

  useEffect(() => {
    return () => {
      for (const id of removeTimersRef.current) {
        window.clearTimeout(id);
      }
      removeTimersRef.current = [];
    };
  }, []);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } })
  );

  useEffect(() => {
    void ipc
      .getMonitors()
      .then(setMonitors)
      .catch(() => setMonitors([]));

    const unlisten = listen<void>("dock-store-changed", () => {
      void reloadFromDisk();
    });

    const unlistenView = listen<string>("settings-open-view", (e) => {
      const v = e.payload;
      if (v === "picker") {
        setTab("apps");
        setPickingApps(true);
      } else if (v === "apps") {
        setTab("apps");
        setPickingApps(false);
      } else if (v === "settings") {
        setTab("settings");
        setPickingApps(false);
      }
    });

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (pickingApps) {
          setPickingApps(false);
        } else {
          void getCurrentWindow().close();
        }
      }
    };
    window.addEventListener("keydown", onKey);

    return () => {
      window.removeEventListener("keydown", onKey);
      void unlisten.then((fn) => fn());
      void unlistenView.then((fn) => fn());
    };
  }, [pickingApps, reloadFromDisk]);

  useEffect(() => {
    if (!pickingApps || installedApps.length > 0) return;
    setLoadingApps(true);
    void ipc
      .listInstalledApplications()
      .then(setInstalledApps)
      .catch((err) => showToast(`Could not load apps: ${String(err)}`))
      .finally(() => setLoadingApps(false));
  }, [installedApps.length, pickingApps, showToast]);

  const filteredApps = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = q
      ? installedApps.filter((a) => a.name.toLowerCase().includes(q))
      : installedApps;
    return list.slice(0, 80);
  }, [installedApps, query]);

  const pinnedKeys = useMemo(() => {
    const s = new Set<string>();
    for (const it of items) {
      s.add(it.path.toLowerCase());
      s.add(it.name.toLowerCase());
    }
    return s;
  }, [items]);

  const handleSmoothRemove = useCallback(
    (id: string) => {
      setRemovingIds((prev) => {
        if (prev.has(id)) return prev;
        const next = new Set(prev);
        next.add(id);
        return next;
      });
      const timer = window.setTimeout(() => {
        void removeItem(id).finally(() => {
          setRemovingIds((prev) => {
            if (!prev.has(id)) return prev;
            const next = new Set(prev);
            next.delete(id);
            return next;
          });
        });
      }, 200);
      removeTimersRef.current.push(timer);
    },
    [removeItem]
  );

  if (!hydrated) return null;

  const handleClose = () => {
    void getCurrentWindow().close();
  };

  const handleTabSwitch = (next: TabKey) => {
    setTab(next);
    if (next !== "apps") {
      setPickingApps(false);
    }
  };

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (over && active.id !== over.id) {
      void reorderItems(String(active.id), String(over.id));
    }
  };

  return (
    <div className="settings-shell">
      <section className="settings-panel" aria-label="Settings">
        <header className="settings-header" data-tauri-drag-region>
          <span className="settings-title" data-tauri-drag-region>
            the untitled dock
          </span>
          <button
            type="button"
            className="settings-close"
            onClick={handleClose}
            aria-label="Close settings"
          >
            <UiCloseIcon />
          </button>
        </header>

        <div className="settings-tabs-wrap">
          <div className="settings-tabs" role="tablist">
            <span
              className={`settings-tabs-thumb${tab === "apps" ? " is-apps" : ""}`}
              aria-hidden="true"
            />
            <button
              type="button"
              role="tab"
              aria-selected={tab === "settings"}
              className={`settings-tab${tab === "settings" ? " is-active" : ""}`}
              onClick={() => handleTabSwitch("settings")}
            >
              <UiSlidersIcon />
              <span>Settings</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "apps"}
              className={`settings-tab${tab === "apps" ? " is-active" : ""}`}
              onClick={() => handleTabSwitch("apps")}
            >
              <UiAppsIcon />
              <span>Applications</span>
            </button>
          </div>
        </div>

        <div
          className={`settings-body${
            viewKey === "picker" ? " is-locked-scroll" : ""
          }`}
        >
          {viewKey === "settings" ? (
            <div key="settings" className={`settings-view-pane ${slideDir}`}>
              <div className="settings-section">
                <div className="settings-section-title">
                  <UiAppearanceIcon />
                  <span>Appearance</span>
                </div>
                <div className="settings-group">
                  <div className="settings-row">
                    <span className="settings-label">Theme</span>
                    <div className="segmented">
                      <span
                        className={`segmented-thumb${
                          settings.theme === "light" ? " is-right" : ""
                        }`}
                        aria-hidden="true"
                      />
                      <button
                        type="button"
                        className={`segmented-btn${
                          settings.theme === "dark" ? " is-active" : ""
                        }`}
                        onClick={() => void updateSettings({ theme: "dark" })}
                      >
                        Dark
                      </button>
                      <button
                        type="button"
                        className={`segmented-btn${
                          settings.theme === "light" ? " is-active" : ""
                        }`}
                        onClick={() => void updateSettings({ theme: "light" })}
                      >
                        Light
                      </button>
                    </div>
                  </div>

                  <DockStylePicker
                    value={settings.style}
                    onChange={(style) => void updateSettings({ style })}
                  />

                  <div className="settings-row">
                    <span className="settings-label">Size</span>
                    {(() => {
                      const activePreset = detectSizePreset(settings.iconSize);
                      return (
                        <div
                          className="segmented"
                          role="radiogroup"
                          aria-label="Dock size"
                        >
                          <span
                            className={`segmented-thumb${
                              activePreset === "compact" ? " is-right" : ""
                            }`}
                            aria-hidden="true"
                          />
                          {(
                            [
                              { key: "default", label: "Default" },
                              { key: "compact", label: "Compact" },
                            ] as Array<{ key: DockSizePreset; label: string }>
                          ).map((opt) => (
                            <button
                              key={opt.key}
                              type="button"
                              role="radio"
                              aria-checked={activePreset === opt.key}
                              className={`segmented-btn${
                                activePreset === opt.key ? " is-active" : ""
                              }`}
                              onClick={() =>
                                void updateSettings(SIZE_PRESETS[opt.key])
                              }
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                      );
                    })()}
                  </div>
                </div>
              </div>

              <div className="settings-section">
                <div className="settings-section-title">
                  <UiPositionIcon />
                  <span>Dock position</span>
                </div>
                <div className="settings-group">
                  <DockPositionPicker
                    value={settings.position}
                    onChange={(position) => void updateSettings({ position })}
                  />

                  {monitors.length > 1 && (
                    <div className="settings-row">
                      <span className="settings-label">Display</span>
                      <select
                        className="settings-select"
                        value={settings.monitorId ?? ""}
                        onChange={(e) =>
                          void updateSettings({
                            monitorId: e.target.value || null,
                          })
                        }
                      >
                        <option value="">Primary</option>
                        {monitors.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>
              </div>

              <div className="settings-section">
                <div className="settings-section-title">
                  <UiBehaviorIcon />
                  <span>Behavior</span>
                </div>
                <div className="settings-group">
                  <div className="settings-row">
                    <div>
                      <div className="settings-label">Auto-hide</div>
                      <div className="settings-sublabel">
                        Slide away when not in use
                      </div>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={settings.autoHide}
                      className={`toggle${settings.autoHide ? " is-on" : ""}`}
                      onClick={() =>
                        void updateSettings({ autoHide: !settings.autoHide })
                      }
                    >
                      <span className="toggle-thumb" />
                    </button>
                  </div>

                  <div className="settings-row">
                    <div>
                      <div className="settings-label">Always on top</div>
                      <div className="settings-sublabel">
                        Keep the dock above other windows
                      </div>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={settings.alwaysOnTop}
                      className={`toggle${settings.alwaysOnTop ? " is-on" : ""}`}
                      onClick={() =>
                        void updateSettings({
                          alwaysOnTop: !settings.alwaysOnTop,
                        })
                      }
                    >
                      <span className="toggle-thumb" />
                    </button>
                  </div>
                </div>
              </div>

              <div className="settings-section">
                <div className="settings-section-title">
                  <UiSystemIcon />
                  <span>System</span>
                </div>
                <div className="settings-group">
                  <div className="settings-row">
                    <div>
                      <div className="settings-label">Start with Windows</div>
                      <div className="settings-sublabel">
                        Open automatically when you sign in
                      </div>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={settings.startWithWindows}
                      className={`toggle${
                        settings.startWithWindows ? " is-on" : ""
                      }`}
                      onClick={() =>
                        void updateSettings({
                          startWithWindows: !settings.startWithWindows,
                        })
                      }
                    >
                      <span className="toggle-thumb" />
                    </button>
                  </div>

                  <div className="settings-row">
                    <span className="settings-label">Restore defaults</span>
                    <button
                      type="button"
                      className="action-btn is-compact has-icon"
                      onClick={() => void resetDefaults()}
                    >
                      <UiRestoreIcon size={12} />
                      <span>Restore</span>
                    </button>
                  </div>
                </div>
              </div>
            </div>
          ) : viewKey === "picker" ? (
            /* Dedicated full-height installed-apps picker with pinned header & smooth scroll list */
            <div
              key="picker"
              className={`settings-view-pane is-fill ${slideDir}`}
            >
              <div className="picker-view">
                <div className="picker-toolbar">
                  <button
                    type="button"
                    className="picker-back-btn"
                    onClick={() => setPickingApps(false)}
                  >
                    <UiBackIcon size={14} />
                    <span>Back</span>
                  </button>

                  <button
                    type="button"
                    className="action-btn is-picker has-icon"
                    onClick={() => void addPickedApplication()}
                  >
                    <UiFolderOpenIcon size={13} />
                    <span>Browse file…</span>
                  </button>
                </div>

                <div className="search-wrap">
                  <UiSearchIcon />
                  <input
                    type="text"
                    className="search-input"
                    placeholder="Search installed apps…"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    autoFocus
                  />
                  <button
                    type="button"
                    className={`search-clear-btn${query ? " is-visible" : ""}`}
                    aria-label="Clear search"
                    tabIndex={query ? 0 : -1}
                    onClick={() => setQuery("")}
                  >
                    <UiCloseIcon size={11} />
                  </button>
                </div>

                <div className="picker-scroll">
                  <div className="list-card">
                    {loadingApps ? (
                      <div className="list-empty">Loading installed apps…</div>
                    ) : filteredApps.length === 0 ? (
                      <div className="list-empty">No matching apps found.</div>
                    ) : (
                      filteredApps.map((app) => {
                        const alreadyPinned =
                          pinnedKeys.has(app.path.toLowerCase()) ||
                          pinnedKeys.has(app.name.toLowerCase());
                        return (
                          <div className="list-row installed-row" key={app.path}>
                            <div className="app-row-preview">
                              <NativeAppIcon name={app.name} path={app.path} />
                            </div>
                            <div className="app-row-info">
                              <div className="app-row-name">{app.name}</div>
                            </div>
                            <button
                              type="button"
                              className={`add-pill-btn${
                                alreadyPinned ? " is-added" : ""
                              }`}
                              disabled={alreadyPinned}
                              onClick={() => void addInstalledApp(app)}
                            >
                              {alreadyPinned ? (
                                <>
                                  <UiCheckIcon size={11} />
                                  <span>Added</span>
                                </>
                              ) : (
                                <>
                                  <UiPlusIcon size={11} />
                                  <span>Add</span>
                                </>
                              )}
                            </button>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <div
              key="apps"
              className={`settings-view-pane is-apps ${slideDir}`}
            >
              <div className="apps-toolbar">
                <button
                  type="button"
                  className="action-btn is-primary has-icon"
                  style={{ flex: 1 }}
                  onClick={() => setPickingApps(true)}
                >
                  <UiPlusIcon />
                  <span>Add application</span>
                </button>
                <button
                  type="button"
                  className="action-btn has-icon"
                  onClick={() => void addPickedApplication()}
                >
                  <UiFolderOpenIcon />
                  <span>Browse…</span>
                </button>
              </div>

              <div className="settings-section">
                <div className="settings-section-title">
                  <UiAppsIcon size={12} />
                  <span>On your dock</span>
                </div>
                <DndContext
                  sensors={sensors}
                  collisionDetection={closestCenter}
                  onDragEnd={handleDragEnd}
                >
                  <SortableContext
                    items={items.map((i) => i.id)}
                    strategy={verticalListSortingStrategy}
                  >
                    <div className="list-card">
                      {items.map((item) => (
                        <SortableAppRow
                          key={item.id}
                          item={item}
                          isRemoving={removingIds.has(item.id)}
                          onRemove={() => handleSmoothRemove(item.id)}
                        />
                      ))}
                      {items.length === 0 && (
                        <div className="list-empty">
                          No applications pinned yet.
                        </div>
                      )}
                    </div>
                  </SortableContext>
                </DndContext>
              </div>
            </div>
          )}
        </div>

        {toast.rendered && (
          <div
            className={`settings-toast${toast.leaving ? " is-leaving" : ""}`}
            role="status"
          >
            {toast.rendered}
          </div>
        )}
      </section>
    </div>
  );
}


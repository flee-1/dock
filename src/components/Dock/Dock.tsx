import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent,
} from "react";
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
  horizontalListSortingStrategy,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { listen } from "@tauri-apps/api/event";
import { useDockStore } from "../../store/dockStore";
import type { DockAppItem, DockPosition } from "../../types/dock";
import { SIZE_PRESETS, computeDockMetrics } from "../../utils/defaults";
import { ipc } from "../../utils/tauri";
import { useRunningApps } from "../../hooks/useRunningApps";
import { useReducedMotion } from "../../hooks/useReducedMotion";
import { useAnimatedToast } from "../../hooks/useAnimatedToast";
import { DockItem } from "./DockItem";

export function Dock() {
  const hydrated = useDockStore((s) => s.hydrated);
  const items = useDockStore((s) => s.items);
  const settings = useDockStore((s) => s.settings);
  const runningIds = useDockStore((s) => s.runningIds);
  const isRevealed = useDockStore((s) => s.isRevealed);
  const isFullscreenHidden = useDockStore((s) => s.isFullscreenHidden);
  const toastMessage = useDockStore((s) => s.toastMessage);
  const reorderItems = useDockStore((s) => s.reorderItems);
  const showToast = useDockStore((s) => s.showToast);
  const setRevealed = useDockStore((s) => s.setRevealed);
  const setFullscreenHidden = useDockStore((s) => s.setFullscreenHidden);
  const addItemFromPath = useDockStore((s) => s.addItemFromPath);
  const removeItem = useDockStore((s) => s.removeItem);
  const updateSettings = useDockStore((s) => s.updateSettings);
  const reloadFromDisk = useDockStore((s) => s.reloadFromDisk);

  const reducedMotion = useReducedMotion();
  const toast = useAnimatedToast(toastMessage);
  const [fileDragOver, setFileDragOver] = useState(false);

  // Separate visual edge from target edge so the dock slides off the old edge
  // completely before repositioning its HWND and gliding in from the new edge.
  type EdgePhase = "idle" | "exiting" | "entering-prep" | "entering";
  const [displayPosition, setDisplayPosition] = useState<DockPosition>(
    settings.position
  );
  const [edgePhase, setEdgePhase] = useState<EdgePhase>("entering-prep");
  const targetPosRef = useRef<DockPosition>(settings.position);
  const displayPosRef = useRef<DockPosition>(displayPosition);
  const initSyncedRef = useRef(false);
  const exitTimerRef = useRef<number | null>(null);
  const enterTimerRef = useRef<number | null>(null);
  const enterRaf1Ref = useRef<number | null>(null);
  const enterRaf2Ref = useRef<number | null>(null);
  const capsuleRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    displayPosRef.current = displayPosition;
  }, [displayPosition]);

  useEffect(() => {
    return () => {
      if (exitTimerRef.current !== null) window.clearTimeout(exitTimerRef.current);
      if (enterTimerRef.current !== null) window.clearTimeout(enterTimerRef.current);
      if (enterRaf1Ref.current !== null) window.cancelAnimationFrame(enterRaf1Ref.current);
      if (enterRaf2Ref.current !== null) window.cancelAnimationFrame(enterRaf2Ref.current);
    };
  }, []);

  useRunningApps();

  const runningSet = useMemo(() => new Set(runningIds), [runningIds]);

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: { distance: 6 },
    })
  );

  const orderedIds = useMemo(() => items.map((i) => i.id), [items]);

  const metrics = useMemo(
    () =>
      computeDockMetrics(
        settings.iconSize,
        settings.iconSpacing,
        displayPosition,
        settings.style
      ),
    [settings.iconSize, settings.iconSpacing, displayPosition, settings.style]
  );

  // Use the largest preset + Classic envelope for the transparent HWND so switching
  // Default <-> Compact or Classic <-> Island <-> Translucent never resizes or shifts
  // the native window (eliminating DWM/WebView2 resize jitter).
  const envelopeMetrics = useMemo(
    () =>
      computeDockMetrics(
        Math.max(settings.iconSize, SIZE_PRESETS.default.iconSize),
        Math.max(settings.iconSpacing, SIZE_PRESETS.default.iconSpacing),
        displayPosition,
        "classic"
      ),
    [displayPosition, settings.iconSize, settings.iconSpacing]
  );

  const capsuleStyle = useMemo(() => {
    // Dead-center the indicator between the tile's outer edge (0) and the
    // capsule's inner edge (crossPad). Anchored at -3px outside the tile.
    const dotSize = settings.style === "island" ? 2.5 : 3.5;
    const outerEdge = (metrics.crossPad + dotSize) / 2;
    const shift = Math.max(0, +(outerEdge - 3).toFixed(2));
    return {
      "--icon-size": `${metrics.iconSize}px`,
      "--dock-gap": `${metrics.gap}px`,
      "--dock-pad-x": `${metrics.padX}px`,
      "--dock-pad-y": `${metrics.padY}px`,
      "--dock-radius": `${metrics.radius}px`,
      "--indicator-shift": `${shift}px`,
    } as CSSProperties;
  }, [metrics, settings.style]);

  // Kick off entrance glide from the active edge once entering-prep paints
  const startEdgeEnter = useCallback(() => {
    if (enterRaf1Ref.current !== null) window.cancelAnimationFrame(enterRaf1Ref.current);
    if (enterRaf2Ref.current !== null) window.cancelAnimationFrame(enterRaf2Ref.current);
    if (enterTimerRef.current !== null) window.clearTimeout(enterTimerRef.current);

    if (reducedMotion) {
      setEdgePhase("idle");
      return;
    }
    setEdgePhase("entering-prep");
    enterRaf1Ref.current = window.requestAnimationFrame(() => {
      enterRaf2Ref.current = window.requestAnimationFrame(() => {
        setEdgePhase("entering");
        enterTimerRef.current = window.setTimeout(() => {
          setEdgePhase("idle");
          enterTimerRef.current = null;
        }, 380);
      });
    });
  }, [reducedMotion]);

  // Initial launch synchronization + slide-in from saved edge
  useEffect(() => {
    if (!hydrated || initSyncedRef.current) return;
    initSyncedRef.current = true;
    targetPosRef.current = settings.position;
    setDisplayPosition(settings.position);
    startEdgeEnter();
  }, [hydrated, settings.position, startEdgeEnter]);

  // Two-phase edge switch: tuck smoothly off the old edge, reposition HWND,
  // reorient capsule off-screen, then glide smoothly in from the new edge.
  useEffect(() => {
    if (!hydrated || !initSyncedRef.current) return;
    targetPosRef.current = settings.position;
    if (settings.position === displayPosRef.current) return;

    const alreadyOffscreen =
      reducedMotion ||
      isFullscreenHidden ||
      (settings.autoHide && !isRevealed);

    if (alreadyOffscreen) {
      if (exitTimerRef.current !== null) {
        window.clearTimeout(exitTimerRef.current);
        exitTimerRef.current = null;
      }
      setDisplayPosition(settings.position);
      setEdgePhase("idle");
      return;
    }

    // If an exit animation is already running, let it finish and land on the latest target
    if (exitTimerRef.current !== null) return;

    if (enterRaf1Ref.current !== null) window.cancelAnimationFrame(enterRaf1Ref.current);
    if (enterRaf2Ref.current !== null) window.cancelAnimationFrame(enterRaf2Ref.current);
    if (enterTimerRef.current !== null) window.clearTimeout(enterTimerRef.current);

    setEdgePhase("exiting");
    exitTimerRef.current = window.setTimeout(() => {
      exitTimerRef.current = null;
      const nextEdge = targetPosRef.current;
      setDisplayPosition(nextEdge);
      startEdgeEnter();
    }, 270);
  }, [
    hydrated,
    isFullscreenHidden,
    isRevealed,
    reducedMotion,
    settings.autoHide,
    settings.position,
    startEdgeEnter,
  ]);

  // Single owner of native dock behavior synced to the active visual edge
  useEffect(() => {
    if (!hydrated) return;
    void ipc.setDockBehavior(
      settings.autoHide,
      settings.alwaysOnTop,
      displayPosition,
      settings.monitorId
    );
  }, [
    displayPosition,
    hydrated,
    settings.alwaysOnTop,
    settings.autoHide,
    settings.monitorId,
  ]);

  const syncWindowGeometry = useCallback(() => {
    const count = Math.max(1, items.length);

    const envMain =
      count * envelopeMetrics.iconSize +
      Math.max(0, count - 1) * envelopeMetrics.gap +
      (envelopeMetrics.vertical ? envelopeMetrics.padY : envelopeMetrics.padX) * 2 +
      2;
    const envCross =
      envelopeMetrics.iconSize +
      (envelopeMetrics.vertical ? envelopeMetrics.padX : envelopeMetrics.padY) * 2 +
      2;
    const winW = (envelopeMetrics.vertical ? envCross : envMain) + 64;
    const winH = (envelopeMetrics.vertical ? envMain : envCross) + 64;

    const mainLen =
      count * metrics.iconSize +
      Math.max(0, count - 1) * metrics.gap +
      (metrics.vertical ? metrics.padY : metrics.padX) * 2 +
      2;
    const crossLen =
      metrics.iconSize +
      (metrics.vertical ? metrics.padX : metrics.padY) * 2 +
      2;
    const estCapsuleW = metrics.vertical ? crossLen : mainLen;
    const estCapsuleH = metrics.vertical ? mainLen : crossLen;

    const capsuleX =
      displayPosition === "left"
        ? 32
        : displayPosition === "right"
          ? winW - 32 - estCapsuleW
          : (winW - estCapsuleW) / 2;
    const capsuleY =
      displayPosition === "top"
        ? 32
        : displayPosition === "bottom"
          ? winH - 32 - estCapsuleH
          : (winH - estCapsuleH) / 2;

    void ipc.updateDockLayout({
      width: winW,
      height: winH,
      capsuleX,
      capsuleY,
      capsuleW: estCapsuleW,
      capsuleH: estCapsuleH,
      position: displayPosition,
      monitorId: settings.monitorId,
    });
  }, [displayPosition, envelopeMetrics, items.length, metrics, settings.monitorId]);

  useLayoutEffect(() => {
    if (!hydrated) return;
    syncWindowGeometry();
    const raf = window.requestAnimationFrame(syncWindowGeometry);
    return () => window.cancelAnimationFrame(raf);
  }, [hydrated, syncWindowGeometry]);

  useEffect(() => {
    const unlisteners: Array<Promise<() => void>> = [];

    unlisteners.push(
      listen<boolean>("auto-hide-state", (e) => setRevealed(e.payload))
    );

    unlisteners.push(
      listen<boolean>("fullscreen-hidden", (e) => setFullscreenHidden(e.payload))
    );

    unlisteners.push(
      listen<void>("dock-store-changed", () => {
        void reloadFromDisk();
      })
    );

    unlisteners.push(
      listen<string[]>("files-dropped", (e) => {
        setFileDragOver(false);
        void (async () => {
          for (const p of e.payload) {
            await addItemFromPath(p);
          }
        })();
      })
    );

    unlisteners.push(
      listen<boolean>("file-drag-hover", (e) => setFileDragOver(e.payload))
    );

    unlisteners.push(
      listen<{ action: string; itemId: string | null }>(
        "dock-menu-action",
        (e) => {
          const { action, itemId } = e.payload;
          const state = useDockStore.getState();
          const target = itemId
            ? state.items.find((it) => it.id === itemId)
            : undefined;

          switch (action) {
            case "add-app":
              void ipc.openSettingsWindow(undefined, "picker");
              break;
            case "open-settings":
              void ipc.openSettingsWindow();
              break;
            case "toggle-theme":
              void updateSettings({
                theme: state.settings.theme === "dark" ? "light" : "dark",
              });
              break;
            case "toggle-auto-hide":
              void updateSettings({ autoHide: !state.settings.autoHide });
              break;
            case "hide-dock":
              void ipc.hideDock();
              break;
            case "open-item":
              if (target) {
                void ipc
                  .launchApplication(target.path)
                  .catch((err) => showToast(String(err)));
              }
              break;
            case "focus-item":
              if (target) {
                void ipc.focusApplication(target.path);
              }
              break;
            case "reveal-item":
              if (target) {
                void ipc
                  .revealInExplorer(target.path)
                  .catch((err) => showToast(String(err)));
              }
              break;
            case "empty-trash":
              void ipc.emptyTrash().catch((err) => showToast(String(err)));
              break;
            case "remove-item":
              if (target) {
                void removeItem(target.id);
              }
              break;
            case "quit":
              void ipc.quitApp();
              break;
            default:
              break;
          }
        }
      )
    );

    return () => {
      for (const p of unlisteners) {
        void p.then((fn) => fn());
      }
    };
  }, [
    addItemFromPath,
    reloadFromDisk,
    removeItem,
    setFullscreenHidden,
    setRevealed,
    showToast,
    updateSettings,
  ]);

  const handleLaunch = useCallback(
    (item: DockAppItem) => {
      void ipc.launchApplication(item.path).catch((err) => {
        showToast(String(err));
      });
    },
    [showToast]
  );

  const handleDockContextMenu = useCallback(
    (e: MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      void ipc.openContextMenu({
        kind: "dock",
        itemId: null,
        itemName: null,
        itemPath: null,
        itemNativeIconPath: null,
        isRunning: false,
        isTrash: false,
        theme: settings.theme,
        autoHide: settings.autoHide,
        position: displayPosition,
        screenX: e.screenX,
        screenY: e.screenY,
      });
    },
    [displayPosition, settings.autoHide, settings.theme]
  );

  const handleItemContextMenu = useCallback(
    (e: MouseEvent, item: DockAppItem) => {
      e.preventDefault();
      e.stopPropagation();
      void ipc.openContextMenu({
        kind: "item",
        itemId: item.id,
        itemName: item.name,
        itemPath: item.path,
        itemNativeIconPath: item.nativeIconPath ?? null,
        isRunning: runningSet.has(item.id),
        isTrash: Boolean(item.isTrash),
        theme: settings.theme,
        autoHide: settings.autoHide,
        position: displayPosition,
        screenX: e.screenX,
        screenY: e.screenY,
      });
    },
    [displayPosition, runningSet, settings.autoHide, settings.theme]
  );

  const handleDragStart = useCallback(() => {
    void ipc.setDragActive(true);
  }, []);

  const handleDragEnd = useCallback(
    (event: DragEndEvent) => {
      void ipc.setDragActive(false);
      const { active, over } = event;
      if (over && active.id !== over.id) {
        void reorderItems(String(active.id), String(over.id));
      }
    },
    [reorderItems]
  );

  const handleDragCancel = useCallback(() => {
    void ipc.setDragActive(false);
  }, []);

  if (!hydrated) {
    return null;
  }

  const hidden = isFullscreenHidden || (settings.autoHide && !isRevealed);
  const sortStrategy = metrics.vertical
    ? verticalListSortingStrategy
    : horizontalListSortingStrategy;

  return (
    <main className={`dock-viewport pos-${displayPosition}`}>
      {toast.rendered && (
        <div
          className={`dock-toast${toast.leaving ? " is-leaving" : ""}`}
          role="status"
        >
          {toast.rendered}
        </div>
      )}

      <div
        className={`dock-capsule-wrap${hidden ? " is-hidden" : ""}${
          edgePhase === "exiting"
            ? " is-edge-exiting"
            : edgePhase === "entering-prep"
              ? " is-edge-prep"
              : edgePhase === "entering"
                ? " is-edge-entering"
                : ""
        }`}
      >
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragStart={handleDragStart}
          onDragEnd={handleDragEnd}
          onDragCancel={handleDragCancel}
        >
          <SortableContext items={orderedIds} strategy={sortStrategy}>
            <nav
              ref={capsuleRef}
              className={`dock-capsule style-${settings.style}${
                metrics.vertical ? " is-vertical" : ""
              }${fileDragOver ? " is-file-drag-over" : ""}`}
              style={capsuleStyle}
              aria-label="the untitled dock"
              onContextMenu={handleDockContextMenu}
            >
              {items.map((item) => (
                <DockItem
                  key={item.id}
                  item={item}
                  isRunning={runningSet.has(item.id)}
                  onLaunch={handleLaunch}
                  onContextMenu={handleItemContextMenu}
                />
              ))}
            </nav>
          </SortableContext>
        </DndContext>
      </div>
    </main>
  );
}

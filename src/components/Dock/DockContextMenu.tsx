import { useEffect, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import type { ContextMenuPayload } from "../../types/dock";
import { ipc } from "../../utils/tauri";
import { NativeAppIcon } from "../AppIcon/NativeAppIcon";
import {
  UiBringFrontIcon,
  UiEyeIcon,
  UiFolderOpenIcon,
  UiOpenIcon,
  UiPlusIcon,
  UiPowerIcon,
  UiSlidersIcon,
  UiThemeIcon,
  UiTrashIcon,
} from "../UiIcons";

export function DockContextMenu() {
  const [payload, setPayload] = useState<ContextMenuPayload | null>(null);
  const [openSeq, setOpenSeq] = useState(0);
  const openedAtRef = useRef<number>(Date.now());
  const wasFocusedRef = useRef<boolean>(false);
  const isOpenRef = useRef<boolean>(false);
  const revealRaf1Ref = useRef<number | null>(null);
  const revealRaf2Ref = useRef<number | null>(null);

  useEffect(() => {
    openedAtRef.current = Date.now();
    wasFocusedRef.current = false;

    void ipc.getContextMenuPayload().then((data) => {
      if (data) {
        isOpenRef.current = true;
        document.documentElement.dataset.theme = data.theme;
        setPayload(data);
        setOpenSeq((n) => n + 1);
      }
    });

    const unlistenPayload = listen<ContextMenuPayload>(
      "context-menu-payload",
      (event) => {
        openedAtRef.current = Date.now();
        wasFocusedRef.current = false;
        isOpenRef.current = true;
        document.documentElement.dataset.theme = event.payload.theme;
        setPayload(event.payload);
        setOpenSeq((n) => n + 1);

        if (revealRaf1Ref.current !== null) {
          window.cancelAnimationFrame(revealRaf1Ref.current);
        }
        if (revealRaf2Ref.current !== null) {
          window.cancelAnimationFrame(revealRaf2Ref.current);
        }
        revealRaf1Ref.current = window.requestAnimationFrame(() => {
          revealRaf2Ref.current = window.requestAnimationFrame(() => {
            if (isOpenRef.current) {
              void ipc.revealContextMenu();
            }
          });
        });
      }
    );

    const win = getCurrentWindow();
    const unlistenBlur = win.onFocusChanged(({ payload: focused }) => {
      if (!isOpenRef.current) return;
      if (focused) {
        wasFocusedRef.current = true;
        return;
      }
      if (wasFocusedRef.current || Date.now() - openedAtRef.current > 450) {
        isOpenRef.current = false;
        void ipc.closeContextMenu();
      }
    });

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && isOpenRef.current) {
        isOpenRef.current = false;
        void ipc.closeContextMenu();
      }
    };
    window.addEventListener("keydown", onKeyDown);

    return () => {
      window.removeEventListener("keydown", onKeyDown);
      if (revealRaf1Ref.current !== null) {
        window.cancelAnimationFrame(revealRaf1Ref.current);
      }
      if (revealRaf2Ref.current !== null) {
        window.cancelAnimationFrame(revealRaf2Ref.current);
      }
      void unlistenPayload.then((fn) => fn());
      void unlistenBlur.then((fn) => fn());
    };
  }, []);

  if (!payload) return null;

  const trigger = (action: string) => {
    isOpenRef.current = false;
    void ipc.notifyMenuAction(action, payload.itemId);
  };

  return (
    <div className="menu-shell">
      <div
        key={openSeq}
        className={`menu-surface pos-${payload.position}`}
        role="menu"
      >
        {payload.kind === "item" ? (
          <>
            {/* Real Windows application icon header */}
            <div className="menu-header">
              <div className="menu-header-icon">
                <NativeAppIcon
                  frameless
                  name={payload.itemName ?? "Application"}
                  path={payload.itemPath ?? ""}
                  nativeIconPath={payload.itemNativeIconPath ?? undefined}
                />
              </div>
              <span className="menu-header-name">
                {payload.itemName ?? "Application"}
              </span>
            </div>

            <div className="menu-divider" />

            {/* Custom monochromatic spring-rigged UI icons for actions */}
            <button
              type="button"
              className="menu-item"
              role="menuitem"
              onClick={() => trigger("open-item")}
            >
              <span className="menu-item-main">
                <UiOpenIcon />
                <span>Open</span>
              </span>
            </button>

            {payload.isRunning && (
              <button
                type="button"
                className="menu-item"
                role="menuitem"
                onClick={() => trigger("focus-item")}
              >
                <span className="menu-item-main">
                  <UiBringFrontIcon />
                  <span>Bring to Front</span>
                </span>
              </button>
            )}

            {payload.isTrash ? (
              <button
                type="button"
                className="menu-item"
                role="menuitem"
                onClick={() => trigger("empty-trash")}
              >
                <span className="menu-item-main">
                  <UiTrashIcon />
                  <span>Empty Trash</span>
                </span>
              </button>
            ) : (
              <button
                type="button"
                className="menu-item"
                role="menuitem"
                onClick={() => trigger("reveal-item")}
              >
                <span className="menu-item-main">
                  <UiFolderOpenIcon />
                  <span>Show in Explorer</span>
                </span>
              </button>
            )}

            <button
              type="button"
              className="menu-item"
              role="menuitem"
              onClick={() => trigger("remove-item")}
            >
              <span className="menu-item-main">
                <UiTrashIcon />
                <span>Remove from Dock</span>
              </span>
            </button>

            <div className="menu-divider" />

            <button
              type="button"
              className="menu-item"
              role="menuitem"
              onClick={() => trigger("open-settings")}
            >
              <span className="menu-item-main">
                <UiSlidersIcon />
                <span>Settings</span>
              </span>
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              className="menu-item"
              role="menuitem"
              onClick={() => trigger("add-app")}
            >
              <span className="menu-item-main">
                <UiPlusIcon />
                <span>Add Application</span>
              </span>
            </button>
            <button
              type="button"
              className="menu-item"
              role="menuitem"
              onClick={() => trigger("toggle-theme")}
            >
              <span className="menu-item-main">
                <UiThemeIcon />
                <span>Theme</span>
              </span>
              <span className="menu-item-meta">
                {payload.theme === "dark" ? "Light" : "Dark"}
              </span>
            </button>
            <button
              type="button"
              className="menu-item"
              role="menuitem"
              onClick={() => trigger("toggle-auto-hide")}
            >
              <span className="menu-item-main">
                <UiEyeIcon />
                <span>Auto-hide</span>
              </span>
              <span className="menu-item-meta">
                {payload.autoHide ? "On" : "Off"}
              </span>
            </button>
            <div className="menu-divider" />
            <button
              type="button"
              className="menu-item"
              role="menuitem"
              onClick={() => trigger("open-settings")}
            >
              <span className="menu-item-main">
                <UiSlidersIcon />
                <span>Settings</span>
              </span>
            </button>
            <button
              type="button"
              className="menu-item"
              role="menuitem"
              onClick={() => trigger("quit")}
            >
              <span className="menu-item-main">
                <UiPowerIcon />
                <span>Quit</span>
              </span>
            </button>
          </>
        )}
      </div>
    </div>
  );
}

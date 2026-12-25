import { memo, useEffect, useRef, useState, type MouseEvent } from "react";
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import type { DockAppItem } from "../../types/dock";
import { NativeAppIcon } from "../AppIcon/NativeAppIcon";

interface DockItemProps {
  item: DockAppItem;
  isRunning: boolean;
  onLaunch: (item: DockAppItem) => void;
  onContextMenu: (e: MouseEvent, item: DockAppItem) => void;
}

export const DockItem = memo<DockItemProps>(
  ({ item, isRunning, onLaunch, onContextMenu }) => {
    const [pressed, setPressed] = useState(false);
    const pressTimerRef = useRef<number | null>(null);

    useEffect(() => {
      return () => {
        if (pressTimerRef.current !== null) {
          window.clearTimeout(pressTimerRef.current);
        }
      };
    }, []);

    const {
      attributes,
      listeners,
      setNodeRef,
      transform,
      transition,
      isDragging,
    } = useSortable({ id: item.id });

    const sizeTransition =
      "width 300ms cubic-bezier(0.22, 1, 0.36, 1), height 300ms cubic-bezier(0.22, 1, 0.36, 1)";
    const style = {
      transform: CSS.Translate.toString(transform),
      transition: isDragging
        ? undefined
        : transition
          ? `${transition}, ${sizeTransition}`
          : sizeTransition,
    };

    const handleClick = () => {
      if (isDragging) return;
      if (pressTimerRef.current !== null) {
        window.clearTimeout(pressTimerRef.current);
      }
      setPressed(true);
      pressTimerRef.current = window.setTimeout(() => {
        setPressed(false);
        pressTimerRef.current = null;
      }, 140);
      onLaunch(item);
    };

    return (
      <button
        ref={setNodeRef}
        type="button"
        style={style}
        className={`dock-item${isRunning ? " is-running" : ""}${
          isDragging ? " is-dragging" : ""
        }${pressed ? " is-pressed" : ""}`}
        aria-label={item.name}
        onClick={handleClick}
        onContextMenu={(e) => onContextMenu(e, item)}
        {...attributes}
        {...listeners}
      >
        <div className="dock-item-visual">
          <NativeAppIcon
            name={item.name}
            path={item.path}
            nativeIconPath={item.nativeIconPath}
          />
        </div>
        <span className="dock-indicator" aria-hidden="true" />
      </button>
    );
  }
);

DockItem.displayName = "DockItem";

import { memo, useEffect, useState } from "react";
import {
  getCachedAppIcon,
  loadNativeAppIconDataUrl,
} from "../../utils/appIconService";

interface AppIconViewProps {
  name: string;
  path: string;
  nativeIconPath?: string;
  frameless?: boolean;
}

/**
 * Native Windows application icon component — always displays the real
 * extracted Windows icon preserving original colors, artwork, and transparency.
 * Uses a quiet monogram initial only as a last-resort fallback when Windows
 * cannot provide any icon resource.
 */
export const NativeAppIcon = memo<AppIconViewProps>(
  ({ name, path, nativeIconPath, frameless = false }) => {
    const [resolved, setResolved] = useState<{ path: string; url: string } | null>(
      () => {
        if (!path) return null;
        const cached = getCachedAppIcon(path) ?? getCachedAppIcon(nativeIconPath);
        return cached ? { path, url: cached } : null;
      }
    );

    useEffect(() => {
      if (!path) return;
      const cached = getCachedAppIcon(path) ?? getCachedAppIcon(nativeIconPath);
      if (cached) {
        setResolved({ path, url: cached });
        return;
      }

      let cancelled = false;
      void loadNativeAppIconDataUrl(path, nativeIconPath)
        .then((url) => {
          if (!cancelled) {
            setResolved({ path, url });
          }
        })
        .catch(() => {
          if (!cancelled) {
            setResolved(null);
          }
        });

      return () => {
        cancelled = true;
      };
    }, [path, nativeIconPath]);

    const activeUrl = path && resolved?.path === path ? resolved.url : null;
    const initial = (name.trim().charAt(0) || "?").toUpperCase();

    if (frameless) {
      if (activeUrl) {
        return (
          <img
            className="icon-frameless-img"
            src={activeUrl}
            alt=""
            draggable={false}
          />
        );
      }
      return <span className="icon-fallback-initial is-mini">{initial}</span>;
    }

    if (activeUrl) {
      return (
        <div className="icon-tile">
          <img
            className="icon-native-img"
            src={activeUrl}
            alt=""
            draggable={false}
          />
        </div>
      );
    }

    return (
      <div className="icon-tile">
        <span className="icon-fallback-initial">{initial}</span>
      </div>
    );
  }
);

NativeAppIcon.displayName = "NativeAppIcon";

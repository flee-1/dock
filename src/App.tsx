import { useEffect } from "react";
import { Dock } from "./components/Dock/Dock";
import { DockContextMenu } from "./components/Dock/DockContextMenu";
import { SettingsPanel } from "./components/Settings/SettingsPanel";
import { useDockStore } from "./store/dockStore";

function resolveWindowKind(): "dock" | "settings" | "menu" {
  const injected = (window as unknown as Record<string, unknown>)
    .__UNTITLED_WINDOW__;
  if (injected === "settings") return "settings";
  if (injected === "menu") return "menu";
  const params = new URLSearchParams(window.location.search);
  const w = params.get("window");
  if (w === "settings") return "settings";
  if (w === "menu") return "menu";
  return "dock";
}

export function App() {
  const windowKind = resolveWindowKind();
  const hydrate = useDockStore((s) => s.hydrate);

  useEffect(() => {
    if (windowKind !== "menu") {
      void hydrate();
    }
  }, [hydrate, windowKind]);

  if (windowKind === "settings") {
    return <SettingsPanel />;
  }
  if (windowKind === "menu") {
    return <DockContextMenu />;
  }
  return <Dock />;
}

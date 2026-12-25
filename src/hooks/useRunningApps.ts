import { useEffect } from "react";
import { listen } from "@tauri-apps/api/event";
import { useDockStore } from "../store/dockStore";
import { ipc } from "../utils/tauri";

export function useRunningApps() {
  const setRunningIds = useDockStore((s) => s.setRunningIds);
  const hydrated = useDockStore((s) => s.hydrated);

  useEffect(() => {
    if (!hydrated) return;
    let active = true;

    void ipc
      .getRunningApps()
      .then((ids) => {
        if (active) setRunningIds(ids);
      })
      .catch(() => undefined);

    const unlistenPromise = listen<string[]>("running-apps-changed", (event) => {
      if (active) {
        setRunningIds(event.payload);
      }
    });

    return () => {
      active = false;
      void unlistenPromise.then((fn) => fn());
    };
  }, [hydrated, setRunningIds]);
}

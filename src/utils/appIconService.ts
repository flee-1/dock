import { ipc } from "./tauri";

/**
 * Shared native Windows application-icon cache and deduplicated loader used
 * everywhere an app is represented: dock capsule, context menu header,
 * Settings -> Applications list, and the installed-apps browser.
 */
const urlCache = new Map<string, string>();
const inFlight = new Map<string, Promise<string>>();

function normalizeKey(ref: string): string {
  return ref.trim().toLowerCase();
}

export function getCachedAppIcon(ref: string | undefined | null): string | null {
  if (!ref) return null;
  return urlCache.get(normalizeKey(ref)) ?? null;
}

export function loadNativeAppIconDataUrl(
  appPath: string,
  cachedPath?: string
): Promise<string> {
  const appKey = normalizeKey(appPath);
  const cachedByApp = urlCache.get(appKey);
  if (cachedByApp) return Promise.resolve(cachedByApp);

  if (cachedPath) {
    const fileKey = normalizeKey(cachedPath);
    const cachedByFile = urlCache.get(fileKey);
    if (cachedByFile) {
      urlCache.set(appKey, cachedByFile);
      return Promise.resolve(cachedByFile);
    }
  }

  const pending = inFlight.get(appKey);
  if (pending) return pending;

  const task = (
    cachedPath
      ? ipc
          .readIconDataUrl(cachedPath)
          .catch(() => ipc.getAppIconDataUrl(appPath))
      : ipc.getAppIconDataUrl(appPath)
  )
    .then((url) => {
      urlCache.set(appKey, url);
      if (cachedPath) {
        urlCache.set(normalizeKey(cachedPath), url);
      }
      inFlight.delete(appKey);
      return url;
    })
    .catch((err) => {
      inFlight.delete(appKey);
      throw err;
    });

  inFlight.set(appKey, task);
  return task;
}

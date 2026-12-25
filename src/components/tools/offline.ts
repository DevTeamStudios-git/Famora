import { OFFLINE_PATHS } from "@/lib/tools/catalog";
import { forgetToolStores } from "@/lib/tools/store";
import { forgetNoteStores } from "@/lib/notes/store";

/** Cache names start with this; the same word is in public/sw.js. */
const CACHES = "famora-tools";

/**
 * Keeps the open tool, and the files it has loaded, for when there is no
 * connection. A tool that loads parts later (a graph, say) should load them
 * once while idle, or they are missing offline.
 */
export function keepPageOffline() {
  // The development server's files change under the same name.
  if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
  const path = window.location.pathname;
  if (!OFFLINE_PATHS.includes(path)) return;
  let ended = false;
  const timer = window.setTimeout(async () => {
    try {
      await navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" });
      const { active } = await navigator.serviceWorker.ready;
      if (ended) return;
      const files = performance.getEntriesByType("resource").map((entry) => entry.name).filter((url) => url.startsWith(`${window.location.origin}/_next/static/`));
      active?.postMessage({ type: "keep", path, files: [...new Set(files)] });
    } catch {
      // Without it the tool still works; it just needs a connection to open.
    }
  }, 2500);
  return () => { ended = true; window.clearTimeout(timer); };
}

/** After signing out: nothing of the last member stays in this browser. */
export async function forgetTools() {
  if ("caches" in window)
    await Promise.all((await caches.keys()).filter((name) => name.startsWith(CACHES)).map((name) => caches.delete(name)));
  await forgetToolStores();
  await forgetNoteStores();
}

/* Famora's service worker. It makes the personal tools and notebooks open without a
 * connection; every other page goes straight to the network.
 *   pages: the last good copy of each tool page, replaced on every visit
 *   files: the scripts, styles and fonts those pages need
 *   lists: which files belong to which page, to throw away the rest
 * Signing out deletes all three (src/components/tools/offline.ts). */
const TOOL_PATHS = ["/tools/calculator", "/tools/clock", "/tools/settings", "/notebook", "/notebook/personal"]; // as in src/lib/tools/catalog.ts
const PAGES = "famora-tools-pages-1";
const FILES = "famora-tools-files-1";
const LISTS = "famora-tools-lists-1";
const PATIENCE = 4000;

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys())
        if (name.startsWith("famora-tools") && ![PAGES, FILES, LISTS].includes(name)) await caches.delete(name);
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (request.mode === "navigate") {
    if (TOOL_PATHS.includes(url.pathname)) event.respondWith(openTool(request, url.pathname));
    // The installed app starts here: offline, go on to a tool that opens.
    else if (url.pathname === "/") event.respondWith(fetch(request).catch(openAnyTool));
  } else if (url.pathname.startsWith("/_next/static/")) {
    event.respondWith(fetch(request).catch(async () => (await caches.match(request.url)) ?? Response.error()));
  }
});

// An alarm's notification brings its page back, or opens it.
self.addEventListener("notificationclick", (event) => {
  const path = event.notification.data?.url;
  if (!TOOL_PATHS.includes(path)) return;
  event.notification.close();
  event.waitUntil(
    (async () => {
      const pages = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      const paths = pages.map((page) => new URL(page.url).pathname);
      const open = pages[paths.indexOf(path)] ?? pages[paths.findIndex((other) => TOOL_PATHS.includes(other))];
      if (open) await open.focus();
      else await self.clients.openWindow(path);
    })(),
  );
});

async function openTool(request, path) {
  const saved = await caches.match(path, { cacheName: PAGES });
  const network = fetch(request);
  if (!saved) return network;
  // A connection that is there but does not answer counts as none.
  let timer;
  const late = new Promise((resolve) => { timer = setTimeout(resolve, PATIENCE); });
  try {
    const response = await Promise.race([network, late]);
    if (!response || response.status >= 500) return saved;
    return response;
  } catch {
    return saved;
  } finally {
    clearTimeout(timer);
    network.catch(() => {});
  }
}
async function openAnyTool() {
  const [first] = await (await caches.open(PAGES)).keys();
  return first ? Response.redirect(first.url, 302) : Response.error();
}

let queue = Promise.resolve();
self.addEventListener("message", (event) => {
  const { type, path, files } = event.data ?? {};
  if (type !== "keep" || !TOOL_PATHS.includes(path) || !Array.isArray(files)) return;
  queue = queue.then(() => keep(path, files)).catch(() => {});
  event.waitUntil(queue);
});

async function keep(path, loaded) {
  const response = await fetch(path, { credentials: "same-origin", redirect: "manual" });
  // Signed out, or no longer allowed: the old copy goes too.
  if (response.type === "opaqueredirect" || [401, 403, 404].includes(response.status))
    return void (await (await caches.open(PAGES)).delete(path));
  if (!response.ok || !response.headers.get("content-type")?.includes("text/html")) return;
  const html = await response.clone().text();
  const needed = new Set([
    ...loaded.filter((url) => typeof url === "string" && url.startsWith(`${self.location.origin}/_next/static/`)),
    ...[...html.matchAll(/\/_next\/static\/[\w./~%()[\]@-]+\.(?:js|css|woff2)/g)].map(([file]) => new URL(file, self.location.origin).href),
  ]);
  const files = await caches.open(FILES);
  // All files first, the page last: a kept page always has what it needs.
  await Promise.all(
    [...needed].map(async (url) => {
      if (await files.match(url)) return;
      const file = await fetch(url);
      if (!file.ok) throw new Error(`Could not keep ${url}`);
      await files.put(url, file);
    }),
  );
  await (await caches.open(PAGES)).put(path, response);

  const lists = await caches.open(LISTS);
  await lists.put(path, Response.json([...needed]));
  const used = new Set();
  for (const key of await lists.keys()) for (const url of await (await lists.match(key)).json()) used.add(url);
  for (const key of await files.keys()) if (!used.has(key.url)) await files.delete(key);
}

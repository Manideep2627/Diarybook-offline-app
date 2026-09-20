// DairyBook offline app-shell service worker.
//
// Scope of responsibility (do not blur these lines): this file makes the
// STATIC APPLICATION ITSELF available with no network — the HTML shell,
// JS, CSS, icons. It has nothing to do with business data. Customers,
// bills, payments, etc. live in IndexedDB (src/lib/offline/db.ts) and are
// synced by src/lib/offline/sync-engine.ts. This worker never touches
// IndexedDB, localStorage, or any Supabase request — see the same-origin
// check below.
//
// Precache strategy: Vite fingerprints JS/CSS with a content hash per
// deploy, so this file can't know their names in advance by itself.
// scripts/generate-sw-manifest.mjs runs as part of `npm run build` and
// writes /sw-precache-manifest.json listing literally every file that
// exists in the production output. On install, this worker fetches that
// manifest and precaches everything in it — so ONE successful online load
// of the app is enough to make the COMPLETE application (every route,
// every chunk Vite happened to split the build into) available offline,
// with no dependency on which pages a user happened to click through
// first. If that manifest can't be fetched (e.g. `vite preview` without
// running the full build chain), this falls back to precaching just the
// small set of stable-named shell files, and any hashed asset not covered
// by that gets cached the first time it's actually requested instead.
const VERSION = "v3";
const SHELL_CACHE = `dairybook-shell-${VERSION}`;
const STATIC_CACHE = `dairybook-static-${VERSION}`;
const CURRENT_CACHES = new Set([SHELL_CACHE, STATIC_CACHE]);

// Used only if /sw-precache-manifest.json can't be fetched at install time.
const FALLBACK_SHELL_URLS = ["/", "/index.html", "/manifest.webmanifest", "/favicon.ico", "/icon-192.png", "/icon-512.png"];

async function precacheAll(urls, cacheName) {
  const cache = await caches.open(cacheName);
  await Promise.all(
    urls.map((url) =>
      cache.add(url).catch((err) => {
        // Don't let one missing/renamed file block the rest of the shell
        // from being cached.
        console.warn(`[sw] could not precache ${url}`, err);
      }),
    ),
  );
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    fetch("/sw-precache-manifest.json")
      .then((res) => {
        if (!res.ok) throw new Error(`manifest fetch failed: ${res.status}`);
        return res.json();
      })
      .then((urls) => {
        if (!Array.isArray(urls) || urls.length === 0) throw new Error("manifest was empty");
        return precacheAll(urls, SHELL_CACHE);
      })
      .catch((err) => {
        console.warn("[sw] falling back to hardcoded shell list — precache manifest unavailable", err);
        return precacheAll(FALLBACK_SHELL_URLS, SHELL_CACHE);
      }),
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) =>
        Promise.all(
          names
            .filter((name) => name.startsWith("dairybook-") && !CURRENT_CACHES.has(name))
            .map((name) => caches.delete(name)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

// Tries each cache lookup in order, actually waiting for each result
// instead of using `promiseA || promiseB` (a Promise object is always
// truthy, so that pattern would always resolve to the first promise
// regardless of whether it found anything — never truly falling through).
async function matchFirst(keys) {
  for (const key of keys) {
    const match = await caches.match(key);
    if (match) return match;
  }
  return undefined;
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  // Anything not same-origin — Supabase's API/realtime, any CDN — is left
  // completely untouched. This is the hard guarantee that this worker can
  // never cache (or interfere with) Supabase data, auth, or mutations,
  // independent of the destination-based checks below.
  if (url.origin !== self.location.origin) return;

  // Client-side routed pages (/, /dashboard, /customers, /billing, ...):
  // try the network first so a logged-in, online user always gets the
  // latest shell; fall back to the cached shell when offline so TanStack
  // Router can still mount and render the requested route from local data.
  // This also covers the exact case of opening the browser and typing the
  // URL while ALREADY offline — that request is itself a "navigate" mode
  // request, intercepted by this same handler before it ever reaches the
  // network, so it never has the chance to show the browser's own offline
  // error page.
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then((res) => {
          if (res.ok) {
            const clone = res.clone();
            caches.open(SHELL_CACHE).then((c) => c.put("/index.html", clone));
          }
          return res;
        })
        .catch(() => matchFirst(["/index.html", "/", request.url])),
    );
    return;
  }

  // Hashed Vite assets (JS/CSS/fonts/images) not already covered by the
  // install-time precache — cache-first, populated the first time each one
  // is actually fetched as a fallback safety net. request.destination is
  // empty for plain fetch()/XHR calls (exactly what supabase-js makes), so
  // this branch never touches API traffic even for same-origin calls.
  if (request.destination) {
    event.respondWith(
      caches.match(request).then((cached) => {
        if (cached) return cached;
        return fetch(request).then((res) => {
          if (res.ok) {
            const clone = res.clone();
            caches.open(STATIC_CACHE).then((c) => c.put(request, clone));
          }
          return res;
        });
      }),
    );
    return;
  }
});

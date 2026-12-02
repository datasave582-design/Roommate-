// service-worker.js — caches the static app shell only. All data goes through
// Firestore's own offline-capable SDK (see firebase-config.js); this worker never
// touches Firestore/Auth/Functions traffic, so a write only ever reports success
// once Firebase has actually confirmed it.
//
// Strategy: NETWORK-FIRST for our own files (so a new deploy shows up immediately,
// the old cache-first version kept serving stale JS), falling back to the cache
// when offline. Bump CACHE_NAME only if you want to drop old cached files.
const CACHE_NAME = "vikka-studies-shell-v22";
// PDF tools library (pinned version, never changes) — cached so Student Tools PDF works offline after the first load.
const PDF_LIB = "https://cdn.jsdelivr.net/npm/pdf-lib@1.17.1/dist/pdf-lib.min.js";
// Relative paths resolve against this file's location, so this works at a domain
// root and under a sub-path (GitHub Project Pages).
const SHELL_FILES = [
  "index.html",
  "tools/index.html",
  "tools/tools.js",
  "css/style.css",
  "css/study.css",
  "js/firebase-config.js",
  "js/auth.js",
  "js/common.js",
  "js/room-data.js",
  "js/mode.js",
  "js/offers.js",
  "js/property-data.js",
  "js/ads.js",
  "js/ad-orders.js",
  "js/affairs.js",
  "js/points.js",
  "js/chat-data.js",
  "js/badwords.js",
  "js/support.js",
  "js/cable.js",
  "js/refer.js",
  "js/device.js",
  "chat/index.html",
  "chat/chat.js",
  "landlord/dashboard.html",
  "landlord/dashboard.js",
  "vikka/index.html",
  "vikka/team.js",
  "vikka/daily-affairs.html",
  "js/study.js",
  "js/study-ai.js",
  "js/study-docs.js",
  "admin/dashboard.html",
  "admin/dashboard.js",
  "roommate/dashboard.html",
  "roommate/dashboard.js",
  "js/branding.js",
  "manifest.json",
  "icon-192.png",
  "icon-512.png",
  "icon-maskable-512.png"
];

self.addEventListener("install", (event) => {
  // One missing file must not break the whole install, so add them individually.
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => Promise.all(SHELL_FILES.concat([PDF_LIB]).map((f) => cache.add(f).catch(() => {}))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  if (req.url === PDF_LIB) {
    // cache-first: the URL is version-pinned, so its content never changes
    event.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((res) => {
      if (res && (res.ok || res.type === "opaque")) { const copy = res.clone(); caches.open(CACHE_NAME).then((c) => c.put(req, copy)).catch(() => {}); }
      return res;
    })));
    return;
  }
  const url = new URL(req.url);
  // Only handle our own origin. Firebase SDK files (gstatic), Firestore/Auth (googleapis),
  // Cloud Functions and fonts all go straight to the network.
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((c) => c.put(req, copy)).catch(() => {});
        }
        return res;
      })
      .catch(() =>
        caches.match(req).then((hit) => hit || (req.mode === "navigate" ? caches.match("index.html") : Response.error()))
      )
  );
});

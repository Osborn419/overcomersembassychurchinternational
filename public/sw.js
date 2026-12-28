/* Overcomers Embassy — service worker.
   Strategy: network-first for HTML, stale-while-revalidate for static assets,
   offline fallback page. Never caches authenticated API responses. */

// Drop old cached public pages that could contain member rankings or notices.
const VERSION = "oeci-v5";
const STATIC_CACHE = `${VERSION}-static`;
const PAGE_CACHE = `${VERSION}-pages`;
const OFFLINE_URL = "/offline";

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(STATIC_CACHE).then((cache) =>
      cache.addAll([
          OFFLINE_URL,
          "/manifest.webmanifest",
          "/icons/logo-mark.svg",
          "/brand/oeci-symbol.svg",
          "/icons/icon-192.png",
        ]),
    ),
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((key) => !key.startsWith(VERSION)).map((key) => caches.delete(key))),
      )
      .then(() => self.clients.claim()),
  );
});

/* Any path that can contain personal or administrative data. These are never
   written to a cache: a cached page would remain readable after sign-out and on
   a shared device. Keep this list in step with PRIVATE_PREFIXES in middleware. */
const PRIVATE_PREFIXES = [
  "/admin",
  "/portal",
  "/account",
  "/login",
  "/register",
  "/offline",
];

function isPrivate(url) {
  return PRIVATE_PREFIXES.some(
    (prefix) => url.pathname === prefix || url.pathname.startsWith(`${prefix}/`),
  );
}

function isCacheable(request) {
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return false;
  if (request.method !== "GET") return false;
  if (url.pathname.startsWith("/api/")) return false;
  if (isPrivate(url)) return false;
  return true;
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (!isCacheable(request)) return;

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then((response) => {
          const cacheControl = response.headers.get("cache-control") ?? "";
          const isPrivateResponse =
            isPrivate(new URL(request.url)) ||
            /no-store|private/i.test(cacheControl) ||
            response.headers.get("x-robots-tag")?.includes("noindex");
          if (response.ok && !isPrivateResponse) {
            const copy = response.clone();
            caches.open(PAGE_CACHE).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(async () => {
          const cached = await caches.match(request);
          return cached || caches.match(OFFLINE_URL);
        }),
    );
    return;
  }

  if (["style", "script", "font", "image"].includes(request.destination)) {
    event.respondWith(
      caches.match(request).then((cached) => {
        const network = fetch(request)
          .then((response) => {
            const copy = response.clone();
            caches.open(STATIC_CACHE).then((cache) => cache.put(request, copy));
            return response;
          })
          .catch(() => cached);
        return cached || network;
      }),
    );
  }
});

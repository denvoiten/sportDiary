"use strict";

const scope = self.registration.scope;
const cachePrefix = `dnevnik-trenirovok:${scope}:`;
const cacheName = `${cachePrefix}v2`;
const index = new URL("index.html", scope).href;
const assets = [
  "index.html",
  "style.css",
  "app.js",
  "manifest.json",
  "icon-192.png",
  "icon-512.png",
].map(path => new URL(path, scope).href);

self.addEventListener("install", event => {
  event.waitUntil(caches.open(cacheName).then(cache => {
    return cache.addAll(assets.map(url => new Request(url, { cache: "reload" })));
  }));
});

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    const obsolete = keys.filter(key => key.startsWith(cachePrefix) && key !== cacheName);
    await Promise.all(obsolete.map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", event => {
  if (event.request.method !== "GET") return;
  const url = new URL(event.request.url);
  url.search = "";
  const asset = event.request.mode === "navigate" && url.href === scope ? index : url.href;
  if (!assets.includes(asset)) return;
  event.respondWith(caches.open(cacheName).then(async cache => {
    const cached = await cache.match(asset);
    return cached ?? fetch(event.request);
  }));
});

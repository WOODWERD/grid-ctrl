// Copyright (C) 2026 WOODWERD LLC. SPDX-License-Identifier: AGPL-3.0-only
//
// Works offline: the network comes first, and the saved copy is the fallback.
// Calls to api.github.com never pass through here.

const PREFIX = 'grid-ctrl-';
const CACHE = `${PREFIX}x0.0.10`; // the version, also in the page footers and CHANGELOG.md
const FILES = [
  './',
  'index.html',
  'guide.html',
  'tokens.css',
  'styles.css',
  'chrome.js',
  'app.js',
  'bambu.js',
  'core.js',
  'dom.js',
  'github.js',
  'library.js',
  'notes.js',
  'printers.js',
  'records.js',
  'save-file.js',
  'solid.js',
  'store.js',
  'svg.js',
  'view.js',
  'zip.js',
  'bambu-settings.json',
  'printers/x1e.json',
  'printers/p1s.json',
  'printers/p1p.json',
  'printers/p2s.json',
  'printers/p3c.json',
  'printers/x2d.json',
  'printers/a1.json',
  'printers/a1mini.json',
  'printers/a2l.json',
  'printers/h2s.json',
  'printers/h2d.json',
  'printers/h2dpro.json',
  'printers/h2c.json',
  'printers/h3c.json',
  'practice.json',
  'manifest.webmanifest',
  'favicon.svg',
  'vendor/manifold.js',
  'vendor/manifold.wasm',
  'vendor/three.module.js',
  'vendor/three.core.js',
  'vendor/OrbitControls.js',
  'fonts/Inter-Regular.woff2',
  'fonts/Inter-Medium.woff2',
  'fonts/Inter-SemiBold.woff2',
  'fonts/Inter-Bold.woff2',
  'fonts/jetbrains-mono-latin-400-normal.woff2',
  'fonts/jetbrains-mono-latin-500-normal.woff2',
];

async function saveFiles() {
  const cache = await caches.open(CACHE);
  await cache.addAll(FILES);
  await self.skipWaiting();
}

/** Other tools share this address, so only this one's old copies are removed. */
async function removeOldCopies() {
  const names = await caches.keys();
  const old = names.filter((name) => name.startsWith(PREFIX) && name !== CACHE);
  await Promise.all(old.map((name) => caches.delete(name)));
  await self.clients.claim();
}

async function networkFirst(event) {
  const { request } = event;
  try {
    const response = await fetch(request);
    if (response.ok && !new URL(request.url).search) {
      const copy = response.clone();
      event.waitUntil(caches.open(CACHE).then((cache) => cache.put(request, copy)));
    }
    return response;
  } catch {
    return (await caches.match(request, { ignoreSearch: true })) || Response.error();
  }
}

self.addEventListener('install', (event) => event.waitUntil(saveFiles()));
self.addEventListener('activate', (event) => event.waitUntil(removeOldCopies()));
self.addEventListener('fetch', (event) => {
  const isOwnPage = new URL(event.request.url).origin === location.origin;
  if (event.request.method === 'GET' && isOwnPage) event.respondWith(networkFirst(event));
});

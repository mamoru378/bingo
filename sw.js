/* 必要なファイルをすべて端末に保存し、ネットなしで動かす。
   ファイルを直したときは VERSION の数字を増やすこと。 */
'use strict';
var PREFIX = 'bingo-lottery-';
var VERSION = '1';
var CACHE = PREFIX + VERSION;
var FILES = ['./', 'index.html', 'style.css', 'logic.js', 'app.js', 'manifest.json',
  'icon-180.png', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png'];

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) {
    return c.addAll(FILES.map(function (f) { return new Request(f, { cache: 'reload' }); }));
  }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k.indexOf(PREFIX) === 0 && k !== CACHE; })
      .map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

self.addEventListener('fetch', function (e) {
  var r = e.request;
  if (r.method !== 'GET' || new URL(r.url).origin !== location.origin) return;
  e.respondWith(caches.open(CACHE).then(function (c) {
    return c.match(r.mode === 'navigate' ? 'index.html' : r, { ignoreSearch: true });
  }).then(function (hit) { return hit || fetch(r); }));
});

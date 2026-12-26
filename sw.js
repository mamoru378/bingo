/* 必要なファイルをすべて端末に保存し、ネットなしで動かす。
   ファイルを直したときは、ここと app.js の VERSION の数字を両方増やすこと。 */
'use strict';
var PREFIX = 'bingo-lottery-';
var VERSION = '2';
var CACHE = PREFIX + VERSION;
var FILES = ['./', 'index.html', 'style.css', 'logic.js', 'app.js', 'manifest.json',
  'icon-180.png', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png'];

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) {
    return c.addAll(FILES.map(function (f) { return new Request(f, { cache: 'reload' }); }));
  }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener('activate', function (e) {
  var old = [];
  e.waitUntil(caches.keys().then(function (keys) {
    old = keys.filter(function (k) { return k.indexOf(PREFIX) === 0 && k !== CACHE; });
    return Promise.all(old.map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }).then(function () {
    // 旧版から更新したときは、開いている画面も新しい版に切り替える(記録は保存済みなので続きから始まる)。
    // 読み込みはこの処理の完了後に始まるため、ここで終わりを待ってはいけない。
    if (old.length) self.clients.matchAll({ type: 'window' }).then(function (list) {
      list.forEach(function (c) { c.navigate(c.url).catch(function () {}); });
    });
  }));
});

self.addEventListener('fetch', function (e) {
  var r = e.request;
  if (r.method !== 'GET' || new URL(r.url).origin !== location.origin) return;
  e.respondWith(caches.open(CACHE).then(function (c) {
    return c.match(r.mode === 'navigate' ? 'index.html' : r, { ignoreSearch: true });
  }).then(function (hit) { return hit || fetch(r); }));
});

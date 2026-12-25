/* SEMRO Studio Service Worker — 离线壳缓存；API 一律走网络，不缓存任何检测内容 */
const CACHE = 'semro-shell-v2.0.0';
const SHELL = [
  '/', '/app', '/static/css/app.css', '/static/css/mobile.css',
  '/static/js/app.js', '/static/js/app-mobile.js',
  '/static/assets/emblem.png', '/static/icons/icon-192.png', '/static/icons/icon-512.png'
];

self.addEventListener('install', function (event) {
  event.waitUntil(caches.open(CACHE).then(function (cache) { return cache.addAll(SHELL); }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener('activate', function (event) {
  event.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

self.addEventListener('fetch', function (event) {
  var req = event.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  // API、OpenAPI、导出：永远走网络，失败直接返回错误（不缓存任何审核内容）
  if (url.pathname.indexOf('/api/') === 0) return;
  // 页面导航：网络优先，断网回退缓存壳
  if (req.mode === 'navigate') {
    event.respondWith(fetch(req).then(function (res) {
      var copy = res.clone(); caches.open(CACHE).then(function (c) { c.put(req, copy); });
      return res;
    }).catch(function () {
      return caches.match(req).then(function (hit) { return hit || caches.match('/app') || caches.match('/'); });
    }));
    return;
  }
  // 静态资源：缓存优先
  event.respondWith(caches.match(req).then(function (hit) {
    if (hit) return hit;
    return fetch(req).then(function (res) {
      if (res && res.ok) { var copy = res.clone(); caches.open(CACHE).then(function (c) { c.put(req, copy); }); }
      return res;
    });
  }));
});
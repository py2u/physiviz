/*
 * Physiviz Service Worker —— 课堂断网保险
 * ---------------------------------------------------------------------------
 * 为什么需要它：站点部署在 GitHub Pages，而校园网访问境外站点时常出现
 * 慢、丢包或短时不可达。老师上课时输入网址却打不开，是最不能接受的失败。
 * 这个 SW 在首次成功访问后把整站资源缓存到本地，之后即使完全断网也能打开。
 *
 * 更新方式：改动站点内容后，务必把下面的 CACHE_VERSION 加一，
 * 否则教室机器会一直用旧缓存。
 */

const CACHE_VERSION = 'physiviz-v1';

// 需要预缓存的站内资源。Three.js 已在 vendor 内本地化，因此断网也能渲染三维课程。
const PRECACHE_URLS = [
  './',
  './index.html',
  './vendor/three.min.js',
  './favicon.svg',
  './manifest.webmanifest',
  './og-cover.svg',
  './404.html',
  './icon-192.png',
  './icon-512.png',
  './icon-maskable-512.png'
];

// 导航请求的网络等待上限：超过就先用缓存打开，避免教室网络卡住时干等。
const NETWORK_TIMEOUT = 4000;

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_VERSION)
      // 逐个缓存：单个资源失败（例如 404）不影响整体安装。
      .then(cache => Promise.all(
        PRECACHE_URLS.map(url => cache.add(url).catch(() => null))
      ))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(
        keys.filter(key => key !== CACHE_VERSION).map(key => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

// 优先回缓存；找不到再退回首页，保证导航请求永远有内容可显示。
function respondFromCache(request) {
  return caches.match(request).then(hit => hit || caches.match('./index.html'));
}

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  // 只接管同源请求；CDN 兜底等跨域请求交给浏览器原生处理。
  if (url.origin !== self.location.origin) return;

  // 导航请求：网络优先（保证能拿到更新），超时或失败则立刻回退缓存。
  if (request.mode === 'navigate') {
    event.respondWith(new Promise(resolve => {
      let settled = false;
      const finish = response => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(response);
      };
      const timer = setTimeout(() => {
        respondFromCache(request).then(finish);
      }, NETWORK_TIMEOUT);

      fetch(request)
        .then(response => {
          if (response && response.ok) {
            const copy = response.clone();
            caches.open(CACHE_VERSION).then(cache => cache.put(request, copy)).catch(() => null);
          }
          finish(response);
        })
        .catch(() => {
          respondFromCache(request).then(finish);
        });
    }));
    return;
  }

  // 静态资源：缓存优先，同时后台静默更新，下次访问即为新版本。
  event.respondWith(
    caches.match(request).then(hit => {
      const network = fetch(request)
        .then(response => {
          if (response && response.ok) {
            const copy = response.clone();
            caches.open(CACHE_VERSION).then(cache => cache.put(request, copy)).catch(() => null);
          }
          return response;
        })
        .catch(() => hit);
      return hit || network;
    })
  );
});

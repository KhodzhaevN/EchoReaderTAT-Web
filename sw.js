// Офлайн-режим: оболочка приложения — из кэша; голос Supertonic и движок ONNX — кэшируются при первой загрузке.
const VERSION = 'er-0.2.5';
const SHELL = [
  './', './index.html', './styles.css', './manifest.webmanifest',
  './js/app.js', './js/db.js', './js/text.js', './js/parsers.js', './js/translate.js', './js/tts.js', './js/sample.js',
  './js/vendor-supertonic/helper.js',
  './vendor/jszip.min.js', './vendor/pdfjs/pdf.min.mjs', './vendor/pdfjs/pdf.worker.min.mjs',
  './icons/icon-192.png', './icons/icon-512.png', './icons/apple-touch-icon.png',
];
const HEAVY = 'er-models';   // отдельный кэш: не стирается при обновлении приложения

self.addEventListener('install', (e) => {
  // cache: 'reload' — мимо кэша браузера: иначе GitHub Pages (кэш 10 мин) может подсунуть старые файлы
  e.waitUntil(caches.open(VERSION)
    .then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== VERSION && k !== HEAVY) await caches.delete(k);
    await self.clients.claim();
  })());
});

// Модель Supertonic приложение сохраняет само (по частям, прямо на диск) — здесь её не трогаем,
// иначе копия на 100+ МБ на время записи висит в памяти и iOS закрывает страницу.
function isHeavy(url) {
  return url.hostname === 'cdn.jsdelivr.net' && url.pathname.includes('onnxruntime-web');
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (isHeavy(url)) {
    e.respondWith((async () => {
      const cache = await caches.open(HEAVY);
      const hit = await cache.match(req.url);
      if (hit) return hit;
      const res = await fetch(req);
      if (res.ok) cache.put(req.url, res.clone()).catch(() => {});
      return res;
    })());
    return;
  }
  if (url.origin !== self.location.origin) return;   // переводчики и словарь — всегда из сети
  if (url.pathname.includes('/models/')) {
    // голос Supertonic: файлы скачивает и кладёт в кэш само приложение; здесь только отдаём их из кэша
    // (поток с диска, без копии в памяти страницы). Ничего не дописываем в кэш — иначе лишняя копия.
    e.respondWith(caches.open(HEAVY).then((c) => c.match(req.url)).then((hit) => hit || fetch(req)));
    return;
  }
  e.respondWith((async () => {
    const cache = await caches.open(VERSION);
    const hit = await cache.match(req, { ignoreSearch: true });
    // свежая версия с сервера (с проверкой, а не из кэша браузера); у запроса страницы параметры менять нельзя
    const net = fetch(req.mode === 'navigate' ? req.url : req, { cache: 'no-cache' }).then((res) => {
      if (res.ok && res.type === 'basic') cache.put(req, res.clone()).catch(() => {});
      return res;
    }).catch(() => null);
    if (hit) { e.waitUntil(net); return hit; }       // быстро из кэша, обновление — в фоне
    const res = await net;
    return res || (req.mode === 'navigate' ? cache.match('./index.html') : Response.error());
  })());
});

// Офлайн-режим и изоляция страницы.
// • Оболочка приложения — из кэша, обновление в фоне.
// • Голос Supertonic (models/) приложение кладёт в кэш само; здесь только отдаём его с диска.
// • Движок onnxruntime (vendor/ort/, ~29 МБ) кэшируется при первой загрузке в отдельный кэш.
// • Ко всем ответам сайта добавляются заголовки COOP/COEP: без них браузер не даёт движку
//   работать в несколько потоков (SharedArrayBuffer), а GitHub Pages свои заголовки ставить не умеет.
const VERSION = 'er-0.3.1';
// На iPhone изоляцию не включаем: в 4 потока синтез шёл медленнее (6.6 с против 2.5 с) и страница падала.
const IOS = /iPhone|iPad|iPod/.test(self.navigator.userAgent) || (/Macintosh/.test(self.navigator.userAgent) && self.navigator.maxTouchPoints > 1);
const SHELL = [
  './', './index.html', './styles.css', './manifest.webmanifest',
  './js/app.js', './js/db.js', './js/text.js', './js/parsers.js', './js/translate.js', './js/tts.js', './js/sample.js',
  './js/vendor-supertonic/helper.js',
  './vendor/jszip.min.js', './vendor/pdfjs/pdf.min.mjs', './vendor/pdfjs/pdf.worker.min.mjs',
  './icons/icon-192.png', './icons/icon-512.png', './icons/apple-touch-icon.png',
];
const HEAVY = 'er-models';   // голос Supertonic: не стирается при обновлении приложения
const ENGINE = 'er-engine';  // onnxruntime: тоже живёт между версиями приложения

self.addEventListener('install', (e) => {
  // cache: 'reload' — мимо кэша браузера: иначе GitHub Pages (кэш 10 мин) может подсунуть старые файлы
  e.waitUntil(caches.open(VERSION)
    .then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== VERSION && k !== HEAVY && k !== ENGINE) await caches.delete(k);
    // до 0.3.0 движок брался с jsdelivr и лежал вместе с голосом — теперь он свой, старая копия (~29 МБ) не нужна
    try {
      const heavy = await caches.open(HEAVY);
      for (const r of await heavy.keys()) if (r.url.includes('cdn.jsdelivr.net')) await heavy.delete(r);
    } catch (_) { /* нет кэша — нечего чистить */ }
    await self.clients.claim();
  })());
});

/** Ответ с заголовками изоляции (сам кэш не меняем — заголовки добавляются при выдаче). */
function isolate(res) {
  if (IOS || !res || res.type === 'opaque' || res.type === 'opaqueredirect' || res.status === 0) return res;
  const h = new Headers(res.headers);
  h.set('Cross-Origin-Opener-Policy', 'same-origin');
  h.set('Cross-Origin-Embedder-Policy', 'require-corp');
  h.set('Cross-Origin-Resource-Policy', 'same-origin');
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers: h });
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;   // переводчики и словарь — всегда из сети (CORS)

  if (url.pathname.includes('/models/')) {
    // голос Supertonic: файлы скачивает и кладёт в кэш само приложение; здесь только отдаём их из кэша
    // (поток с диска, без копии в памяти страницы). Ничего не дописываем в кэш — иначе лишняя копия.
    e.respondWith(caches.open(HEAVY).then((c) => c.match(req.url)).then((hit) => hit || fetch(req)).then(isolate));
    return;
  }

  if (url.pathname.includes('/vendor/ort/')) {
    e.respondWith((async () => {
      const cache = await caches.open(ENGINE);
      const hit = await cache.match(req.url);
      if (hit) return isolate(hit);
      const res = await fetch(req.url, { cache: 'reload' });
      if (res.ok) e.waitUntil(cache.put(req.url, res.clone()).catch(() => {}));   // запись в кэш — параллельно
      return isolate(res);
    })());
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
    if (hit) { e.waitUntil(net); return isolate(hit); }       // быстро из кэша, обновление — в фоне
    const res = await net;
    return isolate(res || (req.mode === 'navigate' ? await cache.match('./index.html') : Response.error()));
  })());
});

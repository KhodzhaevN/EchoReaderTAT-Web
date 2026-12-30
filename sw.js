// Работа без интернета и изоляция страницы.
// • Файлы приложения ставятся в кэш версии целиком и отдаются только оттуда: половины старой версии с половиной новой не бывает.
// • Голос Supertonic (er-models), его движок (er-engine) и переводчик (er-mt) живут между версиями приложения.
// • К ответам сайта добавляются заголовки COOP/COEP: без них браузер не даёт движку голоса работать в несколько потоков, а GitHub Pages свои заголовки ставить не умеет.
const VERSION = 'er-0.4.0';
// На iPhone изоляцию не включаем: в 4 потока синтез шёл медленнее (6,6 с против 2,5 с), и страница падала.
const IOS = /iPhone|iPad|iPod/.test(self.navigator.userAgent) || (/Macintosh/.test(self.navigator.userAgent) && self.navigator.maxTouchPoints > 1);
const SHELL = [
  './', './index.html', './styles.css', './manifest.webmanifest',
  ...['app', 'backup', 'card', 'db', 'dict', 'lemma', 'lexicon', 'library', 'mt', 'mt-worker', 'parsers', 'phone-translator', 'phrasal', 'reader', 'reader-sheets', 'review', 'sample', 'settings', 'settings-view', 'srs', 'stats', 'sync', 'text', 'translate', 'tts', 'ui', 'vocab', 'voice'].map((n) => `./js/${n}.js`),
  './js/vendor-supertonic/helper.js',
  './vendor/jszip.min.js', './vendor/pdfjs/pdf.min.mjs', './vendor/pdfjs/pdf.worker.min.mjs',
  './icons/icon-192.png', './icons/icon-512.png', './icons/apple-touch-icon.png',
];
const DATA = ['./dict/en-ru.txt.gz', './dict/levels.txt', './dict/phrasals.tsv'];      // без словаря приложение работает, поэтому его сбой обновлению не мешает
const KEEP = ['er-models', 'er-engine', 'er-mt'];

/** Все файлы версии разом: либо в кэше целая версия, либо ничего. */
async function fill() {
  const fresh = (u) => new Request(u, { cache: 'reload' });                                   // мимо кэша браузера: GitHub Pages разрешает держать файлы 10 минут
  const c = await caches.open(VERSION);
  await Promise.all([c.addAll(SHELL.map(fresh)), ...DATA.map((u) => c.add(fresh(u)).catch(() => {}))]);
}
let filling = null;

self.addEventListener('install', (e) => { e.waitUntil(fill().then(() => self.skipWaiting())); });

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('er-') && k !== VERSION && !KEEP.includes(k)) await caches.delete(k);       // чужие кэши на том же адресе github.io не трогаем
    await self.clients.claim();
  })());
});

/** Ответ с заголовками изоляции (в кэше — без них: заголовки добавляются при выдаче). */
function isolate(res) {
  if (IOS || !res || res.type === 'opaque' || res.type === 'opaqueredirect' || res.status === 0) return res;
  const h = new Headers(res.headers);
  h.set('Cross-Origin-Opener-Policy', 'same-origin');
  h.set('Cross-Origin-Embedder-Policy', 'require-corp');
  h.set('Cross-Origin-Resource-Policy', 'same-origin');
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers: h });
}
const from = async (name, req) => (await caches.open(name)).match(req, { ignoreSearch: true });

self.addEventListener('fetch', (e) => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;        // переводчики и словарь — всегда из сети
  e.respondWith((async () => {
    // переводчик и голос кладёт в кэш само приложение, здесь их только отдаём: поток идёт с диска, без копии в памяти страницы
    if (/\/(?:models\/enru|vendor\/bergamot)\//.test(url.pathname)) return isolate((await from('er-mt', req.url)) || (await fetch(req)));
    if (url.pathname.includes('/models/')) return isolate((await from('er-models', req.url)) || (await fetch(req)));
    if (url.pathname.includes('/vendor/ort/')) {
      const hit = await from('er-engine', req.url);
      if (hit) return isolate(hit);
      const res = await fetch(req.url, { cache: 'reload' });
      if (res.ok) { const copy = res.clone(); e.waitUntil(caches.open('er-engine').then((c) => c.put(req.url, copy)).catch(() => {})); }
      return isolate(res);
    }
    const hit = (await from(VERSION, req)) || (req.mode === 'navigate' && url.pathname.endsWith('/') ? await from(VERSION, './index.html') : null);
    if (hit) return isolate(hit);
    if (url.pathname.includes('/dict/')) {                       // словарь не скачался при установке — догружаем
      const res = await fetch(req);
      if (res.ok) { const copy = res.clone(); e.waitUntil(caches.open(VERSION).then((c) => c.put(req.url, copy)).catch(() => {})); }
      return isolate(res);
    }
    // кэш версии пропал, например браузер освобождал место: собираем его заново, чтобы приложение снова открывалось без связи
    if (req.mode === 'navigate') e.waitUntil(filling ||= fill().catch(() => {}).finally(() => { filling = null; }));
    try { return isolate(await fetch(req.mode === 'navigate' ? req.url : req)); } catch (_) { return isolate(req.mode === 'navigate' ? await from(VERSION, './index.html') : null) || Response.error(); }
  })());
});

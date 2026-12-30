// Переводчик внутри телефона: модель Firefox Translations «английский → русский» (≈25 МБ, скачивается один раз).
// Работает без интернета и без ограничений. Поток с моделью живёт, пока нужен: через 40 с простоя память освобождается.
const CACHE = 'er-mt';
const at = (p) => new URL(`../${p}`, import.meta.url).href;
const FILES = {
  glue: at('vendor/bergamot/bergamot-translator-worker.js'), wasm: at('vendor/bergamot/bergamot-translator-worker.wasm'),
  model: at('models/enru/model.bin.gz'), vocab: at('models/enru/vocab.spm.gz'),
};
const FLAG = 'er.mtLoading', CRASHED = 'er.mtCrashed';
const IDLE = 40000;

// Если прошлый запуск переводчика закрыл страницу (не хватило памяти), сам он больше не включается.
if (localStorage.getItem(FLAG)) { localStorage.removeItem(FLAG); localStorage.setItem(CRASHED, '1'); }

let worker = null, starting = null, seq = 0, idle = 0;
const waiting = new Map();
let have = null;

export function supported() {
  if (typeof Worker === 'undefined' || typeof DecompressionStream === 'undefined' || typeof WebAssembly === 'undefined') return false;
  // SIMD: есть в Safari с iOS 16.4
  return WebAssembly.validate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11]));
}
export const crashed = () => localStorage.getItem(CRASHED) === '1';
export const forgive = () => localStorage.removeItem(CRASHED);

/** Скачан ли переводчик. */
export async function ready() {
  if (have !== null) return have;
  try {
    if (!supported() || !(await caches.has(CACHE))) return (have = false);
    const c = await caches.open(CACHE);
    const hits = await Promise.all(Object.values(FILES).map((u) => c.match(u)));
    return (have = hits.every(Boolean));
  } catch (_) { return (have = false); }
}
let guard = () => false;
/** Когда переводчик включать нельзя: на iPhone он не помещается в память вместе с голосом Supertonic. */
export const busyWhen = (f) => { guard = f; };
export const usable = async () => !guard() && !crashed() && (await ready());

/** Скачать модель и движок. progress(доля 0…1). */
export async function download(progress = () => {}) {
  const c = await caches.open(CACHE);
  const todo = [];
  for (const u of Object.values(FILES)) if (!(await c.match(u))) todo.push(u);
  const heads = await Promise.all(todo.map((u) => fetch(u)));
  for (const r of heads) if (!r.ok) throw new Error(`Сервер ответил ${r.status}`);
  const total = heads.reduce((n, r) => n + Number(r.headers.get('content-length') || 3e6), 0) || 1;
  let done = 0;
  await Promise.all(heads.map(async (r, i) => {
    const reader = r.body.getReader(), parts = [];
    for (;;) {
      const { done: end, value } = await reader.read();
      if (end) break;
      parts.push(value);
      done += value.length;
      progress(Math.min(0.99, done / total));
    }
    const blob = new Blob(parts);
    await c.put(todo[i], new Response(blob, { headers: { 'content-type': r.headers.get('content-type') || 'application/octet-stream', 'content-length': String(blob.size) } }));
  }));
  have = null;
  forgive();
  progress(1);
  if (!(await ready())) throw new Error('файлы не сохранились: на телефоне мало места?');
}

export async function remove() { stop(); await caches.delete(CACHE); have = false; }
export async function size() {
  try {
    let n = 0;
    const c = await caches.open(CACHE);
    for (const r of await c.keys()) n += Number((await c.match(r))?.headers.get('content-length') || 0);
    return n;
  } catch (_) { return 0; }
}

function call(cmd, args) {
  return new Promise((resolve, reject) => {
    const id = ++seq;
    waiting.set(id, { resolve, reject });
    worker.postMessage({ id, cmd, args });
  });
}

function start() {
  if (starting) return starting;
  localStorage.setItem(FLAG, String(Date.now()));
  worker = new Worker(at('js/mt-worker.js'));
  worker.onmessage = ({ data }) => { const w = waiting.get(data.id); waiting.delete(data.id); if (w) data.error ? w.reject(new Error(data.error)) : w.resolve(data.result); };
  worker.onerror = (e) => { const err = new Error(e.message || 'переводчик не запустился'); for (const w of waiting.values()) w.reject(err); waiting.clear(); stop(); };
  starting = call('load', { cache: CACHE, files: FILES }).then(() => call('translate', { texts: ['Hello.'] })).then(() => { localStorage.removeItem(FLAG); }, (e) => { localStorage.removeItem(FLAG); stop(); throw e; });
  return starting;
}
export function stop() {
  clearTimeout(idle);
  worker?.terminate();
  worker = null; starting = null;
  for (const w of waiting.values()) w.reject(new Error('остановлен'));
  waiting.clear();
}

/** Перевести фразы. Возвращает массив той же длины. */
export async function translate(texts, html = false) {
  if (!(await usable())) throw new Error('переводчик не скачан');
  await start();
  clearTimeout(idle);
  try {
    const out = [];
    for (let i = 0; i < texts.length; i += 6) out.push(...(await call('translate', { texts: texts.slice(i, i + 6), html })));   // понемногу: меньше памяти
    return out;
  } finally {
    clearTimeout(idle);
    idle = setTimeout(stop, IDLE);
  }
}

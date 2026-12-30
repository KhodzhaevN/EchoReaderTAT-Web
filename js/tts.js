// Озвучка: голоса телефона (speechSynthesis), Supertonic в браузере (onnxruntime-web) и готовая запись книги.
// Первые два говорят по одной фразе, запись играет подряд, а фразы узнаёт по времени.

// ---------- голоса телефона ----------
export class SystemVoice {
  constructor() {
    this.name = 'system';
    this.voiceURI = '';
    this.rate = 1;
    this._cancel = null;
  }

  static available() { return 'speechSynthesis' in window; }

  /** Английские голоса. Скачанные «улучшенные» голоса и Siri iPhone веб-страницам не показывает (WebKit 290497). */
  static async voices() {
    if (!SystemVoice.available()) return [];
    let list = speechSynthesis.getVoices();
    if (!list.length) {
      await new Promise((r) => {
        speechSynthesis.addEventListener?.('voiceschanged', r, { once: true });
        setTimeout(r, 1500);
      });
      list = speechSynthesis.getVoices();
    }
    const joke = /^(?:albert|bad news|bahh|bells|boing|bubbles|cellos|good news|jester|organ|superstar|trinoids|whisper|wobble|zarvox|fred|junior|kathy|ralph|eddy|flo|grandma|grandpa|reed|rocko|sandy|shelley)\b/i;   // шуточные и старые роботизированные
    const score = (v) => (/premium|enhanced|siri|neural|natural|улучш/i.test(v.name) ? 0 : joke.test(v.name) ? 4 : 1) + (/en[-_]US/i.test(v.lang) ? 0 : 0.5);
    return list.filter((v) => /^en([-_]|$)/i.test(v.lang)).sort((a, b) => score(a) - score(b) || a.name.localeCompare(b.name));
  }

  async prepare() { /* ничего не нужно */ }

  speak(text) {
    if (!SystemVoice.available()) return Promise.reject(new Error('в этом браузере нет голосов — включите Supertonic в настройках'));
    return new Promise((resolve, reject) => {
      const u = new SpeechSynthesisUtterance(text);
      u.lang = 'en-US';
      const v = speechSynthesis.getVoices().find((x) => x.voiceURI === this.voiceURI);
      if (v) { u.voice = v; u.lang = v.lang; }
      u.rate = Math.max(0.5, Math.min(2, this.rate));
      let settled = false, timer = 0;
      const finish = (fn) => (arg) => { if (!settled) { settled = true; clearTimeout(timer); this._cancel = null; fn(arg); } };
      const done = finish(resolve), fail = finish(reject);
      // iOS изредка «теряет» фразу и не присылает конец: ждём с запасом и идём дальше
      timer = setTimeout(done, 6000 + (text.length * 160) / u.rate);
      u.onend = done;
      u.onerror = (e) => (e.error === 'interrupted' || e.error === 'canceled' ? done() : fail(new Error(e.error === 'not-allowed' ? 'телефон не дал начать чтение — нажмите ▶ ещё раз' : e.error || 'голос не ответил')));
      this._cancel = done;
      this._u = u;                                   // Safari останавливает речь, если на фразу никто не ссылается
      speechSynthesis.cancel();
      speechSynthesis.speak(u);
      if (speechSynthesis.paused) speechSynthesis.resume();
    });
  }

  stop() {
    if (this._cancel) this._cancel();
    if (SystemVoice.available()) speechSynthesis.cancel();
  }

  prefetch() { /* синтез мгновенный */ }
  want() { /* не нужно */ }
}

// ---------- готовая запись ----------
/** Звук книги (EPUB Media Overlays). Файл играет целиком, без остановок между фразами, поэтому чтение не прерывается, когда экран погас. */
export class BookVoice {
  /** clips — [{ p, s, f: номер файла, a: начало, b: конец }] по порядку; file(n) → Promise<Blob>. */
  constructor(clips, file) {
    this.name = 'book';
    this.clips = clips;
    this.file = file;
    this.at = new Map(clips.map((c, i) => [`${c.p}.${c.s}`, i]));
    this.el = new Audio();
    this.el.preload = 'auto';
    this.el.setAttribute('playsinline', '');
    this.el.preservesPitch = this.el.webkitPreservesPitch = true;
    this.rate = 1;
    this.mode = 'flow';
    this.i = 0;
    this.loaded = -1;
    this.stale = true;                                           // источник назначить заново перед следующим запуском, см. _start
    this.urls = new Map();
    this.timer = 0;
    this.watch = 0;
    this.gen = 0;
    this.on = {};
  }

  /** Номер записи для фразы; если у неё звука нет (подзаголовок, картинка) — следующая со звуком. */
  indexOf(p, s) {
    const i = this.at.get(`${p}.${s}`);
    if (i !== undefined) return i;
    const j = this.clips.findIndex((c) => c.p > p || (c.p === p && c.s >= s));
    return j < 0 ? this.clips.length - 1 : j;
  }

  async url(n) {
    if (!this.urls.has(n)) {
      const blob = await this.file(n);
      if (!blob) throw new Error('звук этой главы не найден');
      this.urls.set(n, URL.createObjectURL(blob));
      for (const [k, u] of this.urls) if (this.urls.size > 3 && k !== n && k !== this.loaded) { URL.revokeObjectURL(u); this.urls.delete(k); }
    }
    return this.urls.get(n);
  }

  /** Подготовить файл заранее: тогда ▶ запускает звук сразу, в самом нажатии (этого требует iPhone). */
  async load(p, s) {
    const c = this.clips[this.indexOf(p, s)];
    if (this.loaded === c.f) return;
    const u = await this.url(c.f);
    if (this.loaded !== c.f) { this.loaded = c.f; this.el.src = u; }
  }

  async play(p, s, on) {
    const gen = ++this.gen;
    this.on = on;
    this.i = this.indexOf(p, s);
    await this._start(gen);
  }

  /** Перейти к другой фразе, не останавливая звук: при погашенном экране iPhone может не дать включить его снова. */
  jump(p, s) {
    const gen = this.gen, i = this.indexOf(p, s), c = this.clips[i];
    this.i = i;
    if (this.loaded !== c.f || this.el.paused || this.el.readyState < 1) { this._start(gen).catch((e) => { if (gen === this.gen) this.on.error?.(e); }); return; }
    clearTimeout(this.timer);
    this.echoed = -1;
    this.el.currentTime = c.a;
    this.on.phrase?.(c.p, c.s);
    if (gen === this.gen) this._tick(gen);
  }

  async _start(gen, again = false) {
    const c = this.clips[this.i], el = this.el;
    clearTimeout(this.timer);
    this._guard(gen, again);
    if (this.loaded !== c.f) await this.load(c.p, c.s);
    if (gen !== this.gen) return;
    // iOS 26: после возврата в приложение с экрана «Домой» звук «играет» молча, если источник назначен заранее (WebKit 295518).
    // Назначаем его в самом нажатии ▶. При погашенном экране не трогаем: там новый источник не начнётся (WebKit 261858).
    if (this.stale && document.visibilityState === 'visible') { el.src = this.urls.get(c.f); this.stale = false; }
    el.onended = () => { if (gen === this.gen) this._next(gen, true); };
    el.onerror = () => { if (gen === this.gen) this.on.error?.(new Error('не удалось воспроизвести запись')); };
    el.playbackRate = el.defaultPlaybackRate = this.rate;
    el.onpause = () => setTimeout(() => { if (gen === this.gen && el.paused && !el.ended && !this.holding) this.on.paused?.(); }, 300);
    this.holding = false;
    this.echoed = -1;
    const seek = () => { if (Math.abs(el.currentTime - c.a) > 0.05) el.currentTime = c.a; };
    if (el.readyState >= 1) seek();
    else {                                                       // длина ещё не известна: до перехода к фразе звук молчит
      el.muted = c.a > 0.5;
      const loud = () => { el.muted = false; };
      el.addEventListener('loadedmetadata', () => { if (gen === this.gen) seek(); if (Math.abs(el.currentTime - c.a) < 0.06) loud(); else { el.addEventListener('seeked', loud, { once: true }); setTimeout(loud, 1500); } }, { once: true });
    }
    this.on.phrase?.(c.p, c.s);
    if (gen !== this.gen) return;                                // на этой фразе сработал таймер сна
    try { await el.play(); } catch (e) {
      if (gen !== this.gen || e.name === 'AbortError') return;
      throw new Error(e.name === 'NotAllowedError' ? 'телефон не дал включить звук — нажмите ▶ ещё раз' : e.message);
    }
    if (gen === this.gen) this._tick(gen);
  }

  /** Звук включён, а время стоит уже четыре секунды: назначаем источник заново; не помогло — сообщаем об ошибке. */
  _guard(gen, again) {
    clearInterval(this.watch);
    let last = -1, same = 0;
    this.watch = setInterval(() => {
      const t = this.el.currentTime;
      same = t === last && !this.holding ? same + 1 : 0;
      last = t;
      if (same < 4) return;
      clearInterval(this.watch);
      if (again) { this.on.error?.(new Error('звук не пошёл')); return; }
      this.stale = true;
      this._start(gen, true).catch((e) => { if (gen === this.gen) this.on.error?.(e); });
    }, 1000);
  }

  _tick(gen) {
    if (gen !== this.gen) return;
    const el = this.el, t = el.currentTime, c = this.clips[this.i], n = this.clips[this.i + 1];
    const end = n && n.f === c.f ? Math.min(c.b + 0.12, n.a) : c.b + 0.12;
    if (!el.paused && t >= c.a - 0.3) {
      if (this.mode === 'flow') {
        let i = this.i;
        while (this.clips[i + 1]?.f === c.f && this.clips[i + 1].a <= t + 0.03) i += 1;
        if (i !== this.i) { this.i = i; const x = this.clips[i]; this.on.phrase?.(x.p, x.s); if (gen !== this.gen) return; }
        if (el.duration - t < 25) { const f = this.clips.find((x) => x.f > c.f)?.f; if (f !== undefined && !this.urls.has(f)) this.url(f).catch(() => {}); }   // следующая глава — заранее
      } else if (t >= end) {
        if (this.mode === 'repeat') { el.currentTime = c.a; this.on.phrase?.(c.p, c.s); } else { this._echo(gen, c); return; }
      }
    }
    const x = this.clips[this.i], y = this.clips[this.i + 1];
    const edge = this.mode === 'flow' && y?.f === x.f ? y.a : end;
    const left = ((edge - el.currentTime) / (el.playbackRate || 1)) * 1000;
    this.timer = setTimeout(() => this._tick(gen), Math.max(20, Math.min(250, left > 0 ? left : 60)));
  }

  /** «Эхо»: пауза, чтобы повторить фразу вслух, и дальше. */
  _echo(gen, c) {
    this.holding = true;
    this.el.pause();
    const ms = ((c.b - c.a) / this.rate) * 1250 + 700;
    this.on.echo?.(ms);
    this.timer = setTimeout(() => { if (gen === this.gen) this._next(gen); }, ms);
  }

  _next(gen, ended = false) {
    if (ended && this.mode === 'repeat') { this._start(gen).catch((e) => this.on.error?.(e)); return; }
    if (ended && this.mode === 'echo' && this.echoed !== this.i) { this.echoed = this.i; this._echo(gen, this.clips[this.i]); return; }
    if (ended && this.mode === 'flow') { const f = this.clips[this.i].f; while (this.clips[this.i + 1]?.f === f) this.i += 1; }
    if (this.i + 1 >= this.clips.length) { this.stop(); this.on.end?.(); return; }
    this.i += 1;
    this._start(gen).catch((e) => { if (gen === this.gen) this.on.error?.(e); });
  }

  stop() { this.gen += 1; clearTimeout(this.timer); clearInterval(this.watch); this.el.pause(); }
  destroy() { this.stop(); this.el.removeAttribute('src'); this.el.load(); for (const u of this.urls.values()) URL.revokeObjectURL(u); this.urls.clear(); this.loaded = -1; }
}

// ---------- Supertonic ----------
// onnxruntime-web 1.31.1 лежит на нашем же сайте (кладёт GitHub Actions): для многопоточности браузер требует,
// чтобы рабочие потоки движка грузились с того же адреса, что и страница.
const ORT_URL = new URL('../vendor/ort/ort.webgpu.min.mjs', import.meta.url).href;
const ORT_WASM = new URL('../vendor/ort/', import.meta.url).href;

/** Сколько потоков дать движку: нужна изоляция страницы (COOP/COEP — их добавляет sw.js).
 *  Если iPhone однажды отказал в многопоточности, больше не пробуем (флаг er.noThreads). */
export function threadCount() {
  if (isMobileSafari() || !self.crossOriginIsolated || localStorage.getItem('er.noThreads')) return 1;   // iPhone: потоки падают
  return Math.min(4, Math.max(2, navigator.hardwareConcurrency || 2));   // у iPhone 6 ядер; больше 4 выигрыша почти нет
}
export const SUPERTONIC_REPO = 'https://huggingface.co/supertone-oss-archive/supertonic-3/resolve/aafc6e32416a594460b32413efc49d7fe4ce6d46';
// Облегчённая модель (fp16, ~190 МБ вместо ~400 МБ) — для телефонов; считается на видеокарте (WebGPU).
// Лежит рядом с приложением (собирается в GitHub Actions: tools/build_models.py) и устроена особым образом:
// веса — отдельными файлами .onnx_data. Так движок отдаёт их прямо видеокарте, а не копирует в свою память:
// память WebAssembly ~16 МБ вместо ~275 МБ, иначе Safari на iPhone закрывает страницу.
const SUPERTONIC_FP16 = new URL('../models/supertonic3-fp16', import.meta.url).href;
// Экономный режим загрузки: меньше промежуточных копий модели в памяти — iOS закрывает «тяжёлые» вкладки.
const LOW_MEM = { graphOptimizationLevel: 'basic', enableCpuMemArena: false, enableMemPattern: false };

// Версия этого файла: app.js сверяет её со своей — если браузер подсунул старый tts.js из кэша, приложение обновится.
export const TTS_VERSION = '0.4.0';

// Журнал шагов загрузки Supertonic: если iOS закроет страницу, при следующем запуске видно, где это случилось.
export function stLog(msg) {
  try {
    const a = JSON.parse(localStorage.getItem('er.stLog') || '[]');
    a.push(`${new Date().toTimeString().slice(0, 8)} ${msg}`);
    localStorage.setItem('er.stLog', JSON.stringify(a.slice(-60)));
    self.dispatchEvent?.(new Event('er-stlog'));
  } catch (_) { /* журнал не обязателен */ }
}
export function stLogClear() { try { localStorage.removeItem('er.stLog'); } catch (_) { /* нет журнала */ } }

// ---------- счётчики памяти для журнала ----------
// Safari на iPhone не показывает память страницы, поэтому считаем сами: буферы видеокарты (их создаёт движок)
// и память WebAssembly. Перехватчики ставятся до загрузки движка и только считают, ничего не меняют.
const probe = { installed: false, gpuLive: 0, gpuCreated: 0, gpuCount: 0, wasm: [], loadedAt: 0 };
const mb = (n) => Math.round(n / 1048576);
export function installProbes() {
  if (probe.installed) return;
  probe.installed = true;
  try {
    const OrigMem = WebAssembly.Memory;
    const Wrapped = function (desc) { const m = new OrigMem(desc); probe.wasm.push(m); return m; };
    Wrapped.prototype = OrigMem.prototype;
    WebAssembly.Memory = Wrapped;
    const grab = (r) => {
      const inst = r && (r.instance || r);
      for (const x of Object.values(inst?.exports || {})) if (x instanceof OrigMem && !probe.wasm.includes(x)) probe.wasm.push(x);
      return r;
    };
    const oi = WebAssembly.instantiate;
    WebAssembly.instantiate = function (...a) { return oi.apply(WebAssembly, a).then(grab); };
    if (WebAssembly.instantiateStreaming) {
      const os = WebAssembly.instantiateStreaming;
      WebAssembly.instantiateStreaming = function (...a) { return os.apply(WebAssembly, a).then(grab); };
    }
  } catch (_) { /* без счётчика WASM */ }
  try {
    if (self.GPUDevice && self.GPUBuffer) {
      const sizes = new WeakMap();
      const oc = GPUDevice.prototype.createBuffer;
      GPUDevice.prototype.createBuffer = function (d) {
        const b = oc.call(this, d);
        sizes.set(b, d.size); probe.gpuLive += d.size; probe.gpuCreated += d.size; probe.gpuCount += 1;
        return b;
      };
      const od = GPUBuffer.prototype.destroy;
      GPUBuffer.prototype.destroy = function () {
        const s = sizes.get(this);
        if (s) { probe.gpuLive -= s; probe.gpuCount -= 1; sizes.delete(this); }
        return od.call(this);
      };
    }
  } catch (_) { /* без счётчика видеокарты */ }
}
export function memLine() {
  const wasm = probe.wasm.reduce((n, m) => { try { return n + m.buffer.byteLength; } catch (_) { return n; } }, 0);
  const since = probe.loadedAt ? ` · ${Math.round((performance.now() - probe.loadedAt) / 1000)} с` : '';
  return `[GPU ${mb(probe.gpuLive)} МБ/${probe.gpuCount} · создано ${mb(probe.gpuCreated)} · WASM ${mb(wasm)}${since}]`;
}
export function stLogRead() {
  try { return JSON.parse(localStorage.getItem('er.stLog') || '[]'); } catch (_) { return []; }
}

const MODEL_CACHE = 'er-models';

/** Файл модели: из кэша телефона, а если его там нет — скачать прямо в кэш (поток пишется на диск,
 *  не задерживаясь в памяти), и только потом прочитать. В памяти одновременно — одна часть модели. */
async function modelBytes(url, onDownload) {
  let cache = null;
  try { cache = await caches.open(MODEL_CACHE); } catch (_) { cache = null; }
  if (cache) {
    let hit = await cache.match(url);
    if (!hit) {
      onDownload();
      const net = await fetch(url);
      if (!net.ok) throw new Error(`HTTP ${net.status}`);
      await cache.put(url, net);
      hit = await cache.match(url);
    }
    if (hit) return new Uint8Array(await hit.arrayBuffer());
  }
  onDownload();
  const net = await fetch(url);
  if (!net.ok) throw new Error(`HTTP ${net.status}`);
  return new Uint8Array(await net.arrayBuffer());
}

/** Файл из кэша как blob: URL — браузер читает его с диска, не загружая целиком в память страницы. */
async function modelFileUrl(url, onDownload) {
  let cache = null;
  try { cache = await caches.open(MODEL_CACHE); } catch (_) { cache = null; }
  if (!cache) { onDownload(); return { url, done: () => {} }; }
  let hit = await cache.match(url);
  if (!hit) {
    onDownload();
    const net = await fetch(url);
    if (!net.ok) throw new Error(`HTTP ${net.status}`);
    await cache.put(url, net);
    hit = await cache.match(url);
  }
  // Если приложением управляет фоновая часть (service worker), она отдаёт файл движку прямо из кэша —
  // без лишней копии в памяти страницы (с blob: Safari держит файл в памяти ещё раз).
  if (navigator.serviceWorker?.controller) return { url, done: () => {} };
  const blobUrl = URL.createObjectURL(await hit.blob());
  return { url: blobUrl, done: () => URL.revokeObjectURL(blobUrl) };
}

async function modelJson(url) {
  return JSON.parse(new TextDecoder().decode(await modelBytes(url, () => {})));
}

/** Как loadTextToSpeech из примера Supertonic, но каждая часть модели читается из кэша по очереди
 *  и её байты сразу отпускаются. */
async function loadModel(helper, ort, dir, options, progress, external = false) {
  if (external) {
    // старые файлы прошлых версий (модель с Hugging Face, ~190 МБ) больше не нужны — освобождаем место
    try {
      const cache = await caches.open(MODEL_CACHE);
      for (const req of await cache.keys()) if (!req.url.startsWith(dir)) await cache.delete(req);
    } catch (_) { /* не критично */ }
  }
  const cfgs = await modelJson(`${dir}/tts.json`);
  const parts = [['duration_predictor', 'длительность'], ['text_encoder', 'текст'], ['vector_estimator', 'голос'], ['vocoder', 'звук']];
  const sessions = [];
  for (let i = 0; i < parts.length; i++) {
    const [file, title] = parts[i];
    let fromNet = false;
    progress(`Загружаю голос в память: ${i + 1} из 4 (без интернета)…`);
    const onDownload = () => { fromNet = true; progress(`Скачиваю голос: часть ${i + 1} из 4 (${title})…`); };
    let bytes = await modelBytes(`${dir}/${file}.onnx`, onDownload);
    if (external) {
      const data = await modelFileUrl(`${dir}/${file}.onnx_data`, onDownload);
      stLog(`${file}: граф ${(bytes.length / 1e3).toFixed(0)} КБ + веса${fromNet ? ' (скачаны)' : ''}`);
      try {
        // гибрид для iPhone: на видеокарте — только vector_estimator, остальные части — на процессоре.
        // Звук и видеокарта в Safari живут в одном служебном процессе: чем меньше модели на видеокарте,
        // тем меньше шанс, что iOS убьёт его, когда заиграет звук (замеры: ~150 МБ вместо ~230 МБ).
        const opts = options.hybrid && file !== 'vector_estimator'
          ? { executionProviders: ['wasm'], graphOptimizationLevel: 'all' }
          : options;
        const { hybrid: _h, cpu: _c, ...sessOpts } = opts;
        sessions.push(await ort.InferenceSession.create(bytes, { ...sessOpts, externalData: [{ path: `${file}.onnx_data`, data: data.url }] }));
      } finally { data.done(); }
    } else {
      stLog(`${file}: ${(bytes.length / 1e6).toFixed(0)} МБ${fromNet ? ' (скачан)' : ''}`);
      sessions.push(await ort.InferenceSession.create(bytes, options));
    }
    bytes = null;
    stLog(`${file}: готов ${memLine()}`);
    await new Promise((r) => setTimeout(r, 50));   // дать браузеру освободить память перед следующей частью
  }
  const indexer = await modelJson(`${dir}/unicode_indexer.json`);
  const tts = new helper.TextToSpeech(cfgs, new helper.UnicodeProcessor(indexer), ...sessions);
  return { textToSpeech: tts, cfgs };
}

async function loadStyle(ort, url) {
  const j = await modelJson(url);
  const t = (o) => new ort.Tensor('float32', Float32Array.from(o.data.flat(Infinity)), o.dims);
  return { ttl: t(j.style_ttl), dp: t(j.style_dp) };
}

/** Сколько места занимает скачанный голос (по заголовкам — сами файлы в память не читаем). */
export async function modelCacheInfo() {
  try {
    if (!(await caches.has(MODEL_CACHE))) return { files: 0, bytes: 0 };
    const cache = await caches.open(MODEL_CACHE);
    let bytes = 0;
    const keys = await cache.keys();
    for (const req of keys) {
      const res = await cache.match(req);
      bytes += Number(res?.headers.get('content-length') || 0);
    }
    return { files: keys.length, bytes };
  } catch (_) { return { files: 0, bytes: 0 }; }
}

/** Удалить скачанный голос (и остатки прошлых неудачных загрузок). */
export async function deleteModelCache() {
  try { await caches.delete(MODEL_CACHE); } catch (_) { /* нет кэша — нечего удалять */ }
  try { await caches.delete('er-engine'); } catch (_) { /* движок onnxruntime (~29 МБ) нужен только этому голосу */ }
  localStorage.removeItem('er.stLog');
}

/** Обрезать тишину по краям фразы: модель оставляет её с обеих сторон, и между фразами она складывается
 *  в долгую паузу. Оставляем короткий вдох в начале и ровную паузу в конце. */
export function trimSilence(wav, sr, lead = 0.03, tail = 0.1) {
  let peak = 0;
  for (let i = 0; i < wav.length; i++) { const a = Math.abs(wav[i]); if (a > peak) peak = a; }
  if (peak === 0) return wav;
  const thr = Math.max(0.004, peak * 0.02);
  let a = 0, b = wav.length - 1;
  while (a < wav.length && Math.abs(wav[a]) < thr) a++;
  while (b > a && Math.abs(wav[b]) < thr) b--;
  const start = Math.max(0, a - Math.round(lead * sr));
  const end = Math.min(wav.length, b + 1 + Math.round(tail * sr));
  return wav.subarray(start, end);
}

/** Длинное предложение → куски до maxWords слов: сперва по запятым и тире, длинные куски — поровну.
 *  Рабочая память видеокарты растёт с длиной куска (3 слова — +27 МБ, 17+ — +70 МБ), а на iPhone её впритык. */
const SPLIT_BEFORE = new Set(['and', 'but', 'or', 'nor', 'so', 'yet', 'with', 'without', 'which', 'who', 'whom', 'whose', 'that',
  'because', 'when', 'while', 'where', 'after', 'before', 'as', 'if', 'though', 'although', 'until', 'since', 'then', 'in', 'on',
  'at', 'into', 'onto', 'from', 'over', 'under', 'through', 'about', 'like', 'for', 'to']);
const NO_SPLIT_AFTER = new Set(['the', 'a', 'an', 'of', 'to', 'in', 'on', 'at', 'for', 'with', 'by', 'from', 'my', 'your', 'his',
  'her', 'its', 'our', 'their', 'this', 'these', 'those', 'some', 'any', 'no', 'very', 'so', 'and', 'but', 'or', "i'm", 'i', 'you',
  'he', 'she', 'we', 'they', 'it', 'is', 'was', 'are', 'were', 'be', 'been', 'have', 'has', 'had', 'will', 'would', 'can', 'could',
  'not', "don't", "didn't", 'just', 'than', 'as']);

export function splitForSynth(text, maxWords = 8) {
  const words = (s) => s.split(/\s+/).filter(Boolean);
  const out = [];
  for (const part of text.split(/(?<=[,;:—–])\s+/)) {
    const w = words(part);
    let i = 0;
    while (i < w.length) {
      if (w.length - i <= maxWords) { out.push(w.slice(i).join(' ')); break; }
      // где резать: лучше перед союзом/предлогом или после знака; нельзя — сразу после артикля/предлога
      let best = i + maxWords, bestScore = -1e9;
      for (let e = i + 3; e <= Math.min(i + maxWords, w.length - 2); e++) {
        const next = w[e].toLowerCase().replace(/[^a-z']/g, '');
        const prev = w[e - 1].toLowerCase().replace(/[^a-z']/g, '');
        let score = (e - i) * 0.5;                                   // длиннее — меньше склеек
        if (SPLIT_BEFORE.has(next)) score += 6;
        if (/[.!?"”)]$/.test(w[e - 1])) score += 8;
        if (NO_SPLIT_AFTER.has(prev)) score -= 20;
        if (score > bestScore) { bestScore = score; best = e; }
      }
      out.push(w.slice(i, best).join(' '));
      i = best;
    }
  }
  // слишком короткие куски (1–2 слова) приклеиваем к соседу, если не выйдем за предел
  const merged = [];
  for (const p of out) {
    const last = merged[merged.length - 1];
    if (last && (words(p).length < 3 || words(last).length < 3) && words(last).length + words(p).length <= maxWords + 2) merged[merged.length - 1] = `${last} ${p}`;
    else merged.push(p);
  }
  return merged.length ? merged : [text];
}

/** Лежит ли модель уже на телефоне (тогда «Загрузить» — без интернета, секунд 10–20). */
export async function modelCached() {
  try {
    const cache = await caches.open(MODEL_CACHE);
    const dir = isMobileSafari() ? SUPERTONIC_FP16 : `${SUPERTONIC_REPO}/onnx`;
    return !!(await cache.match(`${dir}/${isMobileSafari() ? 'vector_estimator.onnx_data' : 'vector_estimator.onnx'}`));
  } catch (_) { return false; }
}

export function isMobileSafari() {
  return /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}
export const SUPERTONIC_VOICES = { M1: 'Мужской 1', M2: 'Мужской 2', M3: 'Мужской 3', M4: 'Мужской 4', M5: 'Мужской 5',
  F1: 'Женский 1', F2: 'Женский 2', F3: 'Женский 3', F4: 'Женский 4', F5: 'Женский 5' };

/** 0,1 с тишины: ею «разблокируем» звук в самом нажатии. */
function silence() {
  const n = 800, v = new DataView(new ArrayBuffer(44 + n * 2)), put = (at, t) => [...t].forEach((c, k) => v.setUint8(at + k, c.charCodeAt(0)));
  put(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); put(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, 8000, true); v.setUint32(28, 16000, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); put(36, 'data'); v.setUint32(40, n * 2, true);
  return URL.createObjectURL(new Blob([v], { type: 'audio/wav' }));
}

export class SupertonicVoice {
  constructor() {
    this.name = 'supertonic';
    this.voice = 'F1';
    this.rate = 1;
    this.steps = 5;               // качество: 5 шагов — быстро на телефоне, 8 — как в демо
    this.tts = null;
    this.style = null;
    this.styleName = '';
    this.backend = '';
    this.el = null;
    this._unlocked = false;
    this._cache = new Map();     // текст → Promise<AudioBuffer>; заранее готовим следующее предложение
    this._loading = null;
    this._stopResolve = null;
    this._queue = Promise.resolve();   // синтез строго по одной фразе: две сразу на iPhone не помещаются
    this.audioMode = 'element';        // 'element' — <audio>, 'webaudio' — Web Audio
    this._wanted = new Set();
    this.device = 'cpu';               // iPhone: 'cpu' | 'hybrid' | 'gpu' — где считать голос (видеокарта + звук роняют Safari)
  }

  /** Загрузить модель (один раз; браузер сохранит файлы в кэш). progress(text). */
  prepare(progress = () => {}) {
    if (this.tts && this.styleName === this.voice) return Promise.resolve();
    if (!this._loading) {
      this._loading = (async () => {
        const helper = await import('./vendor-supertonic/helper.js');
        if (!this.tts) {
          progress('Загружаю движок…');
          installProbes();
          const ort = await import(/* @vite-ignore */ ORT_URL);
          ort.env.wasm.wasmPaths = ORT_WASM;
          ort.env.wasm.numThreads = threadCount();
          helper.setOrt(ort);
          this.ort = ort;
          stLog(`загрузка: начало · v${TTS_VERSION} · режим ${isMobileSafari() ? this.device : 'компьютер'} ${memLine()}`);
          const mobile = isMobileSafari();
          let res = null;
          let lastErr = null;
          if (mobile && this.device === 'cpu') {
            // только процессор: видеокарту не трогаем вообще (на iPhone видеокарта + звук роняют страницу)
            try {
              res = await loadModel(helper, ort, SUPERTONIC_FP16, { executionProviders: ['wasm'], graphOptimizationLevel: 'all', cpu: true }, progress, true);
            } catch (e) {
              if (ort.env.wasm.numThreads > 1) {
                // многопоточный движок не запустился (iPhone может не дать памяти под общие потоки) — дальше один поток
                localStorage.setItem('er.noThreads', '1');
                stLog(`многопоточность не запустилась: ${e?.message || e} — переключаюсь на один поток`);
                const err = new Error('Многопоточность не поддерживается — приложение перезапустится с одним потоком');
                err.reloadNeeded = true;
                throw err;
              }
              throw e;
            }
            this.backend = `процессор, fp16${ort.env.wasm.numThreads > 1 ? `, ${ort.env.wasm.numThreads} потока` : ''}`;
          } else if (navigator.gpu) {
            // на телефоне — облегчённая модель на видеокарте; на компьютере — полная
            const dir = mobile ? SUPERTONIC_FP16 : `${SUPERTONIC_REPO}/onnx`;
            try {
              res = await loadModel(helper, ort, dir, { executionProviders: ['webgpu'], ...LOW_MEM,
                ...(mobile ? { graphOptimizationLevel: 'disabled', hybrid: this.device !== 'gpu' } : {}) }, progress, mobile);
              this.backend = mobile ? (this.device === 'gpu' ? 'видеокарта, fp16' : 'видеокарта + процессор, fp16') : 'WebGPU';
            } catch (e) { lastErr = e; res = null; stLog(`ошибка: ${e?.message || e}`); }
          }
          if (!res) {
            if (mobile) {
              throw new Error(navigator.gpu
                ? `видеокарта не справилась (${lastErr?.message || 'ошибка'})`
                : 'на этом iPhone нет WebGPU — нужна свежая iOS. Полная модель на процессоре не помещается в память Safari');
            }
            res = await loadModel(helper, ort, `${SUPERTONIC_REPO}/onnx`, { executionProviders: ['wasm'], ...LOW_MEM }, progress);
            this.backend = 'WASM';
          }
          this.tts = res.textToSpeech;
          probe.loadedAt = performance.now();
          stLog(`загрузка: готово (${this.backend}) ${memLine()}`);
          try {
            ort.env.webgpu?.device?.lost?.then((info) => stLog(`видеокарта потеряна: ${info?.reason || ''} ${info?.message || ''}`));
          } catch (_) { /* не во всех версиях */ }
        }
        if (this.styleName !== this.voice) {
          progress('Загружаю голос…');
          this.style = await loadStyle(this.ort, isMobileSafari()
            ? `${SUPERTONIC_FP16}/voice_styles/${this.voice}.json`
            : `${SUPERTONIC_REPO}/voice_styles/${this.voice}.json`);
          this.styleName = this.voice;
          this._cache.clear();
        }
        progress('');
      })().finally(() => { this._loading = null; });
    }
    return this._loading;
  }

  // Звук Supertonic играем через обычный <audio>, а не Web Audio: на iPhone Web Audio молчит,
  // если включён беззвучный режим (переключатель сбоку), а обычное аудио — нет.
  _audioEl() {
    if (!this.el) {
      this.el = new Audio();
      this.el.preload = 'auto';
      this.el.setAttribute('playsinline', '');
    }
    return this.el;
  }

  /** Вызвать из обработчика нажатия: iOS разрешает звук только после жеста пользователя.
   *  Проигрываем короткую тишину — после этого тот же <audio> можно запускать из кода. */
  unlock() {
    if (this.audioMode === 'webaudio') {
      // Web Audio: контекст создаём и будим прямо в обработчике нажатия
      if (!this.ctx) this.ctx = new (self.AudioContext || self.webkitAudioContext)();
      if (this.ctx.state !== 'running') this.ctx.resume().catch(() => {});
      return;
    }
    const el = this._audioEl();
    if (this._unlocked) return;
    el.src = silence();
    const p = el.play();
    if (p) p.then(() => { this._unlocked = true; }).catch(() => {});
  }

  /** Какие фразы сейчас нужны (текущая и две следующие): заготовки остальных пропускаются. */
  want(list) { this._wanted = new Set(list.filter(Boolean)); }

  _synth(text, optional = false) {
    const key = `${this.voice}|${this.rate}|${this.steps}|${text}`;
    if (!this._cache.has(key)) {
      // в очередь: следующая фраза начнёт считаться только после предыдущей
      const p = this._queue.then(async () => {
        if (optional && !this._wanted.has(text)) throw new Error('пропущено');
        await this.prepare();
        const helper = await import('./vendor-supertonic/helper.js');
        stLog(`синтез: ${text.slice(0, 24)}`);
        const t0 = performance.now();
        // на iPhone — кусками до 8 слов (меньше памяти видеокарты), потом склеиваем с короткой паузой
        const pieces = isMobileSafari() ? splitForSynth(text, 8) : [text];
        const parts = [];
        const sr = this.tts.sampleRate;
        for (const piece of pieces) {
          if (optional && !this._wanted.has(text)) throw new Error('пропущено');   // уже не нужна (перешли в другое место)
          parts.push(trimSilence(Float32Array.from((await this.tts.call(piece, 'en', this.style, this.steps, 1.05 * this.rate, 0.25)).wav), sr));
        }
        // между кусками одной фразы — короткая пауза, в конце фразы — ровная пауза перед следующей
        const gap = Math.round(0.1 * sr), end = Math.round(0.22 * sr);
        const wav = new Float32Array(parts.reduce((n, p) => n + p.length, 0) + gap * (parts.length - 1) + end);
        let off = 0;
        parts.forEach((p, i) => { wav.set(p, off); off += p.length + (i < parts.length - 1 ? gap : 0); });
        stLog(`синтез: готово за ${((performance.now() - t0) / 1000).toFixed(1)} с ${memLine()}`);
        const blob = new Blob([helper.writeWavFile(wav, this.tts.sampleRate)], { type: 'audio/wav' });
        return { url: URL.createObjectURL(blob), wav, sr: this.tts.sampleRate };
      });
      this._queue = p.catch(() => {});
      p.catch(() => this._cache.delete(key));
      this._cache.set(key, p);
      if (this._cache.size > 8) {
        const oldKey = this._cache.keys().next().value;
        const old = this._cache.get(oldKey);
        this._cache.delete(oldKey);
        old.then((c) => setTimeout(() => URL.revokeObjectURL(c.url), 60000)).catch(() => {});
      }
    }
    return this._cache.get(key);
  }

  prefetch(text) { if (text && this.tts) this._synth(text, true).catch(() => {}); }

  async speak(text, onSynth = () => {}) {
    onSynth(true);
    let timer = 0;
    const clip = await Promise.race([
      this._synth(text),
      new Promise((_, rej) => { timer = setTimeout(() => rej(new Error('Supertonic не успел подготовить фразу за 30 с')), 30000); }),
    ]).finally(() => { clearTimeout(timer); onSynth(false); });
    if (this.audioMode === 'webaudio') return this._playWebAudio(clip, text);
    const url = clip.url;
    const el = this._audioEl();
    return new Promise((resolve, reject) => {
      let watchdog = 0;
      const done = () => { cleanup(); this._stopResolve = null; resolve(); };
      const fail = () => { cleanup(); this._stopResolve = null; reject(new Error('Браузер не дал воспроизвести звук — нажмите ▶ ещё раз')); };
      // подстраховка: если «закончилось» так и не пришло (бывает в фоне), идём дальше по длительности звука
      const arm = () => { clearTimeout(watchdog); if (isFinite(el.duration)) watchdog = setTimeout(done, (el.duration + 2) * 1000 / (el.playbackRate || 1)); };
      const onPause = () => { if (el.ended || (isFinite(el.duration) && el.currentTime >= el.duration - 0.05)) done(); };
      const cleanup = () => {
        clearTimeout(watchdog);
        el.removeEventListener('ended', done); el.removeEventListener('error', fail);
        el.removeEventListener('pause', onPause); el.removeEventListener('loadedmetadata', arm);
      };
      el.addEventListener('ended', done);
      el.addEventListener('error', fail);
      el.addEventListener('pause', onPause);
      el.addEventListener('loadedmetadata', arm);
      this._stopResolve = done;
      stLog(`звук: ${text.slice(0, 18)} ${memLine()}`);
      el.src = url;
      el.currentTime = 0;
      el.play().catch((e) => { if (this._stopResolve === done) { cleanup(); this._stopResolve = null; reject(new Error(e.name === 'NotAllowedError' ? 'iPhone не дал воспроизвести звук — нажмите ▶ ещё раз' : e.message)); } });
    });
  }

  /** Воспроизведение через Web Audio (без <audio>): на случай, если <audio> вместе с видеокартой роняет страницу. */
  _playWebAudio(clip, text) {
    if (!this.ctx) this.ctx = new (self.AudioContext || self.webkitAudioContext)();
    const ctx = this.ctx;
    if (ctx.state !== 'running') ctx.resume().catch(() => {});
    return new Promise((resolve) => {
      const buf = ctx.createBuffer(1, clip.wav.length, clip.sr);
      buf.copyToChannel(clip.wav, 0);
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(ctx.destination);
      const done = () => { if (this.source === src) this.source = null; this._stopResolve = null; resolve(); };
      src.onended = done;
      this.source = src;
      this._stopResolve = done;
      stLog(`звук (Web Audio): ${text.slice(0, 18)} ${memLine()}`);
      src.start();
    });
  }

  stop() {
    if (this.source) { const s = this.source; this.source = null; try { s.stop(); } catch (_) { /* уже остановлен */ } }
    if (this.el) { try { this.el.pause(); } catch (_) { /* уже остановлен */ } }
    if (this._stopResolve) { const r = this._stopResolve; this._stopResolve = null; r(); }
  }

}


// ---------- тест памяти (для отладки на iPhone) ----------
const TEST_SENTENCES = [
  'Nobody in the village expected the storm to arrive so early.',
  'The fishermen had pulled their boats onto the sand by noon.',
  'Mara climbed the narrow stairs of the lighthouse with a lamp in one hand.',
  'She had found it that morning, hidden behind a loose brick in the kitchen wall.',
  'If you are reading this, then the light has outlived me.',
  'Keep it burning, and it will keep you honest.',
  'She smiled at the strange advice.',
  'At midnight, a small ship appeared between the waves.',
  'Its sails were torn, and it was drifting towards the rocks.',
  'Someone who believed I could learn, she answered.',
];

/** Загрузка → 20 с паузы → 10 фраз без звука → 8 раз звук. После каждого шага — строка в журнале со счётчиками.
 *  Если страница упадёт, по последней строке видно, на каком шаге и при каком расходе памяти. */
/** Тест 1 — без звука: звук вообще не трогаем. Загрузка → 60 с покоя (отметка каждые 5 с) → 10 фраз синтеза. */
export async function memoryTest(st, progress = () => {}) {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  stLogClear();
  stLog(`ТЕСТ БЕЗ ЗВУКА: старт · v${TTS_VERSION} · режим ${st.device} · качество ${st.steps} ${memLine()}`);
  progress('Тест: загружаю голос…');
  await st.prepare((t) => { if (t) progress(`Тест: ${t}`); });
  stLog(`ТЕСТ: голос загружен ${memLine()}`);
  for (let i = 1; i <= 12; i++) {
    progress(`Тест: покой ${i * 5} из 60 с…`);
    await sleep(5000);
    stLog(`ТЕСТ: покой ${i * 5} с ${memLine()}`);
  }
  for (let i = 0; i < TEST_SENTENCES.length; i++) {
    progress(`Тест: синтез ${i + 1} из ${TEST_SENTENCES.length}…`);
    await st._synth(TEST_SENTENCES[i]);
  }
  stLog(`ТЕСТ БЕЗ ЗВУКА: пройден ${memLine()}`);
  progress('');
}

/** Тест 2 — звук: 8 фраз вслух подряд (синтез + воспроизведение). Запускать нажатием (iPhone требует жест). */
export async function audioTest(st, progress = () => {}) {
  stLogClear();
  stLog(`ТЕСТ ЗВУКА: старт · v${TTS_VERSION} · режим ${st.device} · качество ${st.steps} ${memLine()}`);
  progress('Тест звука: загружаю голос…');
  await st.prepare((t) => { if (t) progress(`Тест звука: ${t}`); });
  for (let i = 0; i < 8; i++) {
    progress(`Тест звука: фраза ${i + 1} из 8…`);
    await st.speak(TEST_SENTENCES[i]);
    stLog(`ТЕСТ: фраза ${i + 1} прозвучала ${memLine()}`);
  }
  stLog(`ТЕСТ ЗВУКА: пройден ${memLine()}`);
  progress('');
}

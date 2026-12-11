// Озвучка: встроенные голоса iPhone (speechSynthesis) или Supertonic в браузере (onnxruntime-web).
// Оба движка говорят одно предложение за раз: так работают подсветка, повтор фразы и «следующая/предыдущая».

// ---------- встроенные голоса ----------
export class SystemVoice {
  constructor() {
    this.name = 'system';
    this.voiceURI = '';
    this.rate = 1;
    this._cancel = null;
  }

  static available() { return 'speechSynthesis' in window; }

  /** Английские голоса; лучшие (Enhanced/Premium, Siri) — первыми. */
  static async voices() {
    if (!SystemVoice.available()) return [];
    let list = speechSynthesis.getVoices();
    if (!list.length) {
      await new Promise((r) => {
        const done = () => r();
        speechSynthesis.addEventListener('voiceschanged', done, { once: true });
        setTimeout(done, 1500);
      });
      list = speechSynthesis.getVoices();
    }
    const score = (v) => (/premium|enhanced|siri|neural|natural/i.test(v.name) ? 0 : 1) + (v.lang === 'en-US' ? 0 : 0.5);
    return list.filter((v) => /^en[-_]/i.test(v.lang) || v.lang === 'en').sort((a, b) => score(a) - score(b) || a.name.localeCompare(b.name));
  }

  async prepare() { /* ничего не нужно */ }

  speak(text) {
    return new Promise((resolve, reject) => {
      const u = new SpeechSynthesisUtterance(text);
      u.lang = 'en-US';
      const v = speechSynthesis.getVoices().find((x) => x.voiceURI === this.voiceURI);
      if (v) { u.voice = v; u.lang = v.lang; }
      u.rate = Math.max(0.5, Math.min(2, this.rate));
      let settled = false;
      const finish = (fn) => (arg) => { if (!settled) { settled = true; this._cancel = null; fn(arg); } };
      u.onend = finish(resolve);
      u.onerror = (e) => finish(e.error === 'interrupted' || e.error === 'canceled' ? resolve : reject)(e.error ? new Error(e.error) : e);
      this._cancel = finish(resolve);
      speechSynthesis.cancel();
      speechSynthesis.speak(u);
      // iOS иногда «засыпает» на длинных паузах — будим
      if (speechSynthesis.paused) speechSynthesis.resume();
    });
  }

  stop() {
    if (this._cancel) this._cancel();
    if (SystemVoice.available()) speechSynthesis.cancel();
  }

  prefetch() { /* синтез мгновенный */ }
}

// ---------- Supertonic ----------
const ORT_URL = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist/ort.webgpu.min.mjs';
const ORT_WASM = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist/';
export const SUPERTONIC_REPO = 'https://huggingface.co/supertone-oss-archive/supertonic-3/resolve/aafc6e32416a594460b32413efc49d7fe4ce6d46';
// Облегчённая модель (fp16, ~190 МБ вместо ~400 МБ) — для телефонов; считается на видеокарте (WebGPU).
const SUPERTONIC_FP16 = 'https://huggingface.co/Kyumdroid/supertonic-3-quant/resolve/main/fp16/onnx';
// Экономный режим загрузки: меньше промежуточных копий модели в памяти — iOS закрывает «тяжёлые» вкладки.
const LOW_MEM = { graphOptimizationLevel: 'basic', enableCpuMemArena: false, enableMemPattern: false };

export function isMobileSafari() {
  return /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}
export const SUPERTONIC_VOICES = { M1: 'Мужской 1', M2: 'Мужской 2', M3: 'Мужской 3', M4: 'Мужской 4', M5: 'Мужской 5',
  F1: 'Женский 1', F2: 'Женский 2', F3: 'Женский 3', F4: 'Женский 4', F5: 'Женский 5' };

const SILENCE = 'data:audio/wav;base64,UklGRmQGAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YUAGAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';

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
  }

  /** Загрузить модель (один раз; браузер сохранит файлы в кэш). progress(text). */
  prepare(progress = () => {}) {
    if (this.tts && this.styleName === this.voice) return Promise.resolve();
    if (!this._loading) {
      this._loading = (async () => {
        const helper = await import('./vendor-supertonic/helper.js');
        if (!this.tts) {
          progress('Загружаю движок…');
          const ort = await import(/* @vite-ignore */ ORT_URL);
          ort.env.wasm.wasmPaths = ORT_WASM;
          ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 2) : 1;
          helper.setOrt(ort);
          const report = (name, i, n) => progress(`Скачиваю голос: часть ${i} из ${n} (${name})…`);
          const mobile = isMobileSafari();
          let res = null;
          let lastErr = null;
          if (navigator.gpu) {
            // на телефоне — облегчённая модель на видеокарте; на компьютере — полная
            const dir = mobile ? SUPERTONIC_FP16 : `${SUPERTONIC_REPO}/onnx`;
            try {
              res = await helper.loadTextToSpeech(dir, { executionProviders: ['webgpu'], ...LOW_MEM }, report);
              this.backend = mobile ? 'WebGPU, fp16' : 'WebGPU';
            } catch (e) { lastErr = e; res = null; }
          }
          if (!res) {
            if (mobile) {
              throw new Error(navigator.gpu
                ? `видеокарта не справилась (${lastErr?.message || 'ошибка'})`
                : 'на этом iPhone нет WebGPU — нужна свежая iOS. Полная модель на процессоре не помещается в память Safari');
            }
            res = await helper.loadTextToSpeech(`${SUPERTONIC_REPO}/onnx`, { executionProviders: ['wasm'], ...LOW_MEM }, report);
            this.backend = 'WASM';
          }
          this.tts = res.textToSpeech;
        }
        if (this.styleName !== this.voice) {
          progress('Загружаю голос…');
          this.style = await helper.loadVoiceStyle([`${SUPERTONIC_REPO}/voice_styles/${this.voice}.json`]);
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
    try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch (_) { /* не везде есть */ }
    const el = this._audioEl();
    if (this._unlocked) return;
    el.src = SILENCE;
    const p = el.play();
    if (p) p.then(() => { this._unlocked = true; }).catch(() => {});
  }

  _synth(text) {
    const key = `${this.voice}|${this.rate}|${this.steps}|${text}`;
    if (!this._cache.has(key)) {
      const p = (async () => {
        await this.prepare();
        const helper = await import('./vendor-supertonic/helper.js');
        const { wav } = await this.tts.call(text, 'en', this.style, this.steps, 1.05 * this.rate, 0.25);
        const blob = new Blob([helper.writeWavFile(wav, this.tts.sampleRate)], { type: 'audio/wav' });
        return URL.createObjectURL(blob);
      })();
      p.catch(() => this._cache.delete(key));
      this._cache.set(key, p);
      if (this._cache.size > 8) {
        const oldKey = this._cache.keys().next().value;
        const old = this._cache.get(oldKey);
        this._cache.delete(oldKey);
        old.then((u) => setTimeout(() => URL.revokeObjectURL(u), 60000)).catch(() => {});
      }
    }
    return this._cache.get(key);
  }

  prefetch(text) { if (text && this.tts) this._synth(text).catch(() => {}); }

  async speak(text) {
    const url = await this._synth(text);
    const el = this._audioEl();
    return new Promise((resolve, reject) => {
      const done = () => { cleanup(); this._stopResolve = null; resolve(); };
      const fail = () => { cleanup(); this._stopResolve = null; reject(new Error('iPhone не дал воспроизвести звук — нажмите ▶ ещё раз')); };
      const cleanup = () => { el.removeEventListener('ended', done); el.removeEventListener('error', fail); };
      el.addEventListener('ended', done);
      el.addEventListener('error', fail);
      this._stopResolve = done;
      el.src = url;
      el.currentTime = 0;
      el.play().catch((e) => { if (this._stopResolve === done) { cleanup(); this._stopResolve = null; reject(new Error(e.name === 'NotAllowedError' ? 'iPhone не дал воспроизвести звук — нажмите ▶ ещё раз' : e.message)); } });
    });
  }

  stop() {
    if (this.el) { try { this.el.pause(); } catch (_) { /* уже остановлен */ } }
    if (this._stopResolve) { const r = this._stopResolve; this._stopResolve = null; r(); }
  }

}

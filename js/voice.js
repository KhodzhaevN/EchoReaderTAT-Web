// Каким голосом читать: выбор движка, загрузка Supertonic и защита от повторных падений, произношение слова.
import { SupertonicVoice, SystemVoice, isMobileSafari, modelCached, stLog, threadCount } from './tts.js';
import { saveSettings, settings } from './settings.js';
import * as mt from './mt.js';
import { toast } from './ui.js';

export const engines = { system: new SystemVoice(), supertonic: new SupertonicVoice() };
mt.busyWhen(() => isMobileSafari() && !!(engines.supertonic.tts || engines.supertonic._loading));

// Если загрузка Supertonic уронила вкладку (iOS закрывает страницы, которым не хватает памяти),
// при следующем запуске помним об этом и не пробуем снова сами — иначе белый экран по кругу.
const FLAG = 'er.stLoading';
export const state = { crashed: localStorage.getItem('er.stCrashed') === '1' };
if (localStorage.getItem(FLAG)) {
  const threads = Number(localStorage.getItem(FLAG).split(':')[1]) || 1;
  localStorage.removeItem(FLAG);
  if (threads > 1 && !localStorage.getItem('er.noThreads')) {
    // упало в многопоточном режиме — дальше один поток (так голос уже работал без сбоев), сам режим не блокируем
    localStorage.setItem('er.noThreads', '1');
    stLog(`прошлая загрузка в ${threads} потока закрыла страницу — дальше один поток`);
  } else {
    localStorage.setItem('er.stCrashed', '1');
    state.crashed = true;
  }
}

export async function prepareSupertonic(progress) {
  const st = engines.supertonic;
  if (isMobileSafari()) mt.stop();                 // освобождаем память от переводчика
  st.voice = settings.stVoice;
  st.steps = settings.stSteps;
  st.device = settings.stDevice || 'cpu';
  localStorage.setItem(FLAG, `${Date.now()}:${st.device === 'cpu' ? threadCount() : 1}`);
  try {
    await st.prepare(progress);
    localStorage.removeItem('er.stCrashed');
    state.crashed = false;
  } catch (e) {
    if (e?.reloadNeeded) { toast(e.message, 4000); setTimeout(() => location.reload(), 1800); }
    throw e;
  } finally { localStorage.removeItem(FLAG); }
}

/** Движок, выбранный в настройках, — уже с нужным голосом и скоростью. */
export function engine() {
  const e = engines[settings.engine] || engines.system;
  e.rate = settings.rate;
  if (e === engines.system) e.voiceURI = settings.sysVoice;
  else { e.voice = settings.stVoice; e.steps = settings.stSteps; e.audioMode = settings.stAudio || 'element'; e.device = settings.stDevice || 'cpu'; }
  return e;
}
export function silence() { engines.system.stop(); engines.supertonic.stop(); }

let word = null;
/** Произнести слово или фразу: запись диктора, если она есть, иначе — выбранный голос. */
export function say(text, audio = '') {
  const speak = () => { const e = engine(); (e === engines.supertonic && !e.tts ? engines.system : e).speak(text).catch(() => {}); };
  word?.pause();
  if (!audio || !navigator.onLine) { speak(); return; }
  word = new Audio();
  word.crossOrigin = 'anonymous';                  // страница изолирована (COEP): чужое аудио — только через CORS
  word.src = audio;
  word.play().catch((e) => { if (e.name !== 'AbortError') speak(); });
}

/** Supertonic выбран и уже скачан — загружаем его в память сразу при запуске: к нажатию ▶ голос обычно готов. */
export async function preload(status = () => {}) {
  if (settings.engine !== 'supertonic' || state.crashed || engines.supertonic.tts || !(await modelCached())) return;
  await new Promise((r) => setTimeout(r, 1500));   // сначала дать открыться экрану
  if (settings.engine !== 'supertonic' || engines.supertonic.tts) return;
  try { await prepareSupertonic(status); } catch (e) { console.warn('Supertonic: фоновая загрузка не удалась', e); }
  status('');
}

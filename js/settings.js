// Настройки приложения и внешний вид. Экран настроек — в js/settings-view.js.
const DEFAULTS = {
  engine: 'system',        // чем читать вслух: system — голоса телефона, supertonic — нейросетевой голос
  sysVoice: '',
  stVoice: 'F1',
  stSteps: 5,
  stDevice: 'cpu',         // iPhone: где считать Supertonic — cpu (стабильно) | hybrid | gpu
  stAudio: 'element',
  bookVoice: true,         // у книги со звуком — читать готовой записью
  rate: 1,
  mode: 'flow',            // flow — подряд, repeat — повторять фразу, echo — пауза, чтобы повторить вслух
  wake: true,              // не гасить экран, пока читает голос
  theme: 'dark',           // auto | dark | sepia | light
  font: 19,
  face: 'serif',           // serif | sans
  lines: 1.6,
  autoTr: true,            // показывать перевод фразы, которую читает голос
  hideTr: false,           // …но размытым, пока не коснёшься
  tl: 'ru',
  trEngine: 'auto',        // auto | phone
  level: 'B1',             // свой уровень: от него зависят «Слова главы» и подсветка
  marks: 'saved',          // что отмечать в тексте: saved — слова из словарика, hard — ещё и трудные, none
  dir: 'en',               // повторение: en — с английского, ru — с русского
};
/** Как читать вслух. */
export const MODES = {
  flow: { icon: 'flow', name: 'Подряд', say: 'Читаю подряд' },
  repeat: { icon: 'repeat', name: 'Повтор', say: 'Повторяю одну фразу' },
  echo: { icon: 'echo', name: 'Эхо', say: 'Эхо: после каждой фразы — пауза, чтобы повторить вслух' },
};

function read() { try { return JSON.parse(localStorage.getItem('er.settings') || '{}'); } catch (_) { return {}; } }
export const settings = { ...DEFAULTS, ...read() };
export const isNumber = (name) => typeof DEFAULTS[name] === 'number';
export function saveSettings(patch = null) {
  if (patch) Object.assign(settings, patch);
  try { localStorage.setItem('er.settings', JSON.stringify(settings)); } catch (_) { /* хранилище закрыто — живём до перезапуска */ }
}

const media = matchMedia('(prefers-color-scheme: dark)');
export function applyLook() {
  const root = document.documentElement;
  root.dataset.theme = settings.theme === 'auto' ? (media.matches ? 'dark' : 'light') : settings.theme;
  root.dataset.face = settings.face;
  root.style.setProperty('--read-size', `${settings.font}px`);
  root.style.setProperty('--read-lines', settings.lines);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.content = getComputedStyle(root).getPropertyValue('--bg').trim() || '#121418';
}
media.addEventListener?.('change', () => { if (settings.theme === 'auto') applyLook(); });

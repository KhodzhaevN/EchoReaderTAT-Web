// Общий словарь с ContexTAT: тот же файл ContexTAT.sync.json и те же правила слияния, что в contextat/sync.py и core/SyncMerge.kt.
// Проверяется общими примерами tests/sync_cases.json. Здесь только данные: ни экрана, ни хранилища.
export const FORMAT = 'contextat-sync', VERSION = 1, FILE_NAME = 'ContexTAT.sync.json';
const TEXT = ['term', 'base', 'translation', 'ipa', 'pos', 'definition', 'context', 'context_tr', 'source', 'audio_url', 'notes'];
const PROGRESS = ['srs', 'reps', 'due', 'interval', 'ease', 'lapses', 'step', 'state'];      // порядок важен: по нему сравниваем
const KEEP = 400 * 86400;

const num = (v) => { const n = Number(v || 0); return Number.isFinite(n) ? round3(n) : 0; };
/** Округление до 3 знаков «к чётному», как в Python. */
function round3(n) { const x = n * 1000, f = Math.floor(x), d = x - f; return (Math.abs(d - 0.5) < 1e-9 ? (f % 2 ? f + 1 : f) : Math.round(x)) / 1000; }
/** Ключ слова: один и тот же во всех программах. */
export const normalize = (t) => (t.toLowerCase().match(/[A-Za-zÀ-ÖØ-öø-ÿĀ-žА-Яа-яЁё0-9]+/g) || []).join(' ');

/** Ключ записи: начальная форма, если она известна (gave → give). */
export const keyOf = (v) => normalize(v.base || v.term) || v.term.toLowerCase();

export function cleanWord(w) {
  const out = {};
  for (const k of TEXT) out[k] = String(w[k] || '');
  out.created = num(w.created); out.upd = num(w.upd);
  for (const k of PROGRESS) out[k] = k === 'state' ? String(w[k] || 'new') : num(w[k]);
  return out;
}
const cmp = (a, b) => { for (let i = 0; i < a.length; i++) { if (a[i] === b[i]) continue; return typeof a[i] === 'string' ? cmpText(a[i], b[i]) : a[i] - b[i]; } return 0; };
/** Сравнение строк по кодам символов (как в Python), а не по UTF-16. */
function cmpText(a, b) { const x = Array.from(a), y = Array.from(b); for (let i = 0; i < Math.min(x.length, y.length); i++) { const d = x[i].codePointAt(0) - y[i].codePointAt(0); if (d) return d; } return x.length - y.length; }

function mergeWord(a, b) {
  const ord = (w) => [w.upd, ...TEXT.map((k) => w[k])];
  const [first, second] = cmp(ord(a), ord(b)) >= 0 ? [a, b] : [b, a];
  const out = {};
  for (const k of TEXT) out[k] = first[k] || second[k];
  out.upd = first.upd;
  out.created = a.created && b.created ? Math.min(a.created, b.created) : Math.max(a.created, b.created);
  const pr = (w) => PROGRESS.map((k) => w[k]);
  const p = cmp(pr(a), pr(b)) >= 0 ? a : b;
  for (const k of PROGRESS) out[k] = p[k];
  return out;
}
const sorted = (o) => Object.fromEntries(Object.entries(o).sort((a, b) => cmpText(a[0], b[0])));

/** Два состояния словаря в одно. Порядок и повторы не важны. */
export function merge(a, b, now = Date.now() / 1000) {
  const words = {};
  for (const [n, w] of Object.entries(a.words || {})) words[n] = cleanWord(w);
  for (const [n, w] of Object.entries(b.words || {})) { const c = cleanWord(w); words[n] = words[n] ? mergeWord(words[n], c) : c; }
  const deleted = {}, known = {};
  for (const src of [a, b]) {
    for (const [n, ts] of Object.entries(src.deleted || {})) deleted[n] = Math.max(deleted[n] || 0, num(ts));
    for (const [n, ts] of Object.entries(src.known || {})) known[n] = Math.max(known[n] || 0, num(ts));
  }
  for (const n of Object.keys(deleted)) if (words[n]) { const w = words[n]; if (Math.max(w.upd, w.srs, w.created) > deleted[n]) delete deleted[n]; else delete words[n]; }
  const reviews = new Map(), oldest = now - KEEP;
  for (const src of [a, b]) {
    for (const r of src.reviews || []) {
      const n = String(r[0]), ts = num(r[1]);
      if (!words[n] || ts < oldest) continue;
      const row = [n, ts, Math.trunc(Number(r[2])), String(r[3] || '')], k = `${n}\u0000${ts}`, old = reviews.get(k);
      reviews.set(k, old && cmp(old, row) >= 0 ? old : row);
    }
  }
  return { format: FORMAT, v: VERSION, words: sorted(words), deleted: sorted(deleted), known: sorted(known), reviews: [...reviews.values()].sort((x, y) => x[1] - y[1] || cmpText(x[0], y[0])) };
}

export function parse(text) {
  let s;
  try { s = JSON.parse(text); } catch (_) { throw new Error('файл повреждён или ещё не догрузился'); }
  if (!s || s.format !== FORMAT) throw new Error('это не файл словаря ContexTAT');
  if (Number(s.v || 0) > VERSION) throw new Error('файл сделан более новой версией ContexTAT');
  return s;
}

/** Слова читалки → состояние словаря. */
export function toState(vocab, { deleted = {}, known = {}, reviews = [] } = {}) {
  const words = {};
  for (const v of vocab) words[keyOf(v)] = cleanWord({ ...v, source: v.source || v.book || '', audio_url: v.audio || '', created: (v.added || 0) / 1000, upd: v.upd || (v.added || 0) / 1000 });
  return { format: FORMAT, v: VERSION, words, deleted: { ...deleted }, known: { ...known }, reviews: [...reviews] };
}
/** Состояние → записи читалки: у слов, которые здесь уже есть, меняются только общие поля. */
export function fromState(state, vocab) {
  const mine = new Map(vocab.map((v) => [keyOf(v), v]));
  const put = [], drop = [];
  for (const [n, w] of Object.entries(state.words)) {
    const old = mine.get(n);
    const next = { ...(old || {}), norm: n, term: w.term, base: w.base, translation: w.translation, ipa: w.ipa, pos: w.pos, definition: w.definition, context: w.context, context_tr: w.context_tr,
      source: w.source, book: old?.book ?? w.source, audio: w.audio_url, notes: w.notes, added: old && Math.abs(old.added / 1000 - w.created) < 0.01 ? old.added : Math.round((w.created || w.upd) * 1000), upd: w.upd };
    for (const k of PROGRESS) next[k] = w[k];
    if (!old || Object.keys(next).some((k) => next[k] !== old[k])) put.push(next);
  }
  for (const [n, v] of mine) if (!state.words[n]) drop.push(v);
  return { put, drop };
}

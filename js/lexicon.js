// Словарик в памяти: сохранённые слова, «знаю», удалённые, ответы повторения. Читалка по нему отмечает слова в тексте.
import * as db from './db.js';
import * as dict from './dict.js';
import * as stats from './stats.js';
import * as sync from './sync.js';
import { baseOf, lemmas } from './lemma.js';
import { fresh, schedule } from './srs.js';
import { settings } from './settings.js';
import { bestOf } from './translate.js';

let list = [], known = {}, deleted = {}, reviews = [];
let words = new Map(), phrases = new Map();        // ключ (начальная форма) → запись
let loading = null;
const marks = new Map();                           // слово из текста → отметка: считается один раз

const now = () => Date.now() / 1000;
const changed = () => { index(); dispatchEvent(new Event('er-words')); };
function index() {
  words = new Map(); phrases = new Map(); marks.clear();
  for (const v of list) (v.norm.includes(' ') ? phrases : words).set(v.norm, v);
}

export function load() {
  loading ||= (async () => {
    const [a, k, d, r] = await Promise.all([db.all('vocab'), db.get('meta', 'known'), db.get('meta', 'deleted'), db.get('meta', 'reviews')]);
    known = k || {}; deleted = d || {}; reviews = r || [];
    list = a;
    await dict.loadDict().catch(() => {});
    for (const v of list) {
      if (v.upd) continue;                         // запись прошлых версий: начальная форма и поля повторения
      v.base = /\s/.test(v.term) ? '' : baseOf(v.term, dict.hasWord);
      if (v.base === v.term.toLowerCase()) v.base = '';
      Object.assign(v, { ...fresh(), ...v, upd: (v.added || Date.now()) / 1000, source: v.source || v.book || '' });
      v.norm = sync.keyOf(v);
      if (!/[а-яё]/i.test(v.translation || '') && settings.tl === 'ru') v.translation = bestOf(dict.entriesOf(dict.article(v.base || v.term)), v.context_tr).tr || v.translation;   // «.», «lay» — мусор запасного переводчика
      await db.put('vocab', v);
    }
    list.sort((x, y) => y.added - x.added);
    index();
  })().catch((e) => { loading = null; throw e; });
  return loading;
}
export const all = () => list;
export const knownWords = () => known;

/** Запись словарика для слова в любой форме или null. */
export function find(word) {
  const n = sync.normalize(word);
  if (n.includes(' ')) return phrases.get(n) || null;
  return words.get(n) || words.get(lemmas(n, (x) => words.has(x))[0]) || null;
}
export const isKnown = (word) => { const n = sync.normalize(word); return !!(known[n] || known[baseOf(n, dict.hasWord)] || find(word)?.state === 'review'); };

/** Сохранить слово. Повторно — обновляет пример и перевод, прогресс повторения остаётся. */
export async function save(entry) {
  await load();
  const t = now();
  const v = { ...fresh(), term: entry.term, base: entry.base && entry.base.toLowerCase() !== entry.term.toLowerCase() ? entry.base : '', translation: '', ipa: '', pos: '', definition: '', context: '', context_tr: '',
    source: entry.book || '', book: '', bookId: '', audio: '', notes: '', added: Date.now(), ...entry, upd: t };
  v.norm = sync.keyOf(v);
  const old = (v.norm.includes(' ') ? phrases : words).get(v.norm);
  if (old) Object.assign(v, { id: old.id, added: old.added, notes: old.notes }, Object.fromEntries(Object.keys(fresh()).map((k) => [k, old[k]])));
  v.id = await db.put('vocab', v);
  if (old) list[list.indexOf(old)] = v; else { list.unshift(v); stats.add('n', 1); }
  if (deleted[v.norm]) { delete deleted[v.norm]; await db.put('meta', deleted, 'deleted'); }
  changed();
  return v;
}
export async function update(v, patch) {
  Object.assign(v, patch, { upd: now() });
  await db.put('vocab', v);
  changed();
}
/** Удалить слово. Возвращает функцию «вернуть». */
export async function remove(v) {
  await db.del('vocab', v.id);
  const i = list.indexOf(v);
  if (i >= 0) list.splice(i, 1);
  deleted[v.norm] = now();
  await db.put('meta', deleted, 'deleted');
  changed();
  return async () => { delete deleted[v.norm]; v.upd = now(); await db.put('vocab', v); list.splice(Math.max(0, i), 0, v); await db.put('meta', deleted, 'deleted'); changed(); };
}
export async function setKnown(word, on = true) {
  const n = baseOf(sync.normalize(word), dict.hasWord);
  if (on) known[n] = now(); else { delete known[n]; delete known[sync.normalize(word)]; }
  await db.put('meta', known, 'known');
  changed();
}

/** Ответ в повторении. Возвращает функцию «отменить». */
export async function answer(v, rating) {
  const before = Object.fromEntries(Object.keys(fresh()).map((k) => [k, v[k]]));
  const wasNew = !v.state || v.state === 'new', t = now();
  Object.assign(v, schedule(v, rating, t), { srs: t });
  await db.put('vocab', v);
  reviews.push([v.norm, Math.round(t * 1000) / 1000, rating, before.state || 'new']);
  if (reviews.length > 20000) reviews = reviews.slice(-15000);
  await db.put('meta', reviews, 'reviews');
  stats.add('r', 1);
  return { wasNew, undo: async () => { Object.assign(v, before); await db.put('vocab', v); reviews.pop(); await db.put('meta', reviews, 'reviews'); stats.add('r', -1); } };
}
/** Сколько новых слов уже показано сегодня. */
export function introducedToday() {
  const from = new Date().setHours(0, 0, 0, 0) / 1000;
  return reviews.filter((r) => r[1] >= from && r[3] === 'new').length;
}

/** Отметка слова в тексте: saved — в словарике, hard — труднее своего уровня. */
export function mark(word) {
  if (settings.marks === 'none') return '';
  let m = marks.get(word);
  if (m === undefined) {
    const v = find(word);
    m = v ? (v.state === 'review' && v.interval > 21 ? '' : 'saved') : settings.marks === 'hard' && !/^[A-Z]/.test(word) && dict.levelIndex(dict.levelOf(word)) > dict.levelIndex(settings.level) && !isKnown(word) ? 'hard' : '';
    marks.set(word, m);
  }
  return m;
}
export const hasPhrases = () => phrases.size > 0;
export const savedPhrase = (key) => phrases.has(key);
export const remark = () => marks.clear();

/** Состояние для обмена с ContexTAT и обратно. */
export const state = () => sync.toState(list, { deleted, known, reviews });
export async function apply(st) {
  const { put, drop } = sync.fromState(st, list);
  for (const v of put) v.id = await db.put('vocab', v);
  for (const v of drop) await db.del('vocab', v.id);
  known = st.known; deleted = st.deleted; reviews = st.reviews;
  await Promise.all([db.put('meta', known, 'known'), db.put('meta', deleted, 'deleted'), db.put('meta', reviews, 'reviews')]);
  list = (await db.all('vocab')).sort((x, y) => y.added - x.added);
  changed();
  return { put: put.length, drop: drop.length };
}

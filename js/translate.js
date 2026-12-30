// Перевод фраз и слов. Источники по порядку: Google (два адреса) → переводчик в телефоне (js/mt.js) → MyMemory.
// Google неофициальный и часто отказывает, поэтому каждый источник после отказа отдыхает, а фразы переводятся заранее пачками.
import * as db from './db.js';
import * as mt from './mt.js';
import * as dict from './dict.js';
import { normWord } from './text.js';

export const LANGS = { ru: 'Русский', uk: 'Українська', kk: 'Қазақша', uz: 'Oʻzbekcha', tr: 'Türkçe', de: 'Deutsch', es: 'Español' };
export const SOURCES = { google: 'Google', phone: 'переводчик в телефоне', mymemory: 'MyMemory, запасной' };
const GOOGLE = [
  { host: 'https://translate.googleapis.com/translate_a/', client: 'gtx' },
  { host: 'https://clients5.google.com/translate_a/', client: 'dict-chrome-ex' },
];
const MYMEMORY = 'https://api.mymemory.translated.net/get';
const DICT = 'https://api.dictionaryapi.dev/api/v2/entries/en/';
const DAY = 86400000;
const POS_RU = { noun: 'сущ.', verb: 'гл.', adjective: 'прил.', adverb: 'нареч.', pronoun: 'мест.', preposition: 'предл.', conjunction: 'союз',
  interjection: 'межд.', abbreviation: 'сокр.', phrase: 'фраза', article: 'артикль', particle: 'частица', 'auxiliary verb': 'вспом. гл.', prefix: 'приставка', suffix: 'суффикс',
  'имя существительное': 'сущ.', глагол: 'гл.', 'имя прилагательное': 'прил.', наречие: 'нареч.', местоимение: 'мест.', предлог: 'предл.', союз: 'союз', междометие: 'межд.' };

/** Чем переводить: auto — сначала Google; phone — только в телефоне. Меняется в настройках. */
export const prefs = { engine: 'auto' };

// ---------- отдых после отказов ----------
const rest = {};                                   // имя → { until, fails }
const resting = (name) => (rest[name]?.until || 0) > Date.now();
function failed(name) { const r = (rest[name] ||= { until: 0, fails: 0 }); r.fails += 1; r.until = Date.now() + Math.min(15, 2 ** (r.fails - 1)) * 60000; }
function worked(name) { rest[name] = { until: 0, fails: 0 }; }
export function resetSources() { for (const k of Object.keys(rest)) delete rest[k]; }

async function fetchJson(url, timeoutMs = 7000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await fetch(url, { signal: ctl.signal });
    if (!r.ok) throw Object.assign(new Error(`HTTP ${r.status}`), { status: r.status });
    return await r.json();
  } finally { clearTimeout(t); }
}

async function google(path, params) {
  let last = new Error('Google отдыхает');
  for (const g of GOOGLE) {
    if (resting(g.client)) continue;
    try {
      const p = new URLSearchParams({ client: g.client, sl: 'en' });
      for (const [k, v] of params) p.append(k, v);
      const j = await fetchJson(`${g.host}${path}?${p}`);
      worked(g.client);
      return j;
    } catch (e) {
      last = e;
      if (!navigator.onLine) break;                // интернета нет — источник не виноват
      failed(g.client);
    }
  }
  throw last;
}
const asText = (x) => String(Array.isArray(x) ? x[0] : x ?? '').trim();

async function googlePhrases(texts, tl) {
  const j = await google('t', [['tl', tl], ['format', 'text'], ...texts.map((t) => ['q', t])]);
  const list = Array.isArray(j) ? j : [];
  if (list.length !== texts.length || !list.every((x) => asText(x))) throw new Error('Google: неполный ответ');
  return list.map(asText);
}
async function myMemory(text, tl) {
  if (resting('mymemory')) throw new Error('MyMemory отдыхает');
  try {
    const d = await fetchJson(`${MYMEMORY}?${new URLSearchParams({ q: text.slice(0, 480), langpair: `en|${tl}` })}`);
    const t = d?.responseData?.translatedText;
    if (d.quotaFinished || !t || /MYMEMORY WARNING|QUERY LENGTH LIMIT/i.test(t)) { rest.mymemory = { until: Date.now() + 3600000, fails: 1 }; throw new Error('MyMemory: лимит на сегодня'); }
    return unescape(t);
  } catch (e) { if (e.name === 'AbortError') failed('mymemory'); throw e; }
}
const unescape = (s) => s.replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const escape = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// ---------- фразы ----------
const key = (text, tl) => `t|${tl}|${text}`;
/** Перевод из кэша: { t, src } или null. Ответы запасного сервиса живут сутки, остальные — всегда. */
export async function cachedText(text, tl = 'ru') {
  try {
    const v = await db.get('cache', key(text.trim(), tl));
    if (!v) return null;
    if (typeof v === 'string') return { t: v, src: '' };                        // кэш прошлых версий
    if (v.s === 'mymemory' && Date.now() - v.at > DAY) return null;
    return { t: v.t, src: v.s };
  } catch (_) { return null; }
}
async function remember(text, tl, t, src) { try { await db.put('cache', { t, s: src, at: Date.now() }, key(text, tl)); } catch (_) { /* и без кэша работаем */ } }

const flying = new Map();                          // одну фразу не переводим дважды одновременно
/** Перевод фразы: { t, src }. Ошибка — если не ответил никто. */
export function translateText(text, tl = 'ru') {
  const q = text.trim();
  if (!q) return Promise.resolve({ t: '', src: '' });
  const k = key(q, tl);
  if (!flying.has(k)) flying.set(k, (async () => (await cachedText(q, tl)) || (await fresh([q], tl))[0])().finally(() => flying.delete(k)));
  return flying.get(k);
}

async function fresh(texts, tl) {
  const phone = tl === 'ru' && (await mt.usable());
  if (prefs.engine !== 'phone' || !phone) {
    try { const r = await googlePhrases(texts, tl); return await keep(texts, tl, r, 'google'); } catch (_) { /* дальше по списку */ }
  }
  if (phone) { try { const r = await mt.translate(texts); if (r.every((x) => x)) return await keep(texts, tl, r, 'phone'); } catch (e) { console.warn('переводчик в телефоне:', e.message); } }
  const out = [];
  for (const t of texts) { const r = await myMemory(t, tl); await remember(t, tl, r, 'mymemory'); out.push({ t: r, src: 'mymemory' }); }
  return out;
}
async function keep(texts, tl, list, src) {
  for (let i = 0; i < texts.length; i++) await remember(texts[i], tl, list[i], src);
  return list.map((t) => ({ t, src }));
}

/** Перевести фразы заранее, пачками: когда голос дойдёт до них, перевод уже в кэше. Возвращает, сколько фраз готово. */
export async function translateAhead(texts, tl = 'ru', { onProgress = null, stop = () => false } = {}) {
  const need = [];
  const seen = new Set();
  for (const t of texts.map((x) => x.trim())) if (t && !seen.has(t)) { seen.add(t); if (!(await cachedText(t, tl))) need.push(t); }
  let done = seen.size - need.length;
  onProgress?.(done, seen.size);
  while (need.length && !stop()) {
    const pack = [];
    let n = 0;
    while (need.length && pack.length < 24 && n + need[0].length < 1600) { n += need[0].length; pack.push(need.shift()); }
    if (!pack.length) pack.push(need.shift());
    const phone = tl === 'ru' && (await mt.usable());
    if (!phone && GOOGLE.every((g) => resting(g.client))) break;                  // запасной сервис бережём: у него дневной лимит
    try { await fresh(pack, tl); } catch (_) { break; }
    done += pack.length;
    onProgress?.(done, seen.size);
  }
  return done;
}

// ---------- слово в этой фразе ----------
// Помечено не то слово: «locked» → «за», «coffin» → «этом». Такие ответы не показываем: лучше словарь.
const EMPTY = new Set('я ты он она оно мы вы они меня тебя его её ее нас вас их мне тебе ему ей нам вам им это этот эта эти этом этой этого тот та те том той не ни и а но или что как так же ли бы то в во на с со к ко о об у из от до для за по под над при все всё весь уже еще ещё там тут был была было были есть'.split(' '));
const NOT_VERB = /(?:го|му|ом|[иы]х|[^лнт]о|[^тшщыи]е)$/;      // долго, немного, этом — точно не глагол
/** Привести значение из фразы к виду для карточки; '' — если переводчик пометил не то. kinds — части речи слова по словарю. */
export function cleanContext(s, word, kinds = []) {
  let t = tidy(s || '');
  const one = !/\s/.test(word);
  if (one) for (let n = 0; n < 3; n++) t = t.replace(/^(?:и|а|но|в|во|на|с|со|к|ко|о|об|у|из|от|до|для|за|по|при|под|я|ты|он|она|оно|мы|вы|они)\s+(?=\S{2})/i, '');      // «и он выглядел» → «выглядел»
  const list = t.split(' ');
  if (!t || list.length > word.split(/\s+/).length + 2 || /[[\]<>]/.test(t)) return '';
  if (one && list.every((x) => EMPTY.has(x.toLowerCase()))) return '';
  if (one && kinds.length && kinds.every((k) => k === 'гл.') && list.every((x) => NOT_VERB.test(x.toLowerCase()))) return '';      // глагол «gave» не может значить «долго»
  return t;
}
const tidy = (s) => s.replace(/^[\s.,;:!?«»"“”()—–-]+|[\s.,;:!?«»"“”()—–-]+$/g, '').replace(/\s+/g, ' ');
/** Что слово (или несколько слов) значит именно здесь: переводим фразу с пометкой вокруг него. */
export async function inContext(sentence, a, b, tl = 'ru') {
  const word = sentence.slice(a, b);
  const kinds = tl === 'ru' && !/\s/.test(word) ? [...new Set((dict.article(word)?.pos || []).map((p) => p.p))] : [];
  if (kinds.length && kinds.every((k) => /^(?:мест|предл|союз|артикль|част)/.test(k))) return '';      // у служебных слов значения дают примеры словаря
  const k = `c2|${tl}|${a}|${b}|${sentence}`;
  try { const hit = await db.get('cache', k); if (hit) return hit; } catch (_) { /* без кэша */ }
  const good = (s) => (tl === 'ru' ? cleanContext(s, word, kinds) : tidy(s || ''));
  const mark = async () => {
    const [r] = await googlePhrases([`${sentence.slice(0, a)}[[${word}]]${sentence.slice(b)}`], tl);
    return good(r.match(/\[\[(.+?)\]\]/)?.[1]);
  };
  const phone = async () => {
    const [r] = await mt.translate([`${escape(sentence.slice(0, a))}<b>${escape(word)}</b>${escape(sentence.slice(b))}`], true);
    return good(unescape([...r.matchAll(/<b>(.*?)<\/b>/g)].map((m) => m[1]).join(' ')));
  };
  const order = prefs.engine === 'phone' && tl === 'ru' ? [phone] : tl === 'ru' ? [mark, phone] : [mark];
  for (const f of order) {
    try {
      let t = await f();
      if (!t) continue;
      if (/^[a-z]/.test(word)) t = t[0].toLowerCase() + t.slice(1);
      try { await db.put('cache', t, k); } catch (_) { /* без кэша */ }
      return t;
    } catch (_) { /* следующий способ */ }
  }
  return '';
}

/** Русская основа для сравнения: странный → странн, запирать → запир, берег → берег. */
export function stem(w) {
  const x = w.toLowerCase().replace(/(?:ся|сь)$/, '');
  const s = x.length > 4 && /(?:[ыио]й|[ая]я|[ое]е|[ыи]е)$/.test(x) ? x.slice(0, -2) : /(?:[аеёияоуы]ть|ти|чь)$/.test(x) && x.length > 4 ? x.slice(0, -3) : x.replace(/[аяоеыиьйую]$/, '');
  return s.length > 2 ? s : x;
}
/** Какое из словарных значений стоит в готовом переводе фразы: «hoarse … хриплый» → «хриплый». */
export function hitIn(entries, sentenceTr) {
  const words = (sentenceTr || '').toLowerCase().match(/[а-яё]+/g) || [];
  if (!words.length) return '';
  let best = '', score = 0;
  for (const e of entries) {
    for (const t of e.terms) {
      const first = t.split(' ')[0];
      if (first.length < 2 || t.split(' ').length > 2) continue;           // «запереть дверь и не впускать» — толкование, а не перевод
      const s = stem(first);
      const w = words.find((x) => x.startsWith(s) && x.length - s.length < 6);
      if (w) { const sc = s.length - Math.abs(w.length - first.length) * 0.1; if (sc > score) { best = t; score = sc; } }
    }
  }
  return best;
}

/** Что записать в словарик: значение, которое стоит в переводе фразы, и его синонимы. Другие значения слова сюда не попадают. */
export function bestOf(entries, sentenceTr = '') {
  const hit = hitIn(entries, sentenceTr), e = entries.find((x) => x.terms.includes(hit)) || entries[0];
  if (!e) return { hit: '', pos: '', of: '', tr: '' };
  const sense = e.sense?.[hit ? e.terms.indexOf(hit) : 0], near = e.terms.filter((_, i) => !e.sense || e.sense[i] === sense);
  return { hit, pos: e.pos, of: e.of || '', tr: [...new Set([hit, ...near].filter(Boolean))].slice(0, 3).join(', ') };
}

// ---------- карточка слова ----------
/** Статья из сети: варианты Google по частям речи, определение, пример, запись диктора. Плохих ответов не запоминает. */
export async function wordOnline(word, tl = 'ru') {
  const w = normWord(word);
  const k = `w2|${tl}|${w}`;
  try { const hit = await db.get('cache', k); if (hit) return hit; } catch (_) { /* без кэша */ }
  const info = { translation: '', entries: [], ipa: '', audio: '', definitions: [] };
  let full = true;
  await Promise.all([
    (async () => {
      if (prefs.engine === 'phone') { full = false; return; }
      try {
        const g = await google('single', [['tl', tl], ['hl', 'ru'], ['dj', '1'], ['dt', 't'], ['dt', 'bd'], ['q', w]]);
        info.translation = (g.sentences || []).map((s) => s.trans || '').join('').trim();
        info.entries = (g.dict || []).map((d) => ({ pos: POS_RU[d.pos] || d.pos, terms: (d.terms || []).slice(0, 6) }));
      } catch (_) { full = false; }
    })(),
    (async () => {
      try {
        const d = await fetchJson(DICT + encodeURIComponent(w), 5000);
        const list = Array.isArray(d) ? d : [];
        const sounds = list.flatMap((e) => e.phonetics || []);
        info.ipa = list[0]?.phonetic || sounds.find((p) => p.text)?.text || '';
        info.audio = (sounds.find((p) => /-us\./.test(p.audio || '')) || sounds.find((p) => p.audio))?.audio || '';
        for (const m of list.flatMap((e) => e.meanings || [])) {
          const def = (m.definitions || []).find((x) => x.example) || (m.definitions || [])[0];
          if (def && info.definitions.length < 3) info.definitions.push({ pos: POS_RU[m.partOfSpeech] || m.partOfSpeech, text: def.definition, example: def.example || '' });
        }
      } catch (e) { if (e.status !== 404) full = false; }        // 404 — статьи нет, это нормальный ответ
    })(),
  ]);
  if (full) { try { await db.put('cache', info, k); } catch (_) { /* без кэша */ } }
  return info;
}

/** Всё, что известно о слове без сети: словарь, уровень, фразовый глагол. */
export function wordOffline(word, sentence, index, sentenceTr = '', tl = 'ru') {
  const ru = tl === 'ru' && dict.ready();
  const art = ru ? dict.article(word) : null;
  const entries = dict.entriesOf(art);
  const g = ru && index >= 0 ? dict.phrasals.around(sentence, index) : null;
  return { article: art, entries, level: dict.levelOf(word), full: dict.unfold(word), hit: hitIn(entries, sentenceTr),
    phrasal: g ? { key: g.key, words: g.words, senses: dict.phrasals.ordered(sentence, g, sentenceTr) } : null };
}

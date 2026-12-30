// Текст книги → абзацы → фразы; слова в тексте. Здесь нет ни экрана, ни хранилища: всё проверяется в node (tests/unit.mjs).

// После этих сокращений с точкой фраза не кончается.
const TITLE = new Set(['mr', 'mrs', 'ms', 'messrs', 'dr', 'st', 'jr', 'sr', 'prof', 'mt', 'vs', 'e.g', 'i.e', 'viz', 'ph.d', 'inc', 'ltd', 'dept', 'est', 'approx']);
const RANK = new Set(['gen', 'capt', 'col', 'lt', 'sgt', 'cpl', 'cmdr', 'maj', 'rev', 'hon', 'gov', 'sen', 'rep', 'pres', 'sec', 'adm', 'det', 'insp', 'supt']);   // только с большой буквы: «Gen. Smith»
const BEFORE_NUMBER = new Set(['no', 'nos', 'vol', 'vols', 'ch', 'fig', 'figs', 'p', 'pp', 'art', 'sect', 'jan', 'feb', 'mar', 'apr', 'jun', 'jul', 'aug', 'sep', 'sept', 'oct', 'nov', 'dec']);   // «no. 5», «Jan. 12»
const AFTER_TIME = /^(?:mon|tues|wednes|thurs|fri|satur|sun)day|^(?:january|february|march|april|may|june|july|august|september|october|november|december|eastern|pacific|gmt|est)\b/i;

const AUTHOR = /^[—–-]\s*(?:I|[A-Z][a-z]+)\s+(?:said|asked|answered|cried|thought|shouted|replied|called|told|repeated|whispered|added|laughed|continued|explained|began)\b/;   // «Who is it from? — I asked.»

const L = 'A-Za-zÀ-ÖØ-öø-ÿĀ-žА-Яа-яЁё';
export const LETTER = new RegExp(`[${L}]`);
const WORD_CHAR = new RegExp(`[${L}0-9'’\\-]`);
const WORDS = new RegExp(`[${L}0-9]+(?:['’\\-][${L}0-9]+)*['’]?`, 'g');
const CYR = /[А-Яа-яЁё]/g, LAT = /[A-Za-zÀ-ÖØ-öø-ÿĀ-ž]/g;

export function cleanParagraph(s) {
  return String(s ?? '').replace(/[\u00ad\u200b\ufeff]/g, '').replace(/[ \t\u00a0\u2002\u2003\u2009]+/g, ' ').replace(/\s*\n\s*/g, ' ').trim();
}

const count = (s, re) => (s.match(re) || []).length;
/** Русская строка (подзаголовок, пояснение): голос её не читает, переводить не нужно. */
export function isRussian(s) { const c = count(s, CYR); return c > 0 && c >= count(s, LAT) * 0.6; }

/** Что произнести: без русских слов и украшений. «Part 1 · Часть 1» → «Part 1». */
export function spoken(s) {
  let t = s;
  if (/[А-Яа-яЁё]/.test(t)) {
    t = t.split(/\s*[·•|/]\s*|\s+[—–]\s+/).filter((x) => /[A-Za-z]/.test(x) || !/[А-Яа-яЁё]/.test(x)).join('. ').replace(/[А-Яа-яЁё][А-Яа-яЁё\-]*/g, ' ');
  }
  t = t.replace(/[•·✦❦❧★☆◆■□►*_|~^#<>]+/g, ' ').replace(/\s+([,.;:!?])/g, '$1').replace(/\s+/g, ' ').trim();
  return /[A-Za-z0-9]/.test(t) ? t : '';
}

/** Делит абзац на фразы. Возвращает массив строк без потерь текста (кроме пробелов по краям). */
export function splitSentences(text) {
  const out = [];
  const n = text.length;
  let start = 0;
  for (let i = 0; i < n; i++) {
    const c = text[i];
    if (c !== '.' && c !== '!' && c !== '?' && c !== '…') continue;
    let j = i + 1;
    while (j < n && '.!?…'.includes(text[j])) j++;
    const dots = j - i;
    while (j < n && '"\'”’»)]'.includes(text[j])) j++;
    if (j < n && text[j] !== ' ') { i = j - 1; continue; }        // «3.14», «U.S.,», «…and»
    let k = j;
    while (k < n && text[k] === ' ') k++;
    const next = text.slice(k, k + 14);
    if (c === '.' && dots === 1 && j === i + 1) {
      const raw = (text.slice(Math.max(start, i - 12), i).match(/([A-Za-z.]+)$/) || ['', ''])[1];
      const w = raw.toLowerCase();
      if (TITLE.has(w)) continue;
      if (RANK.has(w) && /^[A-Z]/.test(raw)) continue;
      if (BEFORE_NUMBER.has(w) && /^[0-9IVXLC]/.test(next)) continue;
      if (/^[A-Z]$/.test(raw) && raw !== 'I') continue;             // инициалы: «J. K. Rowling»
      if (raw === 'I' && /^[A-Z][a-z]+(?:\s|$)/.test(next) && /(?:^|[A-Z]\.\s)I$/.test(text.slice(start, i))) continue;
      if (/^[ap]\.m$/.test(w) && AFTER_TIME.test(next)) continue;
      if (/^(?:[A-Z]\.)+[A-Z]$/.test(raw) && /^[A-Z]/.test(next)) continue;   // «U.S. Army»
    }
    // дальше строчная буква или тире с речью автора — фраза продолжается: «Yes! — he said.»
    if (k < n && (/^(?:[a-zа-яё]|[—–-]\s*[a-zа-яё])/.test(next) || AUTHOR.test(text.slice(k, k + 40)))) { i = j - 1; continue; }
    const piece = text.slice(start, j).trim();
    if (piece) out.push(piece);
    start = j;
    i = j - 1;
  }
  const tail = text.slice(start).trim();
  if (tail) out.push(tail);
  // обрывки без букв («1.», «***») — к соседней фразе; слишком длинные (стихи, PDF) — по запятым
  const joined = [];
  for (const s of out) {
    if (joined.length && !LETTER.test(s)) joined[joined.length - 1] += ` ${s}`; else joined.push(s);
  }
  return joined.flatMap((s) => (s.length > 400 ? splitLong(s) : [s]));
}

function splitLong(s) {
  const parts = [];
  let cur = '';
  for (const chunk of s.split(/(?<=[;:,—–])\s+/)) {
    if (cur && cur.length + chunk.length > 300) { parts.push(cur); cur = chunk; } else cur = cur ? `${cur} ${chunk}` : chunk;
  }
  if (cur) parts.push(cur);
  return parts;
}

/** Слова строки с местом: [{ w, a, b }] — по ним строятся нажатия, выделение и поиск фразовых глаголов. */
export function wordsOf(text) {
  const out = [];
  for (const m of text.matchAll(WORDS)) {
    let w = m[0];
    if (/['’]$/.test(w) && !/s['’]$/i.test(w)) w = w.slice(0, -1);    // закрывающая кавычка — не часть слова; «boys’» — часть
    if (LETTER.test(w)) out.push({ w, a: m.index, b: m.index + w.length });
  }
  return out;
}

/** Номер слова под пальцем: точное попадание или соседнее (не дальше двух знаков). */
export function wordIndexAt(words, offset) {
  let best = -1, d = 3;
  for (let i = 0; i < words.length; i++) {
    const { a, b } = words[i];
    if (offset >= a && offset <= b) return i;
    const x = offset < a ? a - offset : offset - b;
    if (x < d) { d = x; best = i; }
    if (a > offset + 3) break;
  }
  return best;
}

export function normWord(w) {
  return (w || '').toLowerCase().replace(/[’`]/g, "'").replace(/^['\-\s]+|['\-\s]+$/g, '').replace(/\s+/g, ' ').trim();
}

const SITE = /^(?:https?:\/\/)?(?:www\.)?[\w-]+(?:\.[\w-]+)*\.(?:com|org|net|ru|info|pub)\/?$/i;
/** Книга целиком → абзацы с фразами. Пометки: h — заголовок, ru — русский текст, sep — разделитель сцен. */
export function buildParagraphs(raw) {
  const paras = [];
  const texts = raw.map((p) => (typeof p === 'object' && p ? (p.s ? null : cleanParagraph(p.text)) : cleanParagraph(p)));
  const marks = texts.filter((t) => t && SITE.test(t)).length;       // адрес сайта после каждой главы — водяной знак, а не текст
  let carry = '';                                                    // место из оглавления, если сам абзац пропущен
  raw.forEach((p, i) => {
    const obj = typeof p === 'object' && p;
    const id = (obj && p.id) || carry;
    if (obj && p.s) {                                                // фразы уже размечены (книга со звуком)
      paras.push({ s: p.s, ...(p.h ? { h: 1 } : {}), ...(p.a ? { a: p.a } : {}), ...(id ? { id } : {}) });
      carry = '';
      return;
    }
    if (obj && p.img !== undefined) { paras.push({ s: [texts[i] || ''], img: p.img, w: p.w, hh: p.hh, ...(p.k ? { k: Math.round(p.k * 100) } : {}), ...(id ? { id } : {}) }); carry = ''; return; }
    const text = texts[i];
    const last = paras[paras.length - 1];
    let item = null;
    if (!text || (marks > 2 && SITE.test(text))) item = null;
    else if (!/\p{L}/u.test(text)) {
      const digits = /\d/.test(text);
      if (text.length > 24) item = { s: [text] };
      else if (digits && obj && (p.h || p.id)) item = { s: [text], h: 1 };                  // глава называется просто «7»
      else if (last && !last.sep && (digits || !(last.h || (last.ru && paras[paras.length - 2]?.h)))) item = { s: [digits ? text : '* * *'], sep: 1 };
    } else if (isRussian(text)) item = { s: [text], ru: 1 };
    else if (obj && p.h) item = { s: [text], h: 1 };                 // заголовок главы — одной фразой
    else item = { s: splitSentences(text) };
    if (!item) { carry = id; return; }
    carry = '';
    if (id) item.id = id;
    paras.push(item);
  });
  while (paras.length && paras[paras.length - 1].sep) paras.pop();
  return paras;
}

/** Что можно слушать и переводить (не русское пояснение, не разделитель и не картинка). */
export const readable = (p) => !!p && !p.ru && !p.sep && p.img === undefined;

export function countWords(paras) {
  let n = 0;
  for (const p of paras) if (readable(p)) for (const s of p.s) n += (s.match(/\S+/g) || []).length;
  return n;
}

/** Оглавление: из файла книги, а если его нет — из заголовков. */
export function buildToc(paras, given = []) {
  const at = new Map();
  paras.forEach((p, i) => { if (p.id && !at.has(p.id)) at.set(p.id, i); });
  let toc = given.map((x) => ({ t: cleanParagraph(x.t), p: typeof x.p === 'number' ? x.p : at.get(x.id), l: x.l || 0 })).filter((x) => x.t && x.p >= 0);
  const heads = [];
  paras.forEach((p, i) => { if (p.h) heads.push({ t: p.s.join(' '), p: i, l: 0 }); });
  if (toc.length < 2 || (heads.length > toc.length * 4 && toc.length < 8)) toc = heads;
  // подряд идущие заголовки («Chapter 7» и название под ним) — одна строка
  const out = [];
  for (const x of toc.sort((a, b) => a.p - b.p)) {
    const last = out[out.length - 1];
    if (last && x.p === last.p) continue;
    if (last && toc === heads && x.p - last.e === 1 && last.t.length < 40 && last.t.length + x.t.length < 90) { last.t += `. ${x.t}`; last.e = x.p; continue; }
    out.push({ ...x, e: x.p });
  }
  return out.map(({ t, p, l }) => ({ t: (/^\d{1,3}\.?$/.test(t) ? `Chapter ${parseInt(t, 10)}` : t).replace(/([.!?:])\.\s/g, '$1 ').slice(0, 120), p, l }));
}

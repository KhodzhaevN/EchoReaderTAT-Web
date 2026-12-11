// Текст книги → абзацы → предложения; слово под пальцем.

const ABBR = new Set(['mr', 'mrs', 'ms', 'dr', 'st', 'jr', 'sr', 'prof', 'mt', 'vs', 'etc', 'e.g', 'i.e', 'no', 'vol',
  'ch', 'fig', 'gen', 'capt', 'col', 'lt', 'sgt', 'rev', 'hon', 'gov', 'sen', 'rep', 'inc', 'ltd', 'co', 'jan', 'feb',
  'mar', 'apr', 'jun', 'jul', 'aug', 'sep', 'sept', 'oct', 'nov', 'dec']);

export const LETTER = /[A-Za-zÀ-ÖØ-öø-ÿĀ-žА-Яа-яЁё]/;
const WORD_CHAR = /[A-Za-zÀ-ÖØ-öø-ÿĀ-žА-Яа-яЁё0-9'’\-]/;

export function cleanParagraph(s) {
  return s.replace(/­/g, '').replace(/[ \t ]+/g, ' ').replace(/\s*\n\s*/g, ' ').trim();
}

/** Делит абзац на предложения. Возвращает массив строк (без потерь текста, кроме крайних пробелов). */
export function splitSentences(text) {
  const out = [];
  let start = 0;
  const n = text.length;
  for (let i = 0; i < n; i++) {
    const c = text[i];
    if (c !== '.' && c !== '!' && c !== '?' && c !== '…') continue;
    let j = i + 1;
    while (j < n && '.!?…'.includes(text[j])) j++;
    while (j < n && '"\'”’»)]'.includes(text[j])) j++;
    if (j < n && text[j] !== ' ') continue;          // «3.14», «e.g.,» внутри слова
    if (c === '.') {
      const m = text.slice(start, i).match(/([A-Za-z.]+)$/);
      const prev = m ? m[1].toLowerCase() : '';
      if (ABBR.has(prev) || /^[a-z]$/i.test(prev) || /\b[a-z]\.[a-z]$/i.test(prev)) continue;   // Mr. / J. / U.S
    }
    let k = j;
    while (k < n && text[k] === ' ') k++;
    if (k < n && /[a-zа-яё]/.test(text[k])) continue;   // после точки строчная — не конец предложения
    const piece = text.slice(start, j).trim();
    if (piece) out.push(piece);
    start = j;
  }
  const tail = text.slice(start).trim();
  if (tail) out.push(tail);
  // слишком длинные «предложения» (стихи без точек, PDF) режем по запятым/точкам с запятой
  return out.flatMap((s) => (s.length > 400 ? splitLong(s) : [s]));
}

function splitLong(s) {
  const parts = [];
  let cur = '';
  for (const chunk of s.split(/(?<=[;:,])\s+/)) {
    if ((cur + ' ' + chunk).length > 300 && cur) { parts.push(cur.trim()); cur = chunk; } else cur = cur ? `${cur} ${chunk}` : chunk;
  }
  if (cur.trim()) parts.push(cur.trim());
  return parts;
}

/** Слово вокруг позиции offset в строке. */
export function wordAt(text, offset) {
  if (!text) return null;
  let i = Math.min(Math.max(offset, 0), text.length - 1);
  if (!WORD_CHAR.test(text[i]) && i > 0 && WORD_CHAR.test(text[i - 1])) i -= 1;
  if (!WORD_CHAR.test(text[i])) return null;
  let a = i, b = i + 1;
  while (a > 0 && WORD_CHAR.test(text[a - 1])) a--;
  while (b < text.length && WORD_CHAR.test(text[b])) b++;
  let w = text.slice(a, b).replace(/^['’\-]+|['’\-]+$/g, '');
  if (!LETTER.test(w)) return null;
  return w;
}

export function normWord(w) {
  return (w || '').toLowerCase().replace(/[’]/g, "'").replace(/^['\-]+|['\-]+$/g, '').trim();
}

/** Книга целиком → массив абзацев с предложениями. */
export function buildParagraphs(rawParagraphs) {
  const paras = [];
  for (const p of rawParagraphs) {
    const text = cleanParagraph(typeof p === 'string' ? p : p.text);
    if (!text) continue;
    const isHead = typeof p === 'object' && p.h;
    const item = { s: isHead ? [text] : splitSentences(text) };   // заголовок главы — одной фразой
    if (isHead) item.h = 1;
    paras.push(item);
  }
  return paras;
}

export function countWords(paras) {
  let n = 0;
  for (const p of paras) for (const s of p.s) n += s.split(/\s+/).length;
  return n;
}

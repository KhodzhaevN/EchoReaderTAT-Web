// Словарь без интернета: англо-русский словарь Мюллера (dict/en-ru.txt.gz, GPL — см. dict/LICENSE.txt), уровни слов
// и фразовые глаголы (dict/levels.txt, dict/phrasals.tsv — из ContexTAT). Файлы лежат в кэше приложения.
import { kindsOf, lemmas, verbForm } from './lemma.js';
import { Phrasals } from './phrasal.js';

const url = (name) => new URL(`../dict/${name}`, import.meta.url).href;
let text = '';                 // весь словарь одной строкой: поиск делением пополам, без миллиона объектов в памяти
let levels = null;
let loading = null;
export let phrasals = null;

async function unpack(res) {
  // сервер мог распаковать файл сам — смотрим на первые байты, а не на имя
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (bytes[0] !== 0x1f || bytes[1] !== 0x8b) return new TextDecoder().decode(bytes);
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(stream).text();
}

/** Загрузить словарь (один раз). Без него приложение работает: карточка берёт перевод из других источников. */
export function loadDict(fetcher = fetch) {
  if (!loading) {
    loading = (async () => {
      const get = async (name) => { const r = await fetcher(url(name)); if (!r.ok) throw new Error(`${name}: HTTP ${r.status}`); return r; };
      const [d, l, p] = await Promise.all([get('en-ru.txt.gz').then(unpack), get('levels.txt').then((r) => r.text()), get('phrasals.tsv').then((r) => r.text())]);
      useDict(d, l, p);
    })().catch((e) => { loading = null; throw e; });
  }
  return loading;
}
export function useDict(d, l, p) {
  text = `\n${d}`;
  levels = new Map();
  l.split('\n').forEach((row, i) => { for (const w of row.split(' ')) if (w) levels.set(w, i + 1); });
  phrasals = new Phrasals(p.split('\n'));
  cache.clear();
}
export const ready = () => text.length > 1;

const cache = new Map();
/** Строка словаря для точного слова или ''. */
function row(word) {
  if (!ready()) return '';
  if (cache.has(word)) return cache.get(word);
  let lo = 0, hi = text.length - 1, found = '';
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    const a = text.lastIndexOf('\n', mid);
    let b = text.indexOf('\n', a + 1);
    if (b < 0) b = text.length;
    const w = text.slice(a + 1, text.indexOf('\t', a + 1));
    if (w === word) { found = text.slice(a + 1, b); break; }
    if (w < word) lo = b; else hi = a;
    if (hi - lo < 2) break;
  }
  if (cache.size > 4000) cache.clear();
  cache.set(word, found);
  return found;
}
export const hasWord = (w) => !!row(w);

/** Уровень слова A1…C2 по частотности (оценка, а не разметка CEFR); '' — имя, число или редкое слово. */
const ORDER = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];
export function levelOf(word) {
  if (!levels) return '';
  const w = word.toLowerCase().replace(/’/g, "'");
  let best = levels.get(w) || 9;
  for (const b of lemmas(w, (x) => levels.has(x))) best = Math.min(best, levels.get(b) || 9);
  return ORDER[best - 1] || (hasWord(w) || lemmas(w, hasWord).length ? 'C2' : '');
}
export const levelIndex = (l) => ORDER.indexOf(l);
export const LEVELS = ORDER;

function parse(line) {
  const [w, ipa, body] = line.split('\t');
  const out = { w, ipa: ipa === '-' ? '' : ipa, base: '', pos: [] };
  for (const part of (body || '').split(';;')) {
    if (part.startsWith('=')) { out.base = part.slice(1); continue; }
    const i = part.indexOf(':');
    const senses = part.slice(i + 1).split('|').map((s) => { const [g, ...ex] = s.split('~'); return { g, ex: ex.map((e) => e.split(' = ')) }; }).filter((s) => s.g);
    if (senses.length) out.pos.push({ p: part.slice(0, i), s: senses });
  }
  return out;
}

const SHORT = [["n't", 'not'], ["'re", 'are'], ["'ll", 'will'], ["'ve", 'have'], ["'m", 'am'], ["'d", 'had / would']];
/** «we're» → «we are»: чем раскрывается сокращение. */
export function unfold(word) {
  const w = word.toLowerCase().replace(/’/g, "'");
  for (const [tail, full] of SHORT) {
    if (w.endsWith(tail) && w.length > tail.length) return `${({ ca: 'can', wo: 'will', sha: 'shall', ai: 'am / is / are' })[w.slice(0, -tail.length)] || w.slice(0, -tail.length)} ${full}`;
  }
  return '';
}

/** Статья слова. Форма (gave, wandered) приводит к начальной; у «left», «lay», «found» показываются и своя статья, и статья основы. */
export function article(word) {
  const w = word.toLowerCase().replace(/’/g, "'").trim();
  let own = row(w);
  if (!own && w.includes(' ')) own = row(w.replace(/ /g, '-')) || row(w.replace(/ /g, ''));
  const mine = own ? parse(own) : null;
  const bases = [];
  const add = (b) => { if (b && b !== w && !bases.includes(b) && bases.length < 2) bases.push(b); };
  add(mine?.base);
  if (!w.includes(' ')) for (const b of lemmas(w, hasWord)) { if (!mine?.pos.length || !/(?:er|ly|ness|est)$/.test(w)) add(b); }
  const from = [];
  for (const b of bases) {
    let a = row(b) ? parse(row(b)) : null;
    if (a && a.base && !a.pos.length && row(a.base)) a = { ...parse(row(a.base)), w: a.base };       // color → colour
    if (a?.pos.length && !from.some((x) => x.w === a.w)) from.push(a);
  }
  const own2 = mine?.pos || [], based = [];
  for (const a of from) {
    const kinds = kindsOf(w, a.w), fit = a.pos.filter((p) => kinds.some((k) => p.p.startsWith(k)));
    for (const p of fit.length ? fit : a.pos) based.push({ ...p, of: a.w });
  }
  const pos = verbForm(w) ? [...based, ...own2] : [...own2, ...based];
  if (!pos.length) return null;
  // «pulled», «running» — прежде всего глагол
  if (/(?:ed|ing)$/.test(w) && !own2.length) pos.sort((a, b) => (b.p === 'гл.') - (a.p === 'гл.'));
  return { w, ipa: mine?.ipa || '', baseIpa: from[0]?.ipa || '', base: from[0]?.w || '', own: !!own2.length, pos };
}

const NOTE = /[A-Za-z:\d]|\.$|^(?:указывает|переда[её]тся|обозначает|употребляется|служит|выражает|образует|часто исследование)(?:\s|$)|^(?:в|на|с|к|о|у)$/;   // пояснения, а не перевод
/** Короткие переводы по частям речи: [{ pos, terms }] — вид, общий с ответом Google. */
export function entriesOf(a, perPos = 6) {
  if (!a) return [];
  return a.pos.slice(0, 5).map((p) => {
    const terms = [], sense = [];                         // sense — из какого значения слово: «гроб» и «фунтик» у coffin — разные
    for (const [n, s] of p.s.entries()) {
      for (let t of s.g.replace(/\([^)]*\)?/g, ' ').split(/[;,]/)) {
        t = t.replace(/[()"]/g, ' ').replace(/\s+/g, ' ').trim();
        if (t && t.length < 34 && !terms.includes(t) && !NOTE.test(t)) { terms.push(t); sense.push(n); }
        if (terms.length >= perPos * 3) break;
      }
    }
    return { pos: p.p, terms, sense, of: p.of || '' };
  }).filter((x) => x.terms.length);
}

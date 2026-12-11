// Перевод фраз и слов прямо из браузера: Google (gtx) → запасной MyMemory; словарная статья — dictionaryapi.dev.
// Ответы кэшируются в IndexedDB: повторное слово открывается мгновенно и без сети.
import * as db from './db.js';

const GTX = 'https://translate.googleapis.com/translate_a/single';
const MYMEMORY = 'https://api.mymemory.translated.net/get';
const DICT = 'https://api.dictionaryapi.dev/api/v2/entries/en/';

const POS_RU = { noun: 'сущ.', verb: 'гл.', adjective: 'прил.', adverb: 'нареч.', pronoun: 'мест.',
  preposition: 'предл.', conjunction: 'союз', interjection: 'межд.', abbreviation: 'сокр.', phrase: 'фраза',
  article: 'артикль', particle: 'частица', 'auxiliary verb': 'вспом. гл.', prefix: 'приставка', suffix: 'суффикс' };

let googleBlockedUntil = 0;     // после ошибок Google на время уходим на запасной сервис

async function fetchJson(url, timeoutMs = 8000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await fetch(url, { signal: ctl.signal });
    if (!r.ok) {
      const e = new Error(`HTTP ${r.status}`);
      e.status = r.status;
      throw e;
    }
    return await r.json();
  } finally {
    clearTimeout(t);
  }
}

async function cached(key, fn) {
  try {
    const hit = await db.get('cache', key);
    if (hit !== undefined) return hit;
  } catch (_) { /* кэш не обязателен */ }
  const value = await fn();
  try { await db.put('cache', value, key); } catch (_) { /* без кэша тоже работаем */ }
  return value;
}

async function google(text, tl, sl = 'en', dict = false) {
  const p = new URLSearchParams({ client: 'gtx', sl, tl, dj: '1', q: text });
  let url = `${GTX}?${p}&dt=t`;
  if (dict) url += '&dt=bd&dt=rm';
  return fetchJson(url);
}

async function myMemory(text, tl, sl = 'en') {
  const p = new URLSearchParams({ q: text.slice(0, 480), langpair: `${sl}|${tl}` });
  const data = await fetchJson(`${MYMEMORY}?${p}`);
  const t = data?.responseData?.translatedText;
  if (!t || /MYMEMORY WARNING|QUERY LENGTH LIMIT/i.test(t)) throw new Error('MyMemory: нет перевода');
  return t;
}

function googleText(data) {
  return (data.sentences || []).map((s) => s.trans || '').join('').trim();
}

/** Перевод фразы/предложения. */
export async function translateText(text, tl = 'ru') {
  const q = text.trim();
  if (!q) return '';
  return cached(`t|${tl}|${q}`, async () => {
    if (Date.now() > googleBlockedUntil) {
      try {
        const t = googleText(await google(q, tl));
        if (t) return t;
      } catch (e) {
        if (e.status === 429 || e.status >= 500) googleBlockedUntil = Date.now() + 60_000;
      }
    }
    return myMemory(q, tl);
  });
}

/** Карточка слова: перевод, варианты по частям речи, транскрипция, определение и пример. */
export async function lookupWord(word, tl = 'ru') {
  const w = word.trim();
  return cached(`w|${tl}|${w.toLowerCase()}`, async () => {
    const info = { word: w, translation: '', entries: [], ipa: '', definitions: [], audio: '' };
    const jobs = [];
    jobs.push((async () => {
      try {
        if (Date.now() < googleBlockedUntil) throw new Error('пауза');
        const g = await google(w, tl, 'en', true);
        info.translation = googleText(g);
        info.entries = (g.dict || []).map((d) => ({ pos: POS_RU[d.pos] || d.pos, terms: (d.terms || []).slice(0, 6) }));
      } catch (_) {
        info.translation = await myMemory(w, tl).catch(() => '');
      }
    })());
    jobs.push((async () => {
      try {
        const d = await fetchJson(DICT + encodeURIComponent(w.toLowerCase()), 6000);
        const e = Array.isArray(d) ? d[0] : null;
        if (!e) return;
        info.ipa = e.phonetic || (e.phonetics || []).find((p) => p.text)?.text || '';
        info.audio = (e.phonetics || []).find((p) => p.audio)?.audio || '';
        for (const m of e.meanings || []) {
          const def = (m.definitions || [])[0];
          if (def) info.definitions.push({ pos: POS_RU[m.partOfSpeech] || m.partOfSpeech, text: def.definition, example: def.example || '' });
          if (info.definitions.length >= 3) break;
        }
      } catch (_) { /* у редких слов статьи нет — это нормально */ }
    })());
    await Promise.all(jobs);
    if (!info.translation && !info.entries.length) throw new Error('Нет связи с переводчиком');
    return info;
  });
}

export const LANGS = { ru: 'Русский', uk: 'Українська', kk: 'Қазақша', uz: 'Oʻzbekcha', tr: 'Türkçe', de: 'Deutsch', es: 'Español' };

// Копия данных: слова с прогрессом, места в книгах, статистика, настройки. Сами книги в копию не входят — их файлы остаются у человека.
import * as db from './db.js';
import * as lexicon from './lexicon.js';
import * as stats from './stats.js';
import * as sync from './sync.js';
import { applyLook, saveSettings, settings } from './settings.js';

const FORMAT = 'echoreader-backup';
export const placeKey = (title) => title.toLowerCase().replace(/\s+/g, ' ').trim();

/** Места и закладки всех книг: по названию, чтобы они нашлись после повторного добавления файла. */
async function places() {
  const out = (await db.get('meta', 'places')) || {};
  for (const b of await db.listBooks()) {
    if (!b.opened && !b.marks?.length) continue;
    const t = await db.getBookText(b.id), at = b.pos || { p: 0, s: 0 };
    const text = (x) => t?.paras[x.p]?.s[x.s] || '';
    out[placeKey(b.title)] = { pct: b.pct || 0, pos: at, text: text(at), where: b.where || '', opened: b.opened, marks: (b.marks || []).map((m) => ({ ...m, text: text(m) })) };
  }
  return out;
}

export async function makeBackup() {
  await lexicon.load();
  await db.put('meta', Date.now(), 'backupAt');
  return JSON.stringify({ format: FORMAT, v: 1, at: new Date().toISOString(), words: lexicon.state(), places: await places(), days: await stats.dump(), settings });
}

export async function restoreBackup(text) {
  let b;
  try { b = JSON.parse(text); } catch (_) { throw new Error('файл повреждён'); }
  if (b?.format !== FORMAT) throw new Error('это не копия EchoReader');
  await lexicon.load();
  const before = lexicon.all().length;
  await lexicon.apply(sync.merge(lexicon.state(), b.words));
  await stats.restore(b.days);
  await db.put('meta', { ...((await db.get('meta', 'places')) || {}), ...b.places }, 'places');
  let books = 0;
  for (const m of await db.listBooks()) if (await applyPlace(m)) { await db.put('books', m); books += 1; }
  const keep = { engine: settings.engine, sysVoice: settings.sysVoice };                  // голоса у каждого устройства свои
  saveSettings({ ...b.settings, ...keep });
  applyLook();
  return { words: lexicon.all().length - before, books };
}

/** Поставить книгу на место из копии, если здесь её ещё не читали. */
export async function applyPlace(meta, paras = null) {
  const x = ((await db.get('meta', 'places')) || {})[placeKey(meta.title)];
  if (!x || (meta.pct || 0) >= x.pct) return false;
  const list = paras || (await db.getBookText(meta.id))?.paras;
  if (!list) return false;
  const guess = Math.round((x.pct / 100) * (list.length - 1));
  const find = (at) => {
    let best = null, d = Infinity;
    if (at.text) list.forEach((p, i) => p.s.forEach((s, j) => { if (s === at.text && Math.abs(i - guess) < d) { best = { p: i, s: j }; d = Math.abs(i - guess); } }));
    return best;
  };
  meta.pos = find(x) || { p: guess, s: 0 };
  meta.pct = x.pct; meta.where = x.where; meta.opened = x.opened || meta.opened;
  meta.marks = [...(meta.marks || []), ...x.marks.map((m) => { const at = find({ text: m.text }); return at && { ...at, t: m.t, at: m.at }; }).filter(Boolean)];
  return true;
}

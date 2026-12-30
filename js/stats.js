// Сколько прочитано по дням: { '2026-12-30': { s: секунды, w: слова, r: ответы в повторении, n: новых слов } }.
import * as db from './db.js';

let days = null, dirty = 0;
export const dayKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
async function load() { days ||= (await db.get('meta', 'days').catch(() => null)) || {}; return days; }

export async function add(what, n) {
  if (!n) return;
  await load();
  const d = (days[dayKey()] ||= { s: 0, w: 0, r: 0, n: 0 });
  d[what] = (d[what] || 0) + n;
  dirty += 1;
  if (dirty >= 4) await flush();
}
export async function flush() { if (days && dirty) { dirty = 0; await db.put('meta', days, 'days').catch(() => {}); } }
export async function today() { return (await load())[dayKey()] || { s: 0, w: 0, r: 0, n: 0 }; }
/** Последние 7 дней, сегодня — последним: [{ key, label, min }]. */
export async function week() {
  await load();
  const out = [];
  for (let i = 6; i >= 0; i--) { const d = new Date(); d.setDate(d.getDate() - i); out.push({ key: dayKey(d), label: 'ВсПнВтСрЧтПтСб'.slice(d.getDay() * 2, d.getDay() * 2 + 2), min: Math.round((days[dayKey(d)]?.s || 0) / 60) }); }
  return out;
}
export async function total() { return Object.values(await load()).reduce((a, d) => ({ s: a.s + (d.s || 0), w: a.w + (d.w || 0) }), { s: 0, w: 0 }); }
export async function dump() { return load(); }
export async function restore(other) {
  await load();
  for (const [k, d] of Object.entries(other || {})) { const m = (days[k] ||= { s: 0, w: 0, r: 0, n: 0 }); for (const f of ['s', 'w', 'r', 'n']) m[f] = Math.max(m[f] || 0, d[f] || 0); }
  dirty = 1;
  await flush();
}

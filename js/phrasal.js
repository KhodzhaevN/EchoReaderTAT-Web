// Фразовые глаголы: найти в тексте (gave up, pick it up, run out of) и сказать, что глагол значит здесь.
// Правила и список — те же, что в ContexTAT (contextat/phrasal.py, core/Phrasals.kt); проверяются общими примерами.
import { wordsOf } from './text.js';

const GAP = 3;
const BREAK = /[.!?;:,—–"“”«»()/]/;
const HER = new Set(['hand', 'hands', 'head', 'work', 'deal']);

export class Phrasals {
  constructor(lines) {
    this.senses = new Map();
    this.byForm = new Map();
    this.sets = {};
    for (const line of lines) {
      const p = line.split('\t');
      if (p.length === 2 && p[0].startsWith('@')) { this.sets[p[0].slice(1)] = new Set(p[1].trim().split(' ')); continue; }
      if (p.length < 4) continue;
      const e = { key: p[0], flags: p[1], rest: p[0].split(' ').slice(1) };
      this.senses.set(e.key, p[3].trim().split(';;').map((s) => { const [ru, stems = '', cues = ''] = s.split('|'); return { ru, stems: parts(stems), cues: parts(cues) }; }));
      for (const f of p[2].split(' ')) { if (!this.byForm.has(f)) this.byForm.set(f, []); this.byForm.get(f).push(e); }
    }
    for (const l of this.byForm.values()) l.sort((a, b) => b.rest.length - a.rest.length);   // «run out of» раньше «run out»
  }

  in(set, w) { return !!this.sets[set]?.has(w); }

  words(text) {
    const w = [], b = [];
    let pos = 0;
    for (const x of wordsOf(text)) {
      b.push(BREAK.test(text.slice(pos, x.a)));
      w.push(x.w.toLowerCase().replace(/’/g, "'"));
      pos = x.b;
    }
    return { w, b };
  }

  /** «a step back», «my hand out»: слово после the/my — существительное, а не глагол. */
  noun(t, i) {
    if (i === 0 || t.b[i]) return false;
    const before = t.w[i - 1], w = t.w[i];
    return w === 'back' ? !this.in('BEFORE_BACK', before) : this.in('BEFORE_NOUN', before) || (before === 'her' && HER.has(w));
  }

  match(e, i, t, gap) {
    const { w, b } = t, n = w.length, first = e.rest[0];
    let j = -1;
    if (!gap) { if (i + 1 < n && w[i + 1] === first && !b[i + 1]) j = i + 1; }
    else if (e.flags.includes('s')) {
      for (let k = i + 2; k < Math.min(n, i + 2 + GAP); k++) {
        if (b[k] || this.in('GAP_STOP', w[k - 1])) break;
        if (w[k] === first) { j = k; break; }
      }
    }
    if (j < 0) return null;
    const idx = [i, j];
    for (let k = 1; k < e.rest.length; k++) { const p = j + k; if (p >= n || w[p] !== e.rest[k] || b[p]) return null; idx.push(p); }
    const last = idx[idx.length - 1];
    const next = last + 1 < n && !b[last + 1] ? w[last + 1] : null;
    if (next !== null && ((e.flags.includes('o') && !this.in('NOT_OBJECT', next)) || (e.flags.includes('n') && !gap && this.in('NOUN_START', next)))) return null;
    if (gap) {
      // «take part in the game», «put it on the table»: дальше идёт место, значит, это предлог
      if (e.rest.length === 1 && next !== null && this.in('PLACE', first)
        && (this.in('NOUN_START', next) || ((first === 'in' || first === 'on') && !this.in('NOT_OBJECT', next)))) return null;
      // «make me come up»: частица принадлежит глаголу, который ближе к ней
      for (let m = i + 1; m < j; m++) if (this.byForm.has(w[m]) && this.at(m, t)?.words.includes(j)) return null;
    }
    if (e.flags.includes('a') && next === 'at') return null;
    if (e.flags.includes('t') && next !== null && !this.in('NOUN_START', next) && !next.endsWith('ing')) return null;
    return idx;
  }

  at(i, t) {
    if (this.noun(t, i)) return null;
    const all = this.byForm.get(t.w[i]);
    if (!all) return null;
    for (const gap of [false, true]) for (const e of all) { const m = this.match(e, i, t, gap); if (m) return { key: e.key, words: m }; }
    return null;
  }

  /** Глаголы по порядку: какой и номера слов, из которых он состоит. */
  groups(text) {
    const t = this.words(text), taken = new Set(), out = [];
    for (let i = 0; i < t.w.length; i++) {
      if (taken.has(i)) continue;
      const g = this.at(i, t);
      if (g) { g.words.forEach((x) => taken.add(x)); out.push(g); }
    }
    return out;
  }

  /** Значения глагола: первым — то, что подходит этой фразе (подсказывают её перевод и слова рядом). */
  ordered(text, g, translation = '') {
    const options = this.senses.get(g.key) || [];
    if (options.length <= 1) return options.map((o) => o.ru);
    const t = this.words(text), near = new Set(t.w);
    const after = g.words[g.words.length - 1] + 1;
    const obj = g.words[1] > g.words[0] + 1 || (after < t.w.length && !t.b[after] && !this.in('NOT_OBJECT', t.w[after]));
    const ru = translation.toLowerCase().match(/[а-яё]+/g) || [];
    let best = options[0].ru, top = 0;
    for (const o of options) {
      let score = o.stems.some((s) => ru.some((x) => x.startsWith(s))) ? 10 : 0;
      for (const c of o.cues) { if (c === '+obj' || c === '-obj') { if (obj === (c === '+obj')) score += 1; } else if (near.has(c)) score += 2; }
      if (score > top) { best = o.ru; top = score; }
    }
    return [best, ...options.map((o) => o.ru).filter((x) => x !== best)];
  }

  /** Слово номер i — часть фразового глагола? */
  around(text, i) { return this.groups(text).find((g) => g.words.includes(i)) || null; }
}
const parts = (s) => s.trim().split(' ').filter(Boolean);

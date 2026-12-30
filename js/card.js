// Карточка слова и фразы. Словарь в телефоне отвечает сразу, сеть дополняет: значение в этой фразе, определение, запись диктора.
import * as dict from './dict.js';
import * as lexicon from './lexicon.js';
import { settings } from './settings.js';
import { wordsOf } from './text.js';
import { SOURCES, bestOf, inContext, translateText, wordOffline, wordOnline } from './translate.js';
import { canOffer, getTranslator } from './phone-translator.js';
import { say } from './voice.js';
import { $, esc, icon, openSheet, toast } from './ui.js';


/** ctx: { sentence, index, book, marked, mark, play, close } — index: номер слова или −1 (вся фраза). */
export function openCard(ctx, close = ctx.close) {
  const { sentence } = ctx, tl = settings.tl, words = wordsOf(sentence);
  let sel = null, trans = null, here = '', online = null, seq = 0;
  let at = 0;
  const html = words.map((w, i) => { const t = `${esc(sentence.slice(at, w.a))}<span class="w" data-i="${i}" role="button" tabindex="0">${esc(w.w)}</span>`; at = w.b; return t; }).join('') + esc(sentence.slice(at));
  const s = openSheet(`<section class="wcard" id="wc" hidden></section>
    <section class="phrase"><p class="ptext" lang="en">${html}</p><p class="ptr" id="ptr" lang="${tl}"><span class="wait"></span></p>
      <div class="tools"><button class="btn small" data-a="play">${icon('play')}Читать отсюда</button><span></span>
        <button class="icon-btn" data-a="sayp" aria-label="Произнести фразу">${icon('speaker')}</button>
        <button class="icon-btn" data-a="mark" aria-label="Закладка">${icon(ctx.marked?.() ? 'markFill' : 'mark')}</button>
        <button class="icon-btn" data-a="copy" aria-label="Копировать фразу">${icon('copy')}</button></div>
      <p class="hint" id="hint"></p></section>
    <div id="more"></div>`, { label: ctx.index >= 0 ? `Слово: ${words[ctx.index]?.w}` : 'Фраза', close });

  const spans = [...s.querySelectorAll('.w')];
  const surface = () => { const w = sel.words, a = words[w[0]].a, b = words[w[w.length - 1]].b; return w[w.length - 1] - w[0] + 1 === w.length ? sentence.slice(a, b) : w.map((i) => words[i].w).join(' … '); };
  const solid = () => sel.words[sel.words.length - 1] - sel.words[0] + 1 === sel.words.length;

  function pick(i, exact = false) {
    const w = sel?.words, lo = w && w[0], hi = w && w[w.length - 1];
    if (!exact && w && !w.includes(i) && i >= lo - 2 && i <= hi + 2) {                        // соседнее слово — добавить к выделению
      const a = Math.min(lo, i), b = Math.max(hi, i);
      sel = { words: Array.from({ length: b - a + 1 }, (_, k) => a + k) };
    } else if (exact || (w && w.length > 1 && w.includes(i))) sel = { words: [i] };
    else { const g = tl === 'ru' ? dict.phrasals?.around(sentence, i) : null; sel = g ? { words: g.words, key: g.key, tap: i } : { words: [i] }; }
    here = ''; online = null;
    spans.forEach((x, k) => x.classList.toggle('on', sel.words.includes(k)));
    draw();
    fetchMore();
  }

  /** Всё, что известно о выделенном сейчас. */
  function facts() {
    const one = sel.words.length === 1, i = sel.words[0], raw = surface();
    if (sel.key) {
      const senses = dict.phrasals.ordered(sentence, sel, trans?.t || '');
      return { title: sel.key, term: sel.key, note: `фразовый глагол${raw.toLowerCase() === sel.key ? '' : `, в тексте «${raw}»`}`, main: senses[0], entries: senses.length > 1 ? [{ pos: '', terms: senses.slice(1) }] : [], pos: 'фраз. гл.', tr: senses.slice(0, 3).join(', '), ipa: '', level: '' };
    }
    if (!one) {
      const o = wordOffline(raw.toLowerCase(), sentence, -1, trans?.t || '', tl);                // составное слово может быть в словаре
      return { title: raw, term: raw.toLowerCase(), note: '', main: here || online?.translation || '', entries: o.entries, article: o.article, pos: o.entries[0]?.pos || 'фраза', tr: here || o.entries[0]?.terms.slice(0, 3).join(', ') || online?.translation || '', ipa: '', level: '' };
    }
    const w = words[i].w, o = wordOffline(w, sentence, i, trans?.t || '', tl), a = o.article;
    const entries = o.entries.length ? o.entries : online?.entries || [];
    const best = bestOf(entries, trans?.t || '');
    const base = best.of || (a?.own ? '' : a?.base) || '';
    const name = !a && i > 0 && /^[A-Z]/.test(w);
    const note = [o.full && `это ${o.full}`, base && base !== w.toLowerCase() && !o.full && `форма слова ${base}`].filter(Boolean).join(', ');
    return { title: w, term: base || (name ? w : w.toLowerCase()), note, main: here || best.hit || '', hit: best.hit, entries, article: a, pos: best.pos || online?.definitions[0]?.pos || '',
      tr: best.tr || here || online?.translation || '', ipa: (base ? a?.baseIpa : a?.ipa) || online?.ipa || '', shown: a?.ipa || (base ? a?.baseIpa : '') || online?.ipa || '', level: o.level };
  }

  function draw() {
    const box = $('#wc', s), f = facts(), saved = lexicon.find(f.term), known = !saved && lexicon.isKnown(f.term);
    const line = (e) => `<div>${e.pos ? `<i>${esc(e.pos)}</i>` : ''}${e.terms.slice(0, 6).map((t) => (t === f.hit ? `<b>${esc(t)}</b>` : esc(t))).join(', ')}${e.of && e.of !== f.term ? ` <i>(${esc(e.of)})</i>` : ''}</div>`;
    box.hidden = false;
    s.setAttribute('aria-label', `Слово: ${f.title}`);
    box.innerHTML = `<h2 class="word"><span lang="en">${esc(f.title)}</span><button class="icon-btn" data-a="say" aria-label="Произнести">${icon('speaker')}</button>${f.level ? `<em class="lvl l${dict.levelIndex(f.level)}" title="Уровень слова по частоте">${f.level}</em>` : ''}</h2>
      <p class="ipa">${[f.shown || f.ipa ? `<span lang="en">[${esc((f.shown || f.ipa).replace(/^[/[]|[/\]]$/g, ''))}]</span>` : '', esc(f.note)].filter(Boolean).join(' ') || '&nbsp;'}</p>
      <p class="here">${f.main ? esc(f.main) : pending ? '<span class="wait"></span>' : f.entries.length ? esc(f.entries[0].terms[0]) : '<span class="none">Перевод не нашёлся</span>'}</p>
      <div class="entries">${f.entries.slice(0, 4).map(line).join('')}</div>
      ${sel.key ? `<button class="link" data-a="only">Показать только «${esc(words[sel.tap ?? sel.words[0]].w)}»</button>` : ''}
      <div class="actions"><button class="btn ${saved ? 'done' : 'primary'}" data-a="save" aria-pressed="${!!saved}">${icon(saved ? 'check' : 'star')}${saved ? 'В словарике' : 'В словарик'}</button>
        ${saved || sel.words.length > 1 ? '' : `<button class="btn ${known ? 'done' : ''}" data-a="know" aria-pressed="${known}">${icon('check')}${known ? 'Знаю' : 'Уже знаю'}</button>`}</div>`;
    $('#hint', s).textContent = words.length > 1 ? 'Нажмите соседнее слово, чтобы перевести их вместе.' : '';
    more(f);
  }

  function more(f) {
    const box = $('#more', s), open = $('details', box)?.open, a = f.article;
    const full = a && a.pos.some((p) => p.s.some((x) => x.ex.length) || p.s.length > 1) ? `<details${open ? ' open' : ''}><summary>Все значения и примеры</summary><div class="full">${a.pos.map((p) => `<p><i>${esc(p.p)}</i>${p.of ? ` <b lang="en">${esc(p.of)}</b>` : ''}</p><ol>${p.s.map((x) => `<li>${esc(x.g)}${x.ex.map(([en, ru]) => `<span><q lang="en">${esc(en)}</q> ${esc(ru || '')}</span>`).join('')}</li>`).join('')}</ol>`).join('')}<small>Англо-русский словарь В. К. Мюллера</small></div></details>` : '';
    const defs = online?.definitions?.length ? `<div class="defs" lang="en">${online.definitions.map((d) => `<div><i lang="ru">${esc(d.pos)}</i> ${esc(d.text)}${d.example ? `<q>${esc(d.example)}</q>` : ''}</div>`).join('')}</div>` : '';
    box.innerHTML = defs + full;
  }

  let pending = false;
  async function fetchMore() {
    const me = ++seq, live = () => me === seq && s.isConnected && !s.hidden && $('#wc', s);
    pending = true;
    draw();
    const jobs = [];
    if (!sel.key && solid()) jobs.push(inContext(sentence, words[sel.words[0]].a, words[sel.words[sel.words.length - 1]].b, tl).then((t) => { if (live() && t) { here = t; draw(); } }));
    const f = facts();
    if (sel.words.length > 1 && !sel.key) jobs.push(translateText(surface(), tl).then(({ t }) => { if (live() && !here) { here = t; draw(); } }).catch(() => {}));
    else jobs.push(wordOnline(f.term, tl).then((o) => { if (live()) { online = o; if (!here && !f.entries.length && o.translation) here = o.translation; draw(); } }));
    await Promise.allSettled(jobs);
    if (live()) { pending = false; draw(); }
  }

  translateText(sentence, tl).then((r) => {
    trans = r;
    const p = $('#ptr', s);
    if (!p || p.closest('[hidden]')) return;
    p.textContent = r.t;
    if (r.src === 'mymemory') p.insertAdjacentHTML('beforeend', `<small>${SOURCES.mymemory}</small>`);
    if (sel) draw();
  }).catch(() => { const p = $('#ptr', s); if (p) p.innerHTML = `<span class="none">${navigator.onLine ? 'Переводчики в сети сейчас не отвечают' : 'Нет интернета'}.</span>`;
    canOffer(tl).then((yes) => {
      if (!yes || !p.isConnected) return;
      p.insertAdjacentHTML('beforeend', '<button class="link" data-a="getmt">Скачать переводчик в телефон, 25 МБ</button>');
      $('[data-a=getmt]', p).onclick = async () => { p.innerHTML = '<span class="none"></span>'; const out = $('.none', p); if ((await getTranslator((t) => { out.textContent = t; })) && p.isConnected) openCard({ ...ctx, index: sel?.words[0] ?? ctx.index, close: null }, ctx.close); };
    });
  });

  const save = async () => {
    const f = facts(), old = lexicon.find(f.term);
    if (old) { const undo = await lexicon.remove(old); draw(); toast(`Удалено: ${old.term}`, 4000, { label: 'Вернуть', run: async () => { await undo(); if ($('#wc', s)) draw(); } }); return; }
    if (!f.tr) { toast('Перевода пока нет. Подождите секунду или проверьте интернет', 3000); return; }
    await lexicon.save({ term: f.term, translation: f.tr, ipa: f.ipa, pos: f.pos, definition: online?.definitions[0]?.text || '', audio: online?.audio || '', context: sentence, context_tr: trans?.t || '', book: ctx.book?.title || '', bookId: ctx.book?.id || '' });
    draw();
  };
  s.onclick = async (e) => {
    const w = e.target.closest('.w'), a = e.target.closest('[data-a]')?.dataset.a;
    if (w) { pick(+w.dataset.i); return; }
    if (a === 'only') pick(sel.tap ?? sel.words[0], true);
    if (a === 'say') { const f = facts(); say(f.title, sel.words.length === 1 && f.title.toLowerCase() === f.term ? online?.audio : ''); }
    if (a === 'sayp') say(sentence);
    if (a === 'play') ctx.play?.();
    if (a === 'mark') { ctx.mark?.(); e.target.closest('button').innerHTML = icon(ctx.marked?.() ? 'markFill' : 'mark'); }
    if (a === 'copy') { try { await navigator.clipboard.writeText(sentence); toast('Фраза скопирована', 1400); } catch (_) { toast('Скопировать не получилось', 2000); } }
    if (a === 'save') save();
    if (a === 'know') { const f = facts(), k = lexicon.isKnown(f.term); await lexicon.setKnown(f.term, !k); draw(); if (!k) toast('Больше не буду отмечать это слово как трудное', 2000); }
  };
  s.onkeydown = (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target.classList.contains('w')) { e.preventDefault(); pick(+e.target.dataset.i); } };
  if (ctx.index >= 0) pick(ctx.index); else $('#hint', s).textContent = 'Нажмите слово, чтобы узнать его значение.';
  return s;
}

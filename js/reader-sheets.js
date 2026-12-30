// Листы читалки: содержание, поиск, закладки, слова главы, вид текста, голос.
import * as dict from './dict.js';
import * as lexicon from './lexicon.js';
import * as mt from './mt.js';
import { baseOf } from './lemma.js';
import { MODES, saveSettings, settings } from './settings.js';
import { readable, spoken, wordsOf } from './text.js';
import { bestOf, cachedText, translateAhead, translateText } from './translate.js';
import { SystemVoice } from './tts.js';
import { say } from './voice.js';
import { $, $$, closeSheet, count, esc, icon, openSheet, toast } from './ui.js';

export const seg = (name, options, value, label) => `<div class="seg" role="group" aria-label="${esc(label)}" data-seg="${name}">${options.map(([v, l]) => `<button data-v="${v}" aria-pressed="${String(value) === String(v)}">${l}</button>`).join('')}</div>`;
/** Нажатие в группе кнопок: отметить и сообщить значение. */
export function onSeg(root, run) {
  $$('[data-seg]', root).forEach((g) => g.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    $$('button', g).forEach((x) => x.setAttribute('aria-pressed', x === b));
    run(g.dataset.seg, b.dataset.v);
  }));
}

// ---------- содержание, поиск, закладки ----------
let lastQuery = '';
export function contentsSheet(r, tab = 'toc') {
  const s = openSheet(`${seg('tab', [['toc', 'Главы'], ['find', 'Поиск'], ['marks', 'Закладки']], tab, 'Раздел')}<div id="pane"></div>`, { label: 'Содержание', tall: true });
  const draw = (t) => ({ toc: tocPane, find: findPane, marks: marksPane })[t](r, $('#pane', s), s);
  onSeg(s, (_, v) => draw(v));
  draw(tab);
}
const go = (r, p, s = 0) => { closeSheet(); r.goto(p, s); };

function tocPane(r, box, s) {
  const cur = r.chapter(), depth = [...new Set(r.toc.map((x) => x.l))].sort((a, b) => a - b);
  if (depth.length > 1 && r.toc.filter((x) => x.l === depth[0]).length === 1) depth.shift();        // единственный верхний пункт — название книги, а не раздел
  box.innerHTML = `<label class="slide"><span>Место в книге</span><input type="range" min="0" max="1000" value="${Math.round(r.pct() * 10)}" id="seek" aria-label="Место в книге, проценты"><output id="seekv">${Math.floor(r.pct())} %</output></label>
    <div class="menu two"><button data-a="words">${icon('words')}Слова главы</button><button data-a="ahead">${icon('translate')}<span id="ahead">Перевести главу заранее</span></button></div>
    ${r.toc.length > 1 ? `<ol class="toc">${r.toc.map((x, i) => `<li><button data-i="${i}" class="l${Math.min(2, Math.max(0, depth.indexOf(x.l)))}"${i === cur ? ' aria-current="true"' : ''}><span>${esc(x.t)}</span><i>${Math.floor(r.pct({ p: x.p, s: 0 }))}</i></button></li>`).join('')}</ol>` : '<p class="lead">В этой книге нет разбивки на главы. Двигайтесь ползунком или поиском.</p>'}`;
  const seek = $('#seek', box);
  seek.oninput = () => { const at = r.posAt(seek.value / 10); $('#seekv', box).textContent = `${Math.floor(seek.value / 10)} %`; const c = r.chapterName(at.p); if (c) seek.setAttribute('aria-valuetext', c); };
  seek.onchange = () => { const at = r.posAt(seek.value / 10); go(r, at.p, at.s); };
  $('[data-a=words]', box).onclick = () => wordsSheet(r);
  $('[data-a=ahead]', box).onclick = () => aheadChapter(r, $('#ahead', box));
  $('.toc', box)?.addEventListener('click', (e) => { const b = e.target.closest('[data-i]'); if (b) go(r, r.toc[+b.dataset.i].p); });
  const on = $('[aria-current]', box);
  if (on) s.scrollTop = Math.max(0, on.offsetTop - s.clientHeight * 0.4);
}

/** Абзацы текущей главы; если глав нет — ближайшие страницы. */
function range(r, limit = 60000) {
  const i = r.chapter(), from = i < 0 ? r.pos.p : r.toc[i].p;
  let to = i < 0 ? r.paras.length : r.chapterEnd(i);
  while (to > from + 1 && r.cum[to] - r.cum[from] > limit) to -= Math.max(1, Math.round((to - from) / 12));
  return [from, to];
}
let running = null;
async function aheadChapter(r, out) {
  if (running) { running.stop = true; return; }
  const [a, b] = range(r), texts = [];
  for (let p = a; p < b; p++) if (readable(r.paras[p])) for (const x of r.paras[p].s) if (spoken(x)) texts.push(x);
  const job = (running = { stop: false });
  let all = texts.length;
  const done = await translateAhead(texts, settings.tl, { stop: () => job.stop, onProgress: (n, total) => { all = total; if (out.isConnected) out.textContent = `Готово ${n} из ${total}, остановить`; } }).catch(() => 0);
  running = null;
  if (out.isConnected) out.textContent = done >= all ? 'Глава переведена' : job.stop ? 'Перевести главу заранее' : `Переведено ${done} из ${all}`;
  if (done < all && !job.stop) toast((await mt.ready()) ? 'Переводчик остановился, попробуйте ещё раз' : 'Google пока не отвечает. Скачайте переводчик в настройках: он работает без интернета', 6000);
}

function findPane(r, box) {
  box.innerHTML = `<label class="input"><span class="hide">Поиск в книге</span><input type="search" id="fq" placeholder="Слово или фраза из книги" value="${esc(lastQuery)}" autocomplete="off" autocapitalize="off" autocorrect="off" enterkeyhint="search"></label><p class="lead" id="fn"></p><div class="found" id="fl"></div>`;
  const q = $('#fq', box);
  const run = () => {
    lastQuery = q.value;
    const t = q.value.trim().toLowerCase().replace(/[’]/g, "'");
    const list = $('#fl', box), note = $('#fn', box);
    if (t.length < 2) { list.innerHTML = ''; note.textContent = ''; return; }
    const hits = [];
    let n = 0;
    for (let p = 0; p < r.paras.length; p++) {
      const P = r.paras[p];
      if (P.sep || P.img !== undefined) continue;
      for (let j = 0; j < P.s.length; j++) {
        const at = P.s[j].toLowerCase().replace(/[’]/g, "'").indexOf(t);
        if (at >= 0) { n += 1; if (hits.length < 200) hits.push({ p, j, at }); }
      }
    }
    note.textContent = n ? `${count(n, 'место', 'места', 'мест')}${n > hits.length ? `, показаны первые ${hits.length}` : ''}` : 'Ничего не нашлось';
    list.innerHTML = hits.map(({ p, j, at }) => { const x = r.paras[p].s[j], a = Math.max(0, at - 46); return `<button data-p="${p}" data-s="${j}"><span lang="en">${a ? '…' : ''}${esc(x.slice(a, at))}<mark>${esc(x.slice(at, at + t.length))}</mark>${esc(x.slice(at + t.length, at + t.length + 80))}</span><i>${Math.floor(r.pct({ p, s: j }))} %${r.chapterName(p) ? `, ${esc(r.chapterName(p).slice(0, 40))}` : ''}</i></button>`; }).join('');
  };
  let t = 0;
  q.oninput = () => { clearTimeout(t); t = setTimeout(run, 180); };
  $('#fl', box).onclick = (e) => { const b = e.target.closest('[data-p]'); if (b) go(r, +b.dataset.p, +b.dataset.s); };
  run();
  q.focus();
}

function marksPane(r, box) {
  const m = r.meta.marks || [];
  box.innerHTML = m.length ? `<div class="found">${m.map((x) => `<button data-p="${x.p}" data-s="${x.s}"><span lang="en">${esc(x.t)}</span><i>${Math.floor(r.pct(x))} %${r.chapterName(x.p) ? `, ${esc(r.chapterName(x.p).slice(0, 40))}` : ''}</i></button>`).join('')}</div>`
    : '<p class="lead">Закладок пока нет. Задержите палец на фразе и выберите «Закладка».</p>';
  box.onclick = (e) => { const b = e.target.closest('[data-p]'); if (b) go(r, +b.dataset.p, +b.dataset.s); };
}

// ---------- слова главы ----------
/** Слова труднее своего уровня, которые встретятся в главе: чаще всего — первыми. */
export function hardWords(r, max = 40) {
  const [a, b] = range(r, 120000), own = dict.levelIndex(settings.level), seen = new Map();
  for (let p = a; p < b; p++) {
    if (!readable(r.paras[p])) continue;
    r.paras[p].s.forEach((s, j) => wordsOf(s).forEach(({ w }, k) => {
      if (k && /^[A-Z]/.test(w)) return;
      const low = w.toLowerCase().replace(/’/g, "'");
      let x = seen.get(low);
      if (x === undefined) {
        const base = baseOf(low, dict.hasWord), l = dict.levelIndex(dict.levelOf(low));
        const ok = low.length > 2 && l > own && !low.includes("'") && dict.hasWord(base) && !lexicon.isKnown(low) && !lexicon.find(low);
        x = ok ? seen.get(`=${base}`) || { base, l, n: 0, p, j, w } : null;
        if (ok) seen.set(`=${base}`, x);
        seen.set(low, x);
      }
      if (x) x.n += 1;
    }));
  }
  return [...new Set([...seen.values()].filter(Boolean))].sort((x, y) => y.n - x.n || x.l - y.l).slice(0, max);
}
function wordsSheet(r) {
  if (!dict.ready()) { toast('Словарь ещё загружается'); return; }
  const list = hardWords(r), name = r.chapterName();
  const s = openSheet(`<h2>Слова главы</h2><p class="lead">${list.length ? `${name ? `«${esc(name)}». ` : ''}Труднее уровня ${settings.level}, частые — первыми. Плюс — в словарик, галочка — уже знаю.` : `В этой главе нет незнакомых слов выше уровня ${settings.level}.`}</p>
    <div class="cwords">${list.map((x, i) => {
      const art = dict.article(x.base), e = dict.entriesOf(dict.article(x.w) || art);      // «locked» — глагол, «wolves» — существительное
      x.e = e; x.ipa = art?.ipa || '';
      return `<div class="cw" data-i="${i}"><button class="cwt" aria-label="${esc(x.base)}: пример из главы"><b lang="en">${esc(x.base)}</b><i>${dict.LEVELS[x.l]}${x.n > 1 ? `, ${count(x.n, 'раз', 'раза', 'раз')}` : ''}</i><span>${esc(bestOf(e).tr)}</span></button>
        <button class="icon-btn" data-a="add" aria-label="В словарик: ${esc(x.base)}">${icon('plus')}</button><button class="icon-btn" data-a="know" aria-label="Уже знаю: ${esc(x.base)}">${icon('check')}</button></div>`;
    }).join('')}</div>`, { label: 'Слова главы', tall: true, close: null });
  // значение по фразе из главы: vessel здесь — «судно», а не «сосуд»
  const refine = async (x, i) => {
    const hit = await cachedText(r.paras[x.p].s[x.j], settings.tl), row = $(`.cw[data-i="${i}"] .cwt span`, s);
    if (hit && row) row.textContent = bestOf(x.e, hit.t).tr || row.textContent;
  };
  translateAhead(list.map((x) => r.paras[x.p].s[x.j]), settings.tl, { stop: () => !$('.cwords', s), onProgress: () => list.forEach(refine) }).catch(() => {});
  $('.cwords', s).onclick = async (e) => {
    const row = e.target.closest('.cw');
    if (!row) return;
    const x = list[+row.dataset.i], sentence = r.paras[x.p].s[x.j], a = e.target.closest('[data-a]')?.dataset.a;
    if (a === 'know') { await lexicon.setKnown(x.base); row.classList.add('gone'); setTimeout(() => row.remove(), 180); return; }
    if (a === 'add') {
      const b = e.target.closest('button');
      if (b.classList.contains('on')) return;
      b.classList.add('on'); b.innerHTML = icon('check');
      const first = bestOf(x.e), v = await lexicon.save({ term: x.base, translation: first.tr, pos: first.pos, ipa: x.ipa, context: sentence, book: r.meta.title, bookId: r.meta.id });
      translateText(sentence, settings.tl).then(({ t }) => { const b = bestOf(x.e, t); return lexicon.update(v, { context_tr: t, translation: b.tr, pos: b.pos }); }).catch(() => {});
      return;
    }
    say(x.base);
    if ($('.ex', row)) { $('.ex', row).remove(); return; }
    row.insertAdjacentHTML('beforeend', `<p class="ex"><span lang="en">${esc(sentence)}</span><em></em></p>`);
    translateText(sentence, settings.tl).then(({ t }) => { const em = $('.ex em', row); if (em) em.textContent = t; }).catch(() => {});
  };
}

// ---------- вид ----------
export function lookSheet(r) {
  const s = openSheet(`<h2>Вид текста</h2>
    <div class="themes" role="group" aria-label="Тема">${[['auto', 'Как в iOS'], ['light', 'Светлая'], ['sepia', 'Сепия'], ['dark', 'Тёмная']].map(([v, l]) => `<button data-theme-v="${v}" aria-pressed="${settings.theme === v}"><i class="sw ${v}">Aa</i>${l}</button>`).join('')}</div>
    <div class="line"><span>Размер</span><div class="stepper"><button data-size="-1" aria-label="Мельче">А−</button><output id="fs">${settings.font}</output><button data-size="1" aria-label="Крупнее">А+</button></div></div>
    <div class="line"><span>Шрифт</span>${seg('face', [['serif', 'С засечками'], ['sans', 'Без засечек']], settings.face, 'Шрифт')}</div>
    <div class="line"><span>Строки</span>${seg('lines', [[1.45, 'Плотно'], [1.6, 'Обычно'], [1.8, 'Свободно']], settings.lines, 'Расстояние между строками')}</div>
    <div class="line"><span>Отмечать слова</span>${seg('marks', [['none', 'Нет'], ['saved', 'Мои'], ['hard', 'И трудные']], settings.marks, 'Отмечать слова в тексте')}</div>
    <p class="lead small">«Трудные» — выше вашего уровня (${settings.level}); уровень меняется в настройках.</p>`, { label: 'Вид текста' });
  $('#sheet-backdrop').classList.add('clear');
  const apply = (patch) => { saveSettings(patch); r.restyle(); };
  $$('[data-theme-v]', s).forEach((b) => { b.onclick = () => { $$('[data-theme-v]', s).forEach((x) => x.setAttribute('aria-pressed', x === b)); apply({ theme: b.dataset.themeV }); }; });
  $$('[data-size]', s).forEach((b) => { b.onclick = () => { apply({ font: Math.max(14, Math.min(32, settings.font + +b.dataset.size)) }); $('#fs', s).textContent = settings.font; }; });
  onSeg(s, (name, v) => {
    if (name === 'lines') apply({ lines: +v });
    if (name === 'face') apply({ face: v });
    if (name === 'marks') { saveSettings({ marks: v }); lexicon.remark(); r.remark(); }
  });
}

// ---------- голос ----------
export const RATES = [0.7, 0.8, 0.9, 1, 1.1, 1.25, 1.5];
export async function voiceSheet(r) {
  const has = !!r.record, timer = r.sleepChapter >= 0 ? 'chapter' : r.sleepAt ? 'on' : '0';
  const left = r.sleepAt ? Math.max(1, Math.round((r.sleepAt - Date.now()) / 60000)) : 0;
  const s = openSheet(`<h2>Голос</h2>
    <div class="line col"><span>Скорость</span>${seg('rate', RATES.map((x) => [x, String(x).replace('.', ',')]), settings.rate, 'Скорость')}</div>
    <div class="modes" role="group" aria-label="Как читать">${Object.entries(MODES).map(([k, m]) => `<button data-mode="${k}" aria-pressed="${settings.mode === k}">${icon(m.icon)}<span><b>${m.name}</b>${{ flow: 'фраза за фразой', repeat: 'одна фраза по кругу', echo: 'пауза — повторите вслух' }[k]}</span></button>`).join('')}</div>
    ${has ? `<label class="line"><span>Озвучка книги<small>Звучит и с погашенным экраном</small></span><span class="switch"><input type="checkbox" id="rec" ${settings.bookVoice ? 'checked' : ''}><i></i></span></label>` : ''}
    <div class="line" id="vline"><label for="vv">Голос телефона</label><select id="vv"><option value="">Обычный</option></select></div>
    <div class="line col"><span>Остановиться</span>${seg('sleep', [['0', 'Нет'], ['15', '15 мин'], ['30', '30 мин'], ['chapter', 'В конце главы']], timer === 'on' ? '' : timer, 'Таймер')}${timer === 'on' ? `<small id="tl">Остановлюсь через ${left} мин</small>` : ''}</div>`, { label: 'Голос' });
  $$('[data-mode]', s).forEach((b) => { b.onclick = () => { $$('[data-mode]', s).forEach((x) => x.setAttribute('aria-pressed', x === b)); saveSettings({ mode: b.dataset.mode }); r.buttons(); if (r.record) r.record.mode = settings.mode; }; });
  onSeg(s, (name, v) => {
    if (name === 'rate') { saveSettings({ rate: +v }); r.buttons(); r.where(); if (r.useRecord) { r.record.rate = +v; r.record.el.playbackRate = +v; } else r.restart(); }
    if (name === 'sleep') { r.sleepAt = +v > 1 ? Date.now() + v * 60000 : 0; r.sleepChapter = v === 'chapter' ? r.chapter() : -1; $('#tl', s)?.remove(); if (v !== '0') toast(v === 'chapter' ? 'Остановлюсь в конце главы' : `Остановлюсь через ${v} мин`, 1800); }
  });
  $('#rec', s)?.addEventListener('change', (e) => { const was = r.playing; if (was) r.pause(); saveSettings({ bookVoice: e.target.checked }); show(); if (was) r.play(); });
  const show = () => { $('#vline', s).hidden = settings.engine !== 'system' || (has && settings.bookVoice); };
  show();
  const voices = await SystemVoice.voices(), sel = $('#vv', s);
  if (!sel) return;
  sel.insertAdjacentHTML('beforeend', voices.map((v) => `<option value="${esc(v.voiceURI)}" ${v.voiceURI === settings.sysVoice ? 'selected' : ''}>${esc(v.name.replace(/\s*\(.*\)$/, ''))}, ${esc(v.lang.slice(-2))}</option>`).join(''));
  sel.onchange = () => { saveSettings({ sysVoice: sel.value }); if (r.playing) r.restart(); else say('This is how I will read your books.'); };
}

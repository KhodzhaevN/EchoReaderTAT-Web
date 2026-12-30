// Экран «Книги»: полка, добавление и обновление книг, карточка книги.
import * as db from './db.js';
import * as dict from './dict.js';
import * as lexicon from './lexicon.js';
import * as stats from './stats.js';
import { applyPlace } from './backup.js';
import { ACCEPT, parseFile, parseTxt } from './parsers.js';
import { buildParagraphs, buildToc, countWords, readable, wordsOf } from './text.js';
import { canOffer, getTranslator } from './phone-translator.js';
import { queue } from './srs.js';
import { settings } from './settings.js';
import { SAMPLE } from './sample.js';
import { $, $$, app, closeSheet, confirmSheet, count, esc, icon, isIOS, isStandalone, openSheet, setTabs, time, toast, wordsLabel } from './ui.js';

// ---------- добавление ----------
const hue = (title) => { let h = 0; for (const c of title) h = (h * 31 + c.charCodeAt(0)) % 360; return h; };
/** Уменьшенная обложка строкой: полка открывается сразу, большие картинки в памяти не нужны. */
async function thumb(blob, title) {
  if (!blob) return '';
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    if (img.width < 40 || img.height < 40) return '';
    const c = document.createElement('canvas'), g = c.getContext('2d'), h = hue(title);
    c.width = 260; c.height = 376;
    if (img.width / img.height > 0.85) {                         // рисунок, а не обложка: ставим его на цветной лист под названием
      g.fillStyle = `hsl(${h} 32% 88%)`; g.fillRect(0, 0, 260, 376);
      g.fillStyle = `hsl(${h} 45% 20%)`; g.textBaseline = 'top';
      let size = 38, lines;
      const wrap = () => { g.font = `600 ${size}px Georgia, serif`; const out = ['']; for (const w of title.split(' ')) { const t = `${out[out.length - 1]} ${w}`.trim(); if (g.measureText(t).width > 216 && out[out.length - 1]) out.push(w); else out[out.length - 1] = t; } return out; };
      do { lines = wrap(); size -= 3; } while ((lines.length > 3 || lines.some((l) => g.measureText(l).width > 220)) && size > 14);
      size += 3;
      lines.slice(0, 4).forEach((l, i) => g.fillText(l, 22, 24 + i * size * 1.18));
      const top = 24 + lines.length * size * 1.18 + 18, k = Math.min(200 / img.width, (376 - top - 24) / img.height);
      g.drawImage(img, 130 - (img.width * k) / 2, top + (376 - top - 24 - img.height * k) / 2, img.width * k, img.height * k);
    } else {
      const k = Math.max(260 / img.width, 376 / img.height);
      g.fillStyle = '#fff'; g.fillRect(0, 0, 260, 376);
      g.drawImage(img, 130 - (img.width * k) / 2, 188 - (img.height * k) / 2, img.width * k, img.height * k);
    }
    return c.toDataURL('image/jpeg', 0.84);
  } catch (_) { return ''; } finally { URL.revokeObjectURL(url); }
}

/** Где в новом тексте то же место: та же фраза, а если её нет — та же доля книги. */
function samePlace(old, paras, pos) {
  const text = old[pos.p]?.s[pos.s] || old[pos.p]?.s[0] || '';
  const guess = Math.round((pos.p / Math.max(1, old.length - 1)) * (paras.length - 1));
  const head = text.slice(0, 40);
  let best = null, d = Infinity;
  if (head.length > 8) paras.forEach((p, i) => p.s.forEach((s, j) => { if (s.startsWith(head) && Math.abs(i - guess) < d) { best = { p: i, s: j }; d = Math.abs(i - guess); } }));
  return best || { p: guess, s: 0 };
}

export async function addBook(parsed, format, replace = null) {
  const paras = buildParagraphs(parsed.paragraphs);
  if (!paras.some(readable)) throw new Error(paras.length ? 'в книге нет текста на английском' : 'в книге не нашлось текста — возможно, это скан без распознавания');
  const toc = buildToc(paras, parsed.toc || []);
  for (const p of paras) delete p.id;
  const meta = { id: replace?.id || `b${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, title: replace?.title || parsed.title || 'Без названия', author: replace?.author || parsed.author || '', format,
    added: replace?.added || Date.now(), opened: replace?.opened || 0, pos: { p: 0, s: 0 }, pct: 0, where: toc[0]?.t || '', total: paras.length, words: countWords(paras),
    cover: (await thumb(parsed.cover, replace?.title || parsed.title || '')) || replace?.cover || '', audio: parsed.audio ? parsed.audio.length : 0, marks: replace?.marks || [], v: 2 };
  if (replace) {
    const old = await db.getBookText(replace.id);
    if (old) {
      meta.pos = samePlace(old.paras, paras, replace.pos || { p: 0, s: 0 });
      meta.marks = meta.marks.map((m) => ({ ...m, ...samePlace(old.paras, paras, m) }));
      meta.pct = replace.pct || 0; meta.where = replace.where || meta.where;
    }
    await db.deleteBook(replace.id);
  } else if (paras.findIndex(readable) > 0 && !toc.length) meta.pos.p = paras.findIndex(readable);
  if (!replace) await applyPlace(meta, paras);                       // книга возвращается из копии данных — на прежнее место
  try { await db.saveBook(meta, { paras, toc, v: 2 }, parsed.audio, parsed.images); } catch (e) {
    await db.deleteBook(meta.id).catch(() => {});
    throw new Error(e?.name === 'QuotaExceededError' ? 'на телефоне не хватает места' : e?.message || String(e));
  }
  return meta;
}

export async function importFiles(files) {
  let last = null;
  for (const file of files) {
    toast(`Открываю «${file.name}»…`, 120000);
    try {
      const parsed = await parseFile(file, (p, n) => toast(`PDF: страница ${p} из ${n}…`, 120000));
      const twin = (await db.listBooks()).find((b) => b.title.toLowerCase() === (parsed.title || '').toLowerCase());
      const replace = twin ? await askReplace(twin, parsed) : null;
      if (replace === 'cancel') { toast('Книга не изменилась', 1800); continue; }
      last = await addBook(parsed, parsed.format, replace);
      toast(`${replace ? 'Обновлено' : 'Добавлено'}: ${last.title}`, 6000, files.length === 1 ? { label: 'Читать', run: () => { location.hash = `#/read/${last.id}`; } } : null);
    } catch (e) {
      console.error(e);
      toast(`«${file.name}» не открылся: ${e.message}`, 7000);
    }
  }
  db.requestPersist();
  if (/^#?\/?(?:library)?$/.test(location.hash) || location.hash.startsWith('#/library')) await renderLibrary();
  return last;
}
const askReplace = (twin, parsed) => new Promise((resolve) => {
  toast('', 1);
  let answer = 'cancel';
  const s = openSheet(`<h2>«${esc(twin.title)}» уже на полке</h2>
    <p class="lead">Можно обновить текст${parsed.audio ? ' и добавить звук' : ''}: место, закладки и слова сохранятся.</p>
    <div class="actions"><button class="btn primary" data-a="up">Обновить книгу</button><button class="btn" data-a="new">Добавить вторую</button></div>`, { label: 'Книга уже есть', close: () => resolve(answer) });
  $('[data-a=up]', s).onclick = () => { answer = twin; closeSheet(); };
  $('[data-a=new]', s).onclick = () => { answer = null; closeSheet(); };
});

function pasteSheet() {
  const s = openSheet(`<h2>Вставить текст</h2>
    <p class="lead">Статья, письмо, сценарий — любой английский текст станет книгой.</p>
    <label class="input"><span>Название</span><input id="pt" autocomplete="off" placeholder="Необязательно"></label>
    <label class="input"><span>Текст</span><textarea id="pb" rows="7" placeholder="Вставьте текст сюда" autocapitalize="off" autocorrect="off" spellcheck="false"></textarea></label>
    <div class="actions"><button class="btn primary" id="pa">Добавить на полку</button></div>`, { label: 'Вставить текст', tall: true });
  $('#pa', s).onclick = async () => {
    const text = $('#pb', s).value.trim();
    if (!text) { $('#pb', s).focus(); return; }
    const title = $('#pt', s).value.trim() || text.split(/[\n.!?]/)[0].slice(0, 60);
    try {
      const m = await addBook({ ...parseTxt(text, 'text'), title }, 'Текст');
      closeSheet();
      location.hash = `#/read/${m.id}`;
    } catch (e) { toast(e.message, 5000); }
  };
}

// ---------- полка ----------
function coverHtml(b) {
  if (b.cover) return `<span class="cover pic"><img src="${b.cover}" alt="" loading="lazy">${b.audio ? `<i>${icon('headphones')}</i>` : ''}</span>`;
  return `<span class="cover" style="--h:${hue(b.title)}"><b>${esc(b.title.slice(0, 48))}</b>${b.audio ? `<i>${icon('headphones')}</i>` : ''}</span>`;
}
const pctOf = (b) => Math.round(b.pct ?? ((b.pos?.p || 0) / Math.max(1, b.total - 1)) * 100);

function installHint() {
  if (!isIOS() || isStandalone() || localStorage.getItem('er.hideInstall')) return '';
  return `<section class="install" id="install"><h2>Поставьте на экран «Домой»</h2>
    <p>Так читалка открывается без Safari, работает без интернета, а iPhone не удалит книги через неделю.</p>
    <ol><li>В Safari нажмите «Поделиться» ${icon('share')} (в новых iOS — внутри «•••»).</li><li>Выберите «На экран „Домой“», затем «Добавить».</li><li>Открывайте EchoReader с домашнего экрана.</li></ol>
    <button class="btn small" id="hide-install">Понятно</button></section>`;
}

async function weekHtml() {
  const days = await stats.week(), sum = days.reduce((n, d) => n + d.min, 0), top = Math.max(15, ...days.map((d) => d.min));
  if (!sum) return '';
  return `<section class="week" aria-label="Чтение за неделю"><div class="bars">${days.map((d, i) => `<span class="${i === 6 ? 'now' : ''}" title="${d.min} мин"><i style="height:${d.min ? Math.max(8, Math.round((d.min / top) * 100)) : 0}%"></i><b>${d.label}</b></span>`).join('')}</div>
    <p><b>${days[6].min ? `Сегодня ${time(days[6].min)}` : 'Сегодня ещё не читали'}</b>За неделю ${time(sum)}</p></section>`;
}

export async function renderLibrary() {
  setTabs('library');
  await lexicon.load().catch(() => {});
  const books = await db.listBooks();
  const due = queue(lexicon.all(), Date.now() / 1000, lexicon.introducedToday()).length;
  const cur = books.find((b) => b.opened && pctOf(b) < 100);
  const rest = books.filter((b) => b !== cur);
  app().innerHTML = `<main class="screen">
    <header class="head"><h1>Книги</h1>${books.length ? `<button class="btn primary small" id="add">${icon('plus')}Добавить</button>` : ''}</header>
    ${installHint()}
    ${cur ? `<a class="now-book" href="#/read/${cur.id}">${coverHtml(cur)}
      <span class="info"><span class="title">${esc(cur.title)}</span><span class="where">${esc(cur.where || cur.author || '')}</span>
        <span class="progress"><i style="width:${pctOf(cur)}%"></i></span><span class="meta">${pctOf(cur)} %</span></span>
      <span class="go">Читать дальше</span></a>` : ''}
    ${await weekHtml()}
    ${due ? `<a class="row-link" href="#/review">${icon('words')}<span>${count(due, 'слово ждёт', 'слова ждут', 'слов ждут')} повторения</span><b>Повторить</b></a>` : ''}
    ${cur && !localStorage.getItem('er.hideMt') && (await canOffer(settings.tl)) ? `<section class="offer" id="offer"><p><b>Перевод без интернета</b><span id="offer-t">Переводчик скачивается один раз, 25 МБ</span></p><button class="btn small" id="offer-get">Скачать</button><button class="icon-btn" id="offer-no" aria-label="Не нужно">${icon('close')}</button></section>` : ''}
    <div class="books">${rest.map((b) => `<div class="book"><a href="#/read/${b.id}">${coverHtml(b)}
        <span class="info"><span class="title">${esc(b.title)}</span>${b.author ? `<span class="author">${esc(b.author)}</span>` : ''}
        ${b.opened ? `<span class="progress"><i style="width:${pctOf(b)}%"></i></span>` : ''}
        <span class="meta">${b.opened ? (pctOf(b) >= 99 ? 'прочитана, ' : `${pctOf(b)} %, `) : ''}${wordsLabel(b.words)}${b.audio ? ', со звуком' : ''}</span></span></a>
      <button class="icon-btn more" data-book="${b.id}" aria-label="О книге «${esc(b.title)}»">${icon('more')}</button></div>`).join('')}</div>
    ${books.length ? '' : `<section class="empty">${icon('book')}<h2>На полке пусто</h2><p>Подойдут EPUB, FB2, Word (.docx), PDF и TXT — из «Файлов», iCloud или загрузок.</p>
      <button class="btn primary" id="add">${icon('plus')}Добавить книгу</button><button class="btn" id="sample">Открыть пример рассказа</button></section>`}
    <p class="foot"><button class="link" id="paste">Вставить текст из буфера</button></p>
    <input class="file-input" id="file" type="file" multiple accept="${ACCEPT}" aria-label="Файл книги" tabindex="-1">
  </main>`;
  $('#file').addEventListener('change', (e) => { const f = [...e.target.files]; e.target.value = ''; if (f.length) importFiles(f); });
  $('#add').onclick = () => $('#file').click();
  $('#paste').onclick = pasteSheet;
  $('#offer-no')?.addEventListener('click', () => { localStorage.setItem('er.hideMt', '1'); $('#offer').remove(); });
  $('#offer-get')?.addEventListener('click', async (e) => { const b = e.currentTarget; b.disabled = true; if (await getTranslator((t) => { const o = $('#offer-t'); if (o) o.textContent = t; })) $('#offer')?.remove(); else b.disabled = false; });
  $('#hide-install')?.addEventListener('click', () => { localStorage.setItem('er.hideInstall', '1'); $('#install').remove(); });
  $('#sample')?.addEventListener('click', async () => { const m = await addBook(SAMPLE, 'Рассказ'); location.hash = `#/read/${m.id}`; });
  $$('[data-book]').forEach((b) => { b.onclick = () => bookSheet(books.find((x) => x.id === b.dataset.book)); });
  const now = $('.now-book');
  if (now) hold(now, () => bookSheet(cur));
}
/** Долгое нажатие на ссылку. */
function hold(el, run) {
  let t = 0, fired = false;
  el.addEventListener('touchstart', () => { fired = false; t = setTimeout(() => { fired = true; run(); }, 550); }, { passive: true });
  for (const e of ['touchend', 'touchmove', 'touchcancel']) el.addEventListener(e, () => clearTimeout(t), { passive: true });
  el.addEventListener('click', (e) => { if (fired) e.preventDefault(); });
  el.addEventListener('contextmenu', (e) => { e.preventDefault(); if (!fired) run(); });
}

// ---------- о книге ----------
/** Какая доля слов книги уже знакома: по уровню человека, отметкам «знаю» и выученным словам. */
export function coverage(paras, limit = 14000) {
  const body = paras.filter((p) => readable(p) && !p.h);
  const step = Math.max(1, Math.floor(body.length / Math.max(1, limit / 60)));
  const seen = new Map(), own = dict.levelIndex(settings.level);
  const share = dict.LEVELS.map(() => 0);
  let n = 0, ok = 0;
  for (let i = 0; i < body.length && n < limit; i += step) {
    for (const s of body[i].s) {
      wordsOf(s).forEach(({ w }, k) => {
        let x = seen.get(w);
        if (x === undefined) { const l = k && /^[A-Z][a-z]/.test(w) ? -1 : dict.levelIndex(dict.levelOf(w)); x = l < 0 ? null : { l, ok: l <= own || lexicon.isKnown(w) }; seen.set(w, x); }
        if (!x) return;
        n += 1; share[x.l] += 1;
        if (x.ok) ok += 1;
      });
    }
  }
  return n < 40 ? null : { known: (ok / n) * 100, share: share.map((v) => (v / n) * 100) };
}
const VERDICT = [[98, 'читать будет легко.'], [95, 'в самый раз для чтения.'], [90, 'в перевод придётся заглядывать часто.'], [0, 'это трудно: слушайте с переводом или возьмите книгу проще.']];

export async function bookSheet(b, back = null) {
  const s = openSheet(`<div class="about">${coverHtml(b)}<div><h2>${esc(b.title)}</h2><p>${esc(b.author || '')}</p>
      <p class="dim">${esc(b.format)}, ${wordsLabel(b.words)}, читать около ${time(b.words / 130)}${b.audio ? ', есть озвучка' : ''}</p></div></div>
    <div id="cov" class="cov"></div>
    <div class="menu">
      ${b.pct > 0.1 || b.pos?.p ? `<button data-a="start">${icon('undo')}Начать сначала</button>` : ''}
      <button data-a="name">${icon('edit')}Изменить название</button>
      <button data-a="del" class="bad">${icon('trash')}Удалить книгу</button></div>
    <div class="actions"><a class="btn primary" href="#/read/${b.id}">${b.opened ? 'Читать дальше' : 'Читать'}</a></div>`, { label: `О книге: ${b.title}`, close: back });
  $('[data-a=start]', s)?.addEventListener('click', async () => { await db.put('books', { ...b, pos: { p: 0, s: 0 }, pct: 0, where: '' }); location.hash = `#/read/${b.id}`; });
  $('[data-a=del]', s).onclick = () => confirmSheet({ title: `Удалить «${b.title}»?`, text: 'Слова из книги останутся в словарике.', yes: 'Удалить', bad: true, run: async () => { await db.deleteBook(b.id); toast('Книга удалена'); if (location.hash.startsWith('#/read')) location.hash = '#/library'; else renderLibrary(); } });
  $('[data-a=name]', s).onclick = () => {
    const f = openSheet(`<h2>Название книги</h2><label class="input"><span>Название</span><input id="bt" value="${esc(b.title)}"></label><label class="input"><span>Автор</span><input id="ba" value="${esc(b.author || '')}"></label>
      <div class="actions"><button class="btn primary" id="bs">Сохранить</button></div>`, { label: 'Название книги' });
    $('#bs', f).onclick = async () => { b.title = $('#bt', f).value.trim() || b.title; b.author = $('#ba', f).value.trim(); await db.put('books', b); closeSheet(); if (!location.hash.startsWith('#/read')) renderLibrary(); };
  };
  const text = await db.getBookText(b.id);
  await dict.loadDict().catch(() => {});
  const c = text && dict.ready() ? coverage(text.paras) : null, box = $('#cov', s);
  if (!c || !box) return;
  const each = Math.round(100 / Math.max(0.5, 100 - c.known));
  box.innerHTML = `<p><b>Знакомо около ${Math.floor(c.known)} % слов</b> при уровне ${settings.level}. ${c.known > 99.4 ? 'Незнакомых почти нет' : `Незнакомо примерно каждое ${each}-е`}: ${VERDICT.find((v) => c.known >= v[0])[1]}</p>
    <div class="levels" role="img" aria-label="Слова книги по уровням">${c.share.map((v, i) => (v >= 0.5 ? `<i class="l${i}" style="flex:${v.toFixed(1)}"></i>` : '')).join('')}</div>
    <div class="legend">${c.share.map((v, i) => (v >= 0.5 ? `<span><i class="l${i}"></i>${dict.LEVELS[i]} ${Math.round(v)} %</span>` : '')).join('')}</div>`;
}

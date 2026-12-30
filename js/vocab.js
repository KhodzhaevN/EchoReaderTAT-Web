// Экран «Слова»: список, карточка слова, загрузка и выгрузка TSV, обмен с ContexTAT.
import * as db from './db.js';
import * as dict from './dict.js';
import * as lexicon from './lexicon.js';
import * as sync from './sync.js';
import { lemmas } from './lemma.js';
import { human, queue } from './srs.js';
import { wordsOf } from './text.js';
import { say } from './voice.js';
import { $, $$, app, closeSheet, confirmSheet, count, esc, giveFile, icon, isIOS, openSheet, pickFile, setTabs, toast } from './ui.js';
import { onSeg, seg } from './reader-sheets.js';

export const learned = (v) => v.state === 'review' && v.interval >= 21;
const now = () => Date.now() / 1000;

/** Какие слова примера — это само слово (в любой форме) или фразовый глагол. */
export function hits(v) {
  const ws = wordsOf(v.context || ''), key = v.norm;
  if (key.includes(' ')) {
    const g = dict.phrasals?.groups(v.context || '').find((x) => x.key === key);
    if (g) return { ws, idx: g.words };
    const parts = key.split(' ');
    for (let i = 0; i + parts.length <= ws.length; i++) if (parts.every((p, k) => sync.normalize(ws[i + k].w) === p)) return { ws, idx: parts.map((_, k) => i + k) };
    return { ws, idx: [] };
  }
  const own = new Set([key, v.term.toLowerCase(), v.base?.toLowerCase()].filter(Boolean));
  let i = ws.findIndex((x) => own.has(x.w.toLowerCase().replace(/’/g, "'")));
  if (i < 0) i = ws.findIndex((x) => lemmas(x.w, (y) => own.has(y)).length);
  return { ws, idx: i < 0 ? [] : [i] };
}
/** Пример с выделенным словом; gap — вместо слова пропуск. */
export function exampleHtml(v, gap = false) {
  const { ws, idx } = hits(v), text = v.context || '';
  let out = '', at = 0;
  for (const i of idx) { out += esc(text.slice(at, ws[i].a)) + (gap ? '<span class="gap"></span>' : `<mark>${esc(text.slice(ws[i].a, ws[i].b))}</mark>`); at = ws[i].b; }
  return out + esc(text.slice(at));
}
const when = (v) => (!v.state || v.state === 'new' ? 'новое' : v.due <= now() ? 'пора повторить' : `повторить через ${human(v.due - now())}`);

let filter = 'all', query = '', shown = 80;
export async function renderVocab() {
  setTabs('vocab');
  await lexicon.load();
  const all = lexicon.all(), due = queue(all, now(), lexicon.introducedToday()).length;
  const learnedN = all.filter(learned).length;
  const next = all.filter((v) => v.state !== 'new' && v.due > now()).sort((a, b) => a.due - b.due)[0];
  app().innerHTML = `<main class="screen">
    <header class="head"><h1>Слова</h1><button class="icon-btn" id="menu" aria-label="Загрузить, выгрузить, обменяться">${icon('more')}</button></header>
    ${all.length ? `<section class="today">${due ? `<p><b>${count(due, 'слово', 'слова', 'слов')}</b> на сегодня</p><a class="btn primary" href="#/review">Повторить</a>`
      : `<p><b>На сегодня всё</b>${next ? `Следующее слово — через ${human(next.due - now())}` : ''}</p>`}</section>
    <label class="input search"><span class="hide">Поиск</span><input id="q" type="search" placeholder="Слово, перевод или фраза" value="${esc(query)}" autocomplete="off" autocapitalize="off" autocorrect="off"></label>
    ${seg('f', [['all', `Все ${all.length}`], ['learn', `Учу ${all.length - learnedN}`], ['done', `Выучены ${learnedN}`]], filter, 'Какие слова показать')}
    <div class="wlist" id="list"></div>`
      : `<section class="empty">${icon('words')}<h2>Слов пока нет</h2><p>Нажмите на слово в книге, затем «В словарик». Здесь его можно повторять, а в книге оно будет подчёркнуто.</p><button class="btn" id="tsv">Загрузить список слов</button></section>`}
  </main>`;
  $('#menu').onclick = menu;
  $('#tsv')?.addEventListener('click', importTsv);
  const list = $('#list');
  if (!list) return;
  const draw = () => {
    const q = query.trim().toLowerCase();
    const items = all.filter((v) => (filter === 'all' || learned(v) === (filter === 'done')) && (!q || `${v.term} ${v.translation} ${v.context} ${v.book}`.toLowerCase().includes(q)));
    list.innerHTML = items.slice(0, shown).map((v) => `<button data-id="${v.id}"><span class="t"><b lang="en">${esc(v.term)}</b><i>${when(v)}</i></span><span>${esc(v.translation)}</span></button>`).join('')
      + (items.length > shown ? '<button class="moreb" id="m">Показать ещё</button>' : '') + (items.length ? '' : '<p class="lead">Ничего не нашлось</p>');
    $('#m', list)?.addEventListener('click', (e) => { e.stopPropagation(); shown += 200; draw(); });
  };
  draw();
  $('#q').oninput = (e) => { query = e.target.value; shown = 80; draw(); };
  onSeg(app(), (_, v) => { filter = v; shown = 80; draw(); });
  list.onclick = (e) => { const b = e.target.closest('[data-id]'); if (b) wordSheet(all.find((v) => v.id === +b.dataset.id)); };
}

export function wordSheet(v, back = renderVocab) {
  const s = openSheet(`<h2 class="word"><span lang="en">${esc(v.term)}</span><button class="icon-btn" data-a="say" aria-label="Произнести">${icon('speaker')}</button></h2>
    <p class="ipa">${[v.ipa && `<span lang="en">[${esc(v.ipa.replace(/^[/[]|[/\]]$/g, ''))}]</span>`, esc(v.pos)].filter(Boolean).join(' ')}</p>
    <p class="here">${esc(v.translation)}</p>
    ${v.context ? `<p class="ptext" lang="en">${exampleHtml(v)}</p>` : ''}${v.context_tr ? `<p class="ptr">${esc(v.context_tr)}</p>` : ''}
    ${v.definition ? `<div class="defs" lang="en"><div>${esc(v.definition)}</div></div>` : ''}
    <p class="lead small">${[esc(v.book || v.source), when(v), v.reps ? `повторений: ${v.reps}` : ''].filter(Boolean).join(', ')}</p>
    <div class="menu">${v.bookId ? `<button data-a="book">${icon('book')}Открыть это место в книге</button>` : ''}<button data-a="edit">${icon('edit')}Изменить перевод</button><button data-a="del" class="bad">${icon('trash')}Удалить слово</button></div>`, { label: `Слово: ${v.term}` });
  $('[data-a=say]', s).onclick = () => say(v.term, v.audio);
  $('[data-a=book]', s)?.addEventListener('click', async () => {
    if (!(await db.get('books', v.bookId))) { toast('Этой книги уже нет на полке', 2500); return; }
    sessionStorage.setItem('er.find', v.context);
    location.hash = `#/read/${v.bookId}`;
  });
  $('[data-a=del]', s).onclick = async () => { closeSheet(); const undo = await lexicon.remove(v); await back(); toast(`Удалено: ${v.term}`, 5000, { label: 'Вернуть', run: async () => { await undo(); back(); } }); };
  $('[data-a=edit]', s).onclick = () => {
    const f = openSheet(`<h2>Изменить слово</h2><label class="input"><span>Слово</span><input id="et" value="${esc(v.term)}" lang="en" autocapitalize="off"></label><label class="input"><span>Перевод</span><input id="er" value="${esc(v.translation)}"></label>
      <div class="actions"><button class="btn primary" id="es">Сохранить</button></div>`, { label: 'Изменить слово' });
    $('#er', f).focus();
    $('#es', f).onclick = async () => {
      const term = $('#et', f).value.trim() || v.term, translation = $('#er', f).value.trim() || v.translation, patch = { term, translation };
      if (term !== v.term) { patch.base = ''; patch.norm = sync.keyOf({ term, base: '' }); }
      await lexicon.update(v, patch); closeSheet(); back();
    };
  };
}

// ---------- файлы ----------
function menu() {
  const s = openSheet(`<h2>Слова</h2><div class="menu">
    <button data-a="exp">${icon('share')}<span>Выгрузить список<small>TSV для Anki и Otterly: слово, перевод, пример, перевод примера</small></span></button>
    <button data-a="imp">${icon('load')}<span>Загрузить список<small>TSV или CSV: слово и перевод, дальше — пример</small></span></button>
    <button data-a="sync">${icon('sync')}<span>Обменяться с ContexTAT<small>Общий словарь и прогресс повторения</small></span></button></div>`, { label: 'Загрузить и выгрузить слова' });
  $('[data-a=exp]', s).onclick = async () => { const all = lexicon.all(); if (!all.length) { toast('Слов пока нет'); return; } closeSheet(); await giveFile(`echoreader-words-${new Date().toISOString().slice(0, 10)}.tsv`, toTsv(all), 'text/tab-separated-values'); };
  $('[data-a=imp]', s).onclick = () => { closeSheet(); importTsv(); };
  $('[data-a=sync]', s).onclick = () => syncSheet();
}
const cell = (s) => String(s || '').replace(/[\t\r\n]+/g, ' ').trim();
/** Первые четыре столбца — как в колодах Otterly и Anki, дальше — подробности. */
export const toTsv = (list) => `${list.map((v) => [v.term, v.translation, v.context, v.context_tr, v.ipa, v.book || v.source, v.pos, v.definition].map(cell).join('\t')).join('\n')}\n`;

/** Разбор списка слов: TSV, CSV или «слово — перевод». Возвращает записи словарика. */
export function fromTsv(text) {
  const rows = text.replace(/^\ufeff/, '').split(/\r?\n/).filter((l) => l.trim() && !l.startsWith('#'));
  const tab = rows.some((l) => l.includes('\t')), semi = !tab && rows.filter((l) => l.includes(';')).length > rows.length / 2;
  const ru = (s) => /[А-Яа-яЁё]/.test(s || ''), en = (s) => /[A-Za-z]/.test(s || '') && !ru(s);
  const out = [];
  for (const l of rows) {
    let c = (tab ? l.split('\t') : semi ? csv(l, ';') : /^"|","/.test(l) || (!/\s[—–-]\s/.test(l) && l.includes(',')) ? csv(l, ',') : l.split(/\s+[—–-]\s+/)).map((x) => x.replace(/<[^>]+>/g, ' ').replace(/\[sound:[^\]]*\]/g, '').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim());
    if (c.length < 2) continue;
    if (ru(c[0]) && en(c[1])) c = [c[1], c[0], ...c.slice(2)];
    const term = c[0].replace(/\s*\([^)]*\)/g, '').replace(/^to\s+(?=[a-z]+$)/, '').trim();
    if (!term || !/[A-Za-z]/.test(term) || !c[1] || /^(?:term|word|слово|front)$/i.test(term) || term.length > 80) continue;
    const ex = en(c[2]) && c[2].includes(' ') ? c[2] : '';
    out.push({ term, translation: c[1], context: ex, context_tr: ex && ru(c[3]) ? c[3] : '', definition: c.slice(4).find((x) => en(x) && x.split(' ').length > 2) || '', ipa: /^[[/ˈˌa-zɑ-ʒæðŋɔəɜʊʌθː.]+$/.test(c[4] || '') && /[ˈɑ-ʒæðŋɔəɜʊʌθː]/.test(c[4] || '') ? c[4] : '' });
  }
  return out;
}
function csv(line, d) {
  const out = [];
  let cur = '', q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) { if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; } else if (c === '"') q = true; else if (c === d) { out.push(cur); cur = ''; } else cur += c;
  }
  return [...out, cur];
}

async function importTsv() {
  const f = await pickFile('.tsv,.csv,.txt,text/tab-separated-values,text/csv,text/plain');
  if (!f) return;
  const list = fromTsv(await f.text());
  if (!list.length) { toast('Не нашёл пар «слово — перевод». Нужен файл TSV или CSV', 5000); return; }
  const add = list.filter((x) => !lexicon.find(x.term));
  if (!add.length) { toast(`Все ${count(list.length, 'слово', 'слова', 'слов')} уже в словарике`, 3500); return; }
  confirmSheet({ title: `Добавить ${count(add.length, 'слово', 'слова', 'слов')}?`, text: `${f.name}. ${list.length > add.length ? `Ещё ${list.length - add.length} уже есть, они не изменятся. ` : ''}В повторение попадёт не больше 15 новых слов в день.`, yes: 'Добавить', run: async () => {
    toast('Добавляю слова…', 60000);
    const base = Date.now();
    for (let i = 0; i < add.length; i++) await lexicon.save({ ...add[i], added: base - i, source: f.name.replace(/\.\w+$/, ''), book: f.name.replace(/\.\w+$/, '') });
    toast(`Добавлено: ${count(add.length, 'слово', 'слова', 'слов')}`, 3500);
    renderVocab();
  } });
}

// ---------- обмен с ContexTAT ----------
const encode = (st) => JSON.stringify(st, null, 1);
function syncSheet() {
  const direct = 'showOpenFilePicker' in window;
  const s = openSheet(`<h2>Обмен с ContexTAT</h2>
    <p class="lead">ContexTAT на компьютере и телефоне хранит словарь в файле <b>${sync.FILE_NAME}</b> в папке обмена. Выберите его: слова, «знаю» и прогресс повторения объединятся.${direct ? '' : isIOS() ? ' Затем сохраните обновлённый файл в ту же папку поверх старого.' : ''}</p>
    <div class="actions"><button class="btn primary" data-a="open">Выбрать файл</button><button class="btn" data-a="new">Файла ещё нет</button></div>`, { label: 'Обмен с ContexTAT' });
  $('[data-a=new]', s).onclick = async () => { closeSheet(); await giveFile(sync.FILE_NAME, encode(sync.merge(lexicon.state(), {})), 'application/json'); toast('Положите файл в папку обмена ContexTAT', 5000); };
  $('[data-a=open]', s).onclick = async () => {
    try {
      let handle = null, file = null;
      if (direct) { [handle] = await window.showOpenFilePicker({ types: [{ description: 'Словарь ContexTAT', accept: { 'application/json': ['.json'] } }] }); file = await handle.getFile(); } else file = await pickFile('.json,application/json');
      if (!file) return;
      const mine = lexicon.all().length, st = sync.merge(lexicon.state(), sync.parse(await file.text()));
      const r = await lexicon.apply(st);
      closeSheet();
      const added = lexicon.all().length - mine + r.drop;
      const done = `Готово: ${added > 0 ? `новых слов — ${added}` : 'новых слов нет'}${r.drop ? `, удалено — ${r.drop}` : ''}`;
      if (handle) { const w = await handle.createWritable(); await w.write(encode(st)); await w.close(); toast(done, 4500); } else {
        toast(done, 3000);
        confirmSheet({ title: 'Сохранить общий файл', text: 'Положите его в папку обмена вместо старого: ContexTAT подхватит изменения при следующем обмене.', yes: 'Сохранить', run: () => giveFile(sync.FILE_NAME, encode(st), 'application/json') });
      }
      if (location.hash.startsWith('#/vocab')) renderVocab();
    } catch (e) { if (e.name !== 'AbortError') toast(`Обмен не удался: ${e.message}`, 6000); }
  };
}

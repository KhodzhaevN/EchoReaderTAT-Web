// Повторение слов: карточка с фразой из книги и четыре ответа. Правила интервалов — js/srs.js.
import * as lexicon from './lexicon.js';
import { AGAIN, EASY, GOOD, HARD, LABELS, human, queue, schedule } from './srs.js';
import { saveSettings, settings } from './settings.js';
import { say } from './voice.js';
import { exampleHtml, wordSheet } from './vocab.js';
import { $, app, count, esc, icon, setTabs, sheetOpen, toast } from './ui.js';

let list = [], done = 0, total = 0, last = null, open = false, off = null;
const now = () => Date.now() / 1000;

export async function renderReview() {
  setTabs(null);
  await lexicon.load();
  list = queue(lexicon.all(), now(), lexicon.introducedToday());
  done = 0; total = list.length; last = null;
  off?.abort();
  off = new AbortController();
  document.addEventListener('keydown', (e) => {
    if (sheetOpen() || !location.hash.startsWith('#/review')) return;
    if ((e.key === ' ' || e.key === 'Enter') && !open && !e.target.closest('button, a')) { e.preventDefault(); reveal(); } else if (open && '1234'.includes(e.key)) rate(+e.key);
  }, { signal: off.signal });
  draw();
}

function draw() {
  open = false;
  const v = list[0];
  if (!v) { finish(); return; }
  const ru = settings.dir === 'ru';
  app().innerHTML = `<main class="review">
    <header><a class="icon-btn" href="#/vocab" aria-label="Закончить">${icon('close')}</a><div class="progress" role="progressbar" aria-valuemin="0" aria-valuemax="${total}" aria-valuenow="${done}" aria-label="Повторено"><i style="width:${(done / Math.max(1, total)) * 100}%"></i></div>
      <button class="icon-btn" id="undo" aria-label="Отменить последний ответ" ${last ? '' : 'disabled'}>${icon('undo')}</button></header>
    <section class="face" id="face"><p class="ask" ${ru ? '' : 'lang="en"'}>${esc(ru ? v.translation : v.term)}</p>
      ${v.context ? `<p class="ptext" lang="en">${exampleHtml(v, ru)}</p>` : ''}<div id="answer" hidden></div></section>
    <footer id="foot"><button class="btn primary wide" id="show">Показать ответ</button>
      <button class="link" id="dir">${ru ? 'С русского на английский' : 'С английского на русский'}. Поменять</button></footer></main>`;
  $('#show').onclick = reveal;
  $('#undo').onclick = undo;
  $('#dir').onclick = () => { saveSettings({ dir: ru ? 'en' : 'ru' }); draw(); };
}

function reveal() {
  const v = list[0], ru = settings.dir === 'ru', t = now();
  open = true;
  const a = $('#answer');
  a.hidden = false;
  a.innerHTML = `<p class="reply" ${ru ? 'lang="en"' : ''}>${esc(ru ? v.term : v.translation)}</p>
    <p class="ipa">${v.ipa ? `<span lang="en">[${esc(v.ipa.replace(/^[/[]|[/\]]$/g, ''))}]</span>` : ''}<button class="icon-btn" id="say" aria-label="Произнести">${icon('speaker')}</button><button class="icon-btn" id="edit" aria-label="О слове">${icon('more')}</button></p>
    ${ru && v.context ? `<p class="ptext" lang="en">${exampleHtml(v)}</p>` : ''}${v.context_tr ? `<p class="ptr">${esc(v.context_tr)}</p>` : ''}`;
  if (ru) $('#face > .ptext')?.remove();
  $('#say').onclick = () => say(v.term, v.audio);
  $('#edit').onclick = () => wordSheet(v, async () => { if (!lexicon.all().includes(v)) { list.shift(); total -= 1; } draw(); });
  $('#foot').innerHTML = `<div class="rates">${[AGAIN, HARD, GOOD, EASY].map((r) => `<button data-r="${r}" class="r${r}"><b>${LABELS[r]}</b><span>${human(schedule(v, r, t).due - t)}</span></button>`).join('')}</div>`;
  $('#foot').onclick = (e) => { const b = e.target.closest('[data-r]'); if (b) rate(+b.dataset.r); };
  say(v.term, v.audio);
}

async function rate(r) {
  if (!open) return;
  open = false;
  const v = list.shift(), before = [...list];
  const { undo: back } = await lexicon.answer(v, r);
  const again = v.due < now() + 1200;                              // ещё учится — покажем в этот же раз
  if (again) list.splice(Math.min(list.length, r === AGAIN ? 3 : 6), 0, v); else done += 1;
  last = async () => { await back(); list = [v, ...before]; if (!again) done -= 1; last = null; draw(); };
  draw();
}
const undo = () => last?.();

function finish() {
  const next = lexicon.all().filter((v) => v.state !== 'new' && v.due > now()).sort((a, b) => a.due - b.due)[0];
  const fresh = lexicon.all().filter((v) => !v.state || v.state === 'new').length;
  app().innerHTML = `<main class="review end"><section class="face">${icon('check')}<h1>${total ? 'Готово' : 'Повторять пока нечего'}</h1>
    <p class="lead">${total ? `${count(done, 'слово повторено', 'слова повторены', 'слов повторено')}. ` : ''}${next ? `Следующее — через ${human(next.due - now())}.` : ''}${fresh ? ` Новых слов в запасе: ${fresh}, по 15 в день.` : ''}</p>
    <div class="actions"><a class="btn primary" href="#/library">К книгам</a><a class="btn" href="#/vocab">К словам</a></div></section></main>`;
  if (last) toast('Последний ответ можно отменить', 5000, { label: 'Отменить', run: undo });
}
export const stopReview = () => { off?.abort(); off = null; };

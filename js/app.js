// EchoReader — читалка для изучения английского. Запуск, переходы между экранами, обновление приложения.
import * as db from './db.js';
import * as dict from './dict.js';
import * as lexicon from './lexicon.js';
import * as mt from './mt.js';
import { applyLook, saveSettings, settings } from './settings.js';
import { importFiles, renderLibrary } from './library.js';
import { openReader } from './reader.js';
import { renderVocab } from './vocab.js';
import { renderReview, stopReview } from './review.js';
import { renderSettings } from './settings-view.js';
import { prefs } from './translate.js';
import { TTS_VERSION } from './tts.js';
import { engines, preload, state } from './voice.js';
import { canOffer, getTranslator } from './phone-translator.js';
import { $, $$, app, closeSheet, esc, hideToast, icon, initSheet, openSheet, setTabs, toast } from './ui.js';

export const VERSION = '0.4.0';
let reader = null, turn = 0;
// переводчик всегда берётся из настроек
Object.defineProperty(prefs, 'engine', { get: () => settings.trEngine });

async function route() {
  const me = ++turn;
  closeSheet();
  hideToast();
  stopReview();
  if (reader) { reader.destroy(); reader = null; }
  window.scrollTo(0, 0);
  const h = location.hash || '#/library', m = h.match(/^#\/read\/([^?]+)/);
  try {
    if (m) {
      const r = await openReader(decodeURIComponent(m[1]));
      if (me !== turn) { r?.destroy(); return; }
      reader = r;
      const find = sessionStorage.getItem('er.find');
      sessionStorage.removeItem('er.find');
      if (r && find) r.find(find);
    } else if (h.startsWith('#/vocab')) await renderVocab();
    else if (h.startsWith('#/review')) await renderReview();
    else if (h.startsWith('#/settings')) await renderSettings(VERSION);
    else await renderLibrary();
  } catch (e) {
    console.error(e);
    setTabs('library');
    app().innerHTML = `<main class="screen"><h1>Не получилось открыть</h1><p class="lead">${esc(e.message)}</p><div class="actions"><button class="btn primary" id="retry">Попробовать ещё раз</button><a class="btn" href="#/library">К книгам</a></div></main>`;
    $('#retry').onclick = route;
  }
}

function serviceWorker() {
  if (!('serviceWorker' in navigator) || location.protocol === 'file:') return;
  // новая версия скачалась целиком — перезагружаемся, но не посреди чтения вслух и не с открытым листом
  const had = !!navigator.serviceWorker.controller;
  let done = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!had || done) return;
    done = true;
    const go = () => { reader?.savePos(); location.reload(); };
    if (reader?.playing || !$('#sheet').hidden) toast('Вышло обновление', 15000, { label: 'Обновить', run: go }); else go();
  });
  navigator.serviceWorker.register('sw.js').then((r) => r.update()).catch(() => {});
}

/** Один раз после обновления со старой версии: что появилось и где это искать. */
async function whatsNew() {
  if (localStorage.getItem('er.version')) return;
  const seen = () => localStorage.setItem('er.version', VERSION);
  if (!localStorage.getItem('er.settings') && !(await db.listBooks()).length) { seen(); return; }      // новый человек: рассказывать об изменениях незачем
  if (reader) return;                                                                                  // покажем, когда вернётся к полке
  const phone = await canOffer(settings.tl);
  const s = openSheet(`<h2>Что нового в версии 0.4.0</h2>
    <ul class="news"><li><b>Перевод без интернета.</b> Переводчик скачивается в телефон один раз, 25 МБ.</li>
      <li><b>Место в книге</b> запоминается, даже если читать глазами.</li>
      <li><b>Вся фраза.</b> Задержите на ней палец: перевод, закладка, «Читать отсюда».</li>
      <li><b>Содержание, поиск и «Слова главы»</b> — кнопка справа вверху.</li>
      <li><b>«Эхо»</b> — кнопка слева от «назад»: после фразы пауза, чтобы повторить её вслух.</li>
      <li><b>Повторение слов</b> — на вкладке «Слова».</li>
      <li><b>Книги Word</b> и книги со своей озвучкой. Чтобы у прежней книги появились главы, добавьте её файл ещё раз: место сохранится.</li></ul>
    <div class="actions">${phone ? '<button class="btn primary" id="news-mt">Скачать переводчик</button>' : ''}<button class="btn" id="news-ok">Понятно</button></div>`, { label: 'Что нового', close: seen });
  $('#news-ok', s).onclick = closeSheet;
  $('#news-mt', s)?.addEventListener('click', async (e) => { const b = e.currentTarget; b.disabled = true; if (await getTranslator((t) => { b.textContent = t.replace('Скачиваю переводчик: ', 'Скачиваю '); })) closeSheet(); else b.disabled = false; });
}

function init() {
  // файлы разных версий: браузер отдал старый файл из своего кэша. Чиним один раз; без связи запускаемся как есть
  if (TTS_VERSION !== VERSION && !sessionStorage.getItem('er.boot')) { window.__repair().catch(start); return; }
  start();
}

function start() {
  window.__started = true;
  sessionStorage.removeItem('er.boot');
  applyLook();
  if (state.crashed && settings.engine === 'supertonic' && !sessionStorage.getItem('er.stNoticed')) {
    saveSettings({ engine: 'system' });
    sessionStorage.setItem('er.stNoticed', '1');
    setTimeout(() => toast('Supertonic не поместился в память и закрыл страницу. Включён голос телефона.', 6000), 400);
  }
  if (mt.crashed() && !sessionStorage.getItem('er.mtNoticed')) { sessionStorage.setItem('er.mtNoticed', '1'); setTimeout(() => toast('Переводчику в телефоне не хватило памяти, он отключён. Включить снова можно в настройках.', 6000), 600); }
  $$('[data-icon]').forEach((n) => { n.outerHTML = icon(n.dataset.icon); });
  initSheet();
  window.addEventListener('hashchange', () => { route().then(whatsNew).catch(() => {}); });
  // книга, открытая в приложении через «Открыть с помощью» (Chrome на компьютере и Android)
  window.launchQueue?.setConsumer(async (p) => { const files = await Promise.all((p.files || []).map((h) => h.getFile())); if (files.length) importFiles(files); });
  document.addEventListener('dragover', (e) => e.preventDefault());
  document.addEventListener('drop', (e) => { e.preventDefault(); const f = [...(e.dataTransfer?.files || [])]; if (f.length && !reader) importFiles(f); });
  serviceWorker();
  route().then(whatsNew).catch(() => {});
  lexicon.load().catch((e) => console.warn('словарь:', e));
  preload((t) => { if (reader && (reader.playing || !t)) reader.status(t); });
}

window.__echoreader = { settings, engines, db, dict, lexicon, mt, get reader() { return reader; } };   // для тестов и отладки
init();

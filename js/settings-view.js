// Экран «Настройки».
import * as db from './db.js';
import * as dict from './dict.js';
import * as lexicon from './lexicon.js';
import * as mt from './mt.js';
import { makeBackup, restoreBackup } from './backup.js';
import { getTranslator } from './phone-translator.js';
import { applyLook, isNumber, saveSettings, settings } from './settings.js';
import { LANGS, resetSources } from './translate.js';
import { SUPERTONIC_VOICES, SystemVoice, audioTest, deleteModelCache, memoryTest, modelCacheInfo, modelCached, stLog, stLogRead, threadCount } from './tts.js';
import { engine, engines, prepareSupertonic, state } from './voice.js';
import { onSeg, seg } from './reader-sheets.js';
import { $, $$, app, confirmSheet, count, esc, giveFile, icon, isIOS, isStandalone, megabytes, pickFile, setTabs, toast } from './ui.js';

let logListener = null;
const sw = (name) => `<span class="switch"><input type="checkbox" data-sw="${name}" ${settings[name] ? 'checked' : ''}><i></i></span>`;
const LEVEL = { A1: 'знаю самые простые слова', A2: 'понимаю короткие тексты', B1: 'понимаю главное в простых книгах', B2: 'читаю обычные книги со словарём', C1: 'читаю почти свободно' };

export async function renderSettings(version) {
  setTabs('settings');
  const st = engines.supertonic, sup = settings.engine === 'supertonic';
  const [voices, cached, phone] = await Promise.all([SystemVoice.voices(), !st.tts && sup ? modelCached() : false, mt.ready()]);
  app().innerHTML = `<main class="screen">
    <h1>Настройки</h1>

    <h2>Мой уровень</h2>
    <div class="group"><div class="field col">${seg('level', Object.keys(LEVEL).map((l) => [l, l]), settings.level, 'Мой уровень английского')}<small id="lvl">${settings.level}: ${LEVEL[settings.level]}. От уровня зависят «Слова главы», оценка сложности книг и отметки трудных слов.</small></div>
      <div class="field col"><span>Отмечать слова в тексте</span>${seg('marks', [['none', 'Нет'], ['saved', 'Мои слова'], ['hard', 'Мои и трудные']], settings.marks, 'Отмечать слова в тексте')}</div></div>

    <h2>Голос</h2>
    <div class="group">
      <div class="field col">${seg('engine', [['system', isIOS() ? 'Голос iPhone' : 'Голос системы'], ['supertonic', 'Supertonic']], settings.engine, 'Чем читать вслух')}
        <small>${sup ? 'Нейросетевой голос: звучит живее, но считается в телефоне 2–5 секунд на фразу и занимает 190 МБ.' : `Читает сразу и без интернета.${isIOS() ? ' Скачанные «улучшенные» голоса и Siri iOS веб-приложениям не отдаёт.' : ''}`} Лучше всего звучат книги со своей озвучкой: они читаются и с погашенным экраном.</small></div>
      ${sup ? `<div class="field"><label for="stv">Голос</label><select id="stv">${Object.entries(SUPERTONIC_VOICES).map(([k, l]) => `<option value="${k}" ${k === settings.stVoice ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
        <div class="field"><div>Модель<small id="st-status">${st.tts ? `Готова (${st.backend})` : state.crashed ? 'В прошлый раз не поместилась в память и закрыла страницу. Закройте другие приложения и попробуйте ещё раз.' : cached ? 'Скачана. После запуска приложения грузится в память 10–20 секунд.' : 'Не скачана: около 190 МБ, лучше по Wi-Fi.'}</small></div><button class="btn small" id="st-load">${st.tts ? 'Проверить' : cached ? 'Загрузить' : 'Скачать'}</button></div>
        <div class="field col"><span>Качество<small>Больше шагов — чище звук, дольше подготовка фразы.</small></span>${seg('stSteps', [[3, 'Быстро'], [5, 'Обычно'], [8, 'Лучше']], settings.stSteps, 'Качество')}</div>`
      : `<div class="field"><label for="sysv">Голос</label><select id="sysv"><option value="">Обычный</option>${voices.map((v) => `<option value="${esc(v.voiceURI)}" ${v.voiceURI === settings.sysVoice ? 'selected' : ''}>${esc(v.name.replace(/\s*\(.*\)$/, ''))}, ${esc(v.lang.slice(-2))}</option>`).join('')}</select></div>`}
      <label class="field"><span>Не гасить экран, пока идёт чтение<small>При погашенном экране iOS останавливает голос. Озвучка самой книги продолжает звучать.</small></span>${sw('wake')}</label>
      <div class="field"><span></span><button class="btn small" id="test-voice">${icon('speaker')}Послушать</button></div>
    </div>

    <h2>Перевод</h2>
    <div class="group">
      <div class="field"><div>Переводчик в телефоне<small id="mt-status">${mt.crashed() ? 'Отключён: в прошлый раз не хватило памяти. Закройте другие приложения и включите снова.' : phone ? 'Скачан. Переводит без интернета и без ограничений.' : mt.supported() ? 'Работает без интернета и без ограничений, английский на русский. 25 МБ, скачивается один раз.' : 'На этом устройстве не заработает: нужна iOS 16.4 или новее.'}</small></div>
        ${mt.crashed() ? '<button class="btn small" id="mt-on">Включить</button>' : phone ? '<button class="btn small" id="mt-del">Удалить</button>' : mt.supported() ? '<button class="btn small primary" id="mt-load">Скачать</button>' : ''}</div>
      ${phone ? `<div class="field col">${seg('trEngine', [['auto', 'Сначала Google'], ['phone', 'Только в телефоне']], settings.trEngine, 'Каким переводчиком пользоваться')}<small>Google точнее, но иногда отказывает. Тогда переводит телефон.</small></div>` : ''}
      <label class="field"><span>Показывать перевод фразы, которую читает голос</span>${sw('autoTr')}</label>
      <label class="field"><span>Сначала понять самому<small>Перевод размыт, пока не коснёшься его.</small></span>${sw('hideTr')}</label>
      <div class="field"><label for="tl">Язык перевода</label><select id="tl">${Object.entries(LANGS).map(([k, l]) => `<option value="${k}" ${k === settings.tl ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
    </div>

    <h2>Экран</h2>
    <div class="group"><div class="field col">${seg('theme', [['auto', 'Как в iOS'], ['light', 'Светлая'], ['sepia', 'Сепия'], ['dark', 'Тёмная']], settings.theme, 'Тема')}</div>
      <div class="field"><label for="font">Размер текста: <output id="font-v">${settings.font}</output></label><input type="range" min="14" max="32" step="1" value="${settings.font}" id="font"></div></div>

    <h2>Данные</h2>
    <div class="group">
      <div class="field"><div>Копия данных<small id="bk">Слова, прогресс, места в книгах, статистика. Книги в копию не входят: их файлы остаются у вас.</small></div><button class="btn small" id="bk-make">Сохранить</button></div>
      <div class="field"><div>Вернуть из копии<small>Данные объединятся, ничего не пропадёт.</small></div><button class="btn small" id="bk-load">Выбрать файл</button></div>
      <div class="field"><div>Место на устройстве<small id="storage">Считаю…</small></div></div>
      <div class="field" id="st-cache-row" hidden><div>Голос Supertonic<small id="st-cache"></small></div><button class="btn small" id="st-del">Удалить</button></div>
    </div>

    <h2>О приложении</h2>
    <div class="group"><div class="field"><div>EchoReader ${version}<small>${isStandalone() ? 'Установлено на экран «Домой».' : isIOS() ? 'Откройте в Safari, нажмите «Поделиться», затем «На экран „Домой“».' : 'Открыто в браузере.'}</small></div><button class="btn small" id="upd">Обновить</button></div>
      <div class="field"><small>Всё хранится только на этом устройстве. Словарь — Мюллер, 7-е издание (GPL). Переводчик — Firefox Translations (MPL 2.0). Голос — Supertonic 3 (OpenRAIL-M). Подробности — в README проекта на GitHub.</small></div></div>

    <details class="debug" id="debug-box" ${localStorage.getItem('er.debugOpen') ? 'open' : ''}><summary>Для отладки</summary>
      <div class="group">
        <div class="field"><div>Движок Supertonic<small>${self.crossOriginIsolated ? `Изоляция страницы включена, потоков: ${threadCount()}` : isIOS() ? 'Один поток: в четыре потока на iPhone синтез медленнее и страница падает' : 'Один поток: многопоточность включится со следующего запуска'}${localStorage.getItem('er.noThreads') ? '. Многопоточность отключена после сбоя' : ''}</small></div>${localStorage.getItem('er.noThreads') ? '<button class="btn small" id="threads-reset">Снова попробовать</button>' : ''}</div>
        <div class="field col" ${isIOS() ? '' : 'hidden'}><span>Где считать голос<small>«Процессор» — стабильно. Видеокарта вместе со звуком роняет страницу в Safari. После смены приложение перезапустится.</small></span>${seg('stDevice', [['cpu', 'Процессор'], ['hybrid', 'Гибрид'], ['gpu', 'Видеокарта']], settings.stDevice, 'Где считать голос')}</div>
        <div class="field" ${sup ? '' : 'hidden'}><div>Тест памяти<small id="tm-status">«Без звука»: минута покоя и 10 фраз. «Звук»: 8 фраз вслух. «Звук 2»: то же через Web Audio.</small></div><div class="btns"><button class="btn small" id="tm-run">Без звука</button><button class="btn small" id="tm-audio">Звук</button><button class="btn small" id="tm-audio2">Звук 2</button></div></div>
        <div class="field"><details id="st-log-box" ${localStorage.getItem('er.logOpen') ? 'open' : ''}><summary>Журнал загрузки голоса</summary><pre id="st-log">${esc(stLogRead().join('\n')) || 'пусто'}</pre></details></div>
      </div></details>
  </main>`;
  const again = () => { const y = window.scrollY; return renderSettings(version).then(() => window.scrollTo(0, y)); };

  onSeg(app(), (name, raw) => {
    const was = settings[name];
    saveSettings({ [name]: isNumber(name) ? +raw : raw });
    if (name === 'stDevice' && was !== settings[name] && st.tts) { location.reload(); return; }       // модель загружена в другом режиме — старая не должна висеть в памяти
    if (name === 'theme') applyLook();
    if (name === 'level') { $('#lvl').textContent = `${raw}: ${LEVEL[raw]}. От уровня зависят «Слова главы», оценка сложности книг и отметки трудных слов.`; lexicon.remark(); }
    if (name === 'marks') lexicon.remark();
    if (name === 'trEngine') resetSources();
    if (name === 'engine') again();
  });
  $$('[data-sw]').forEach((i) => i.addEventListener('change', () => saveSettings({ [i.dataset.sw]: i.checked })));
  $('#sysv')?.addEventListener('change', (e) => { saveSettings({ sysVoice: e.target.value }); test(); });
  $('#stv')?.addEventListener('change', (e) => saveSettings({ stVoice: e.target.value }));
  $('#tl').onchange = (e) => saveSettings({ tl: e.target.value });
  $('#font').oninput = (e) => { saveSettings({ font: +e.target.value }); $('#font-v').textContent = settings.font; applyLook(); };
  const test = async () => {
    const e = engine();
    e.unlock?.();
    if (e === st && !e.tts) { toast('Сначала скачайте или загрузите модель Supertonic'); return; }
    try { await e.speak('Nobody in the village expected the storm to arrive so early.'); } catch (err) { toast(`Голос: ${err.message}`, 4000); }
  };
  $('#test-voice').onclick = test;

  // переводчик в телефоне
  $('#mt-load')?.addEventListener('click', async (e) => {
    const b = e.currentTarget, out = $('#mt-status');
    b.disabled = true;
    if (await getTranslator((t) => { out.textContent = t; })) { if (location.hash.startsWith('#/settings')) again(); } else b.disabled = false;
  });
  $('#mt-on')?.addEventListener('click', () => { mt.forgive(); again(); });
  $('#mt-del')?.addEventListener('click', () => confirmSheet({ title: 'Удалить переводчик?', text: 'Освободится около 30 МБ. Без интернета останется только словарь.', yes: 'Удалить', bad: true, run: async () => { await mt.remove(); saveSettings({ trEngine: 'auto' }); again(); } }));

  // данные
  $('#bk-make').onclick = async () => { await giveFile(`echoreader-${new Date().toISOString().slice(0, 10)}.json`, await makeBackup(), 'application/json'); showBackup(); };
  $('#bk-load').onclick = async () => {
    const f = await pickFile('.json,application/json');
    if (!f) return;
    try { const r = await restoreBackup(await f.text()); toast(`Готово: слов добавлено — ${r.words}, книг на прежнем месте — ${r.books}`, 5000); again(); } catch (e) { toast(`Копия не открылась: ${e.message}`, 5000); }
  };
  const showBackup = async () => { const t = await db.get('meta', 'backupAt'), el = $('#bk'); if (t && el) el.textContent = `Последняя — ${new Date(t).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' })}. Слова, прогресс, места в книгах, статистика.`; };
  showBackup();
  $('#upd').onclick = async () => {
    toast('Проверяю обновление…', 8000);
    const reg = await navigator.serviceWorker?.getRegistration().catch(() => null);
    if (!reg) { toast('Обновления придут при следующем запуске', 3000); return; }
    try { await reg.update(); toast(reg.installing || reg.waiting ? 'Скачиваю новую версию…' : 'Это последняя версия', 3000); } catch (_) { toast('Не удалось проверить: нет связи с сайтом', 3000); }
  };

  // Supertonic
  $('#st-load')?.addEventListener('click', async (e) => {
    const b = e.currentTarget, out = $('#st-status');
    b.disabled = true;
    st.unlock();
    try {
      await prepareSupertonic((t) => { if (t && out.isConnected) out.textContent = t; });
      out.textContent = `Готова (${st.backend}). Проверяю…`;
      b.textContent = 'Проверить';
      await st.speak('Hello! I will read your books aloud.');
      out.textContent = `Готова (${st.backend})`;
      db.requestPersist();
    } catch (err) { console.error(err); out.textContent = `Ошибка: ${err.message}`; }
    b.disabled = false;
  });
  $('#st-del').onclick = () => confirmSheet({ title: 'Удалить голос Supertonic?', text: 'Книги, слова и голоса телефона останутся. Чтобы снова слушать Supertonic, его нужно будет скачать (190 МБ).', yes: 'Удалить', bad: true, run: async () => {
    st.stop(); st.tts = null; st.style = null; st.styleName = '';
    await deleteModelCache();
    if (sup) saveSettings({ engine: 'system' });
    toast('Голос удалён');
    again();
  } });
  modelCacheInfo().then((i) => { if (i.files && $('#st-cache-row')) { $('#st-cache-row').hidden = false; $('#st-cache').textContent = i.bytes ? megabytes(i.bytes) : ''; } });
  if (navigator.storage?.estimate) {
    navigator.storage.estimate().then(async (x) => {
      const safe = await navigator.storage.persisted?.().catch(() => false), books = (await db.listBooks()).length, el = $('#storage');
      if (el) el.textContent = `Занято ${megabytes(x.usage)}: ${count(books, 'книга', 'книги', 'книг')}, ${count(lexicon.all().length, 'слово', 'слова', 'слов')}${dict.ready() ? ', словарь' : ''}.${safe ? ' Защищено от автоматической очистки.' : ''}`;
    });
  } else $('#storage').textContent = 'Браузер не сообщает';

  // отладка
  const keepOpen = (id, key) => $(id)?.addEventListener('toggle', (e) => { if (e.currentTarget.open) localStorage.setItem(key, '1'); else localStorage.removeItem(key); });
  keepOpen('#debug-box', 'er.debugOpen');
  keepOpen('#st-log-box', 'er.logOpen');
  $('#threads-reset')?.addEventListener('click', () => { localStorage.removeItem('er.noThreads'); location.reload(); });
  if (logListener) window.removeEventListener('er-stlog', logListener);
  logListener = () => { const pre = $('#st-log'); if (pre) pre.textContent = stLogRead().join('\n'); };
  window.addEventListener('er-stlog', logListener);
  const memory = async (b, fn, mode) => {
    b.disabled = true;
    Object.assign(st, { audioMode: mode || 'element', device: settings.stDevice || 'cpu', steps: settings.stSteps, voice: settings.stVoice });
    if (mode) st.unlock();                          // звук разблокируем только в тесте звука
    $('#st-log-box').open = $('#debug-box').open = true;
    const out = $('#tm-status');
    try { await fn(st, (t) => { if (t) out.textContent = t; }); out.textContent = 'Тест пройден — пришлите снимок журнала'; } catch (err) { stLog(`ТЕСТ: ошибка ${err?.message || err}`); out.textContent = `Ошибка: ${err?.message || err}`; }
    b.disabled = false;
  };
  $('#tm-run').onclick = (e) => memory(e.currentTarget, memoryTest, '');
  $('#tm-audio').onclick = (e) => memory(e.currentTarget, audioTest, 'element');
  $('#tm-audio2').onclick = (e) => memory(e.currentTarget, audioTest, 'webaudio');
}

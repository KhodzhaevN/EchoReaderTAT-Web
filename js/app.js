// EchoReader (веб-версия EchoReaderTAT): читалка для изучения английского — устанавливается на экран «Домой».
import * as db from './db.js';
import { parseFile } from './parsers.js';
import { buildParagraphs, countWords, normWord, wordAt } from './text.js';
import { LANGS, lookupWord, translateText } from './translate.js';
import { SUPERTONIC_VOICES, SupertonicVoice, SystemVoice, TTS_VERSION, audioTest, threadCount, deleteModelCache, memoryTest, modelCacheInfo, modelCached, stLog, stLogRead } from './tts.js';
import { SAMPLE } from './sample.js';

export const VERSION = '0.3.1';

// ---------- иконки ----------
const ICONS = {
  books: '<path d="M4 5.5A1.5 1.5 0 0 1 5.5 4H9v16H5.5A1.5 1.5 0 0 1 4 18.5z"/><path d="M9 4h4v16H9z"/><path d="M14.2 5.2l3.4-.9 3 11.6-3.4.9z"/>',
  star: '<path d="M12 4l2.4 5 5.4.6-4 3.7 1.1 5.3L12 16l-4.9 2.6 1.1-5.3-4-3.7 5.4-.6z"/>',
  starFill: '<path fill="currentColor" d="M12 4l2.4 5 5.4.6-4 3.7 1.1 5.3L12 16l-4.9 2.6 1.1-5.3-4-3.7 5.4-.6z"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  back: '<path d="M15 5l-7 7 7 7"/>',
  play: '<path fill="currentColor" stroke="none" d="M8 5.5v13l10.5-6.5z"/>',
  pause: '<path fill="currentColor" stroke="none" d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z"/>',
  prev: '<path d="M6 5v14"/><path fill="currentColor" d="M18 6v12l-9-6z"/>',
  next: '<path d="M18 5v14"/><path fill="currentColor" d="M6 6v12l9-6z"/>',
  repeat: '<path d="M17 2.5l3 3-3 3"/><path d="M4 11.5v-1a5 5 0 0 1 5-5h11"/><path d="M7 21.5l-3-3 3-3"/><path d="M20 12.5v1a5 5 0 0 1-5 5H4"/>',
  translate: '<path d="M4 5h9M8.5 3v2M6 5c.6 3.4 2.8 6 6 7.5M11 5c-.7 3.6-3 6.5-7 8"/><path d="M12.5 21l4-9 4 9M14 18h5"/>',
  speaker: '<path d="M4 9.5h3l4-3.5v12l-4-3.5H4z"/><path d="M15 9a4 4 0 0 1 0 6"/><path d="M17.5 6.5a7.5 7.5 0 0 1 0 11"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  trash: '<path d="M5 7h14M10 7V4.5h4V7M7 7l1 13h8l1-13"/>',
  more: '<circle cx="5.5" cy="12" r="1.3" fill="currentColor"/><circle cx="12" cy="12" r="1.3" fill="currentColor"/><circle cx="18.5" cy="12" r="1.3" fill="currentColor"/>',
  share: '<path d="M12 3v12M8 7l4-4 4 4"/><path d="M6 11H5v10h14V11h-1"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  book: '<path d="M4 5.5C6.5 4 9.5 4 12 6c2.5-2 5.5-2 8-.5V19c-2.5-1.5-5.5-1.5-8 .5-2.5-2-5.5-2-8-.5z"/><path d="M12 6v13.5"/>',
  text: '<path d="M5 6h14M5 11h14M5 16h9"/>',
};
export function icon(name) {
  return `<span class="ic" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${ICONS[name] || ''}</svg></span>`;
}

const $ = (sel, root = document) => root.querySelector(sel);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const app = () => $('#app');

// ---------- настройки ----------
const DEFAULTS = {
  engine: 'system',        // system — голоса iPhone; supertonic — нейросетевой голос в браузере
  sysVoice: '',
  stVoice: 'F1',
  stSteps: 5,
  rate: 1,
  font: 19,
  theme: 'dark',
  autoTr: true,            // переводить фразу, которую сейчас читает голос
  hideTr: false,           // режим тренировки: перевод фразы скрыт, пока не коснёшься
  tl: 'ru',
  wake: true,              // не гасить экран во время чтения вслух
  stDevice: 'cpu',         // iPhone: где считать Supertonic — cpu (стабильно) | hybrid | gpu (видеокарта + звук роняют Safari)
  stAudio: 'element',      // как играть Supertonic: element (<audio>) | webaudio
};
export const settings = { ...DEFAULTS, ...JSON.parse(localStorage.getItem('er.settings') || '{}') };
function saveSettings() { localStorage.setItem('er.settings', JSON.stringify(settings)); }
function applyLook() {
  document.documentElement.dataset.theme = settings.theme;
  document.documentElement.style.setProperty('--read-size', `${settings.font}px`);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.content = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim() || '#121418';
}

// ---------- озвучка ----------
const engines = { system: new SystemVoice(), supertonic: new SupertonicVoice() };

// Если загрузка Supertonic уронила вкладку (iOS закрывает страницы, которым не хватает памяти),
// при следующем запуске помним об этом и не пробуем снова сами — иначе белый экран по кругу.
const ST_FLAG = 'er.stLoading';
let stCrashed = localStorage.getItem('er.stCrashed') === '1';
if (localStorage.getItem(ST_FLAG)) {
  const threads = Number(localStorage.getItem(ST_FLAG).split(':')[1]) || 1;
  localStorage.removeItem(ST_FLAG);
  if (threads > 1 && !localStorage.getItem('er.noThreads')) {
    // упало в многопоточном режиме — дальше один поток (так голос уже работал без сбоев), сам режим не блокируем
    localStorage.setItem('er.noThreads', '1');
    stLog(`прошлая загрузка в ${threads} потока закрыла страницу — дальше один поток`);
  } else {
    localStorage.setItem('er.stCrashed', '1');
    stCrashed = true;
  }
}
async function prepareSupertonic(progress) {
  const st = engines.supertonic;
  st.voice = settings.stVoice;
  st.steps = settings.stSteps;
  st.device = settings.stDevice || 'cpu';
  localStorage.setItem(ST_FLAG, `${Date.now()}:${settings.stDevice === 'cpu' || !settings.stDevice ? threadCount() : 1}`);
  try {
    await st.prepare(progress);
    localStorage.removeItem('er.stCrashed');
    stCrashed = false;
  } catch (e) {
    if (e?.reloadNeeded) { toast(e.message, 4000); setTimeout(() => location.reload(), 1800); }
    throw e;
  } finally {
    localStorage.removeItem(ST_FLAG);
  }
}
function engine() {
  const e = engines[settings.engine] || engines.system;
  e.rate = settings.rate;
  if (e === engines.system) e.voiceURI = settings.sysVoice;
  else { e.voice = settings.stVoice; e.steps = settings.stSteps; e.audioMode = settings.stAudio || 'element'; e.device = settings.stDevice || 'cpu'; }
  return e;
}

// ---------- мелочи интерфейса ----------
let toastTimer = 0;
export function toast(text, ms = 2600) {
  const t = $('#toast');
  t.textContent = text;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, ms);
}

function openSheet(html) {
  const s = $('#sheet');
  s.innerHTML = `<div class="grip"></div>${html}`;
  s.hidden = false;
  $('#sheet-backdrop').hidden = false;
  s.scrollTop = 0;
  return s;
}
function closeSheet() {
  $('#sheet').hidden = true;
  $('#sheet-backdrop').hidden = true;
  document.querySelectorAll('.w-hit').forEach((n) => n.replaceWith(...n.childNodes));
}

function isIOS() { return /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1); }
function isStandalone() { return window.navigator.standalone === true || matchMedia('(display-mode: standalone)').matches; }

function coverColor(title) {
  let h = 0;
  for (const c of title) h = (h * 31 + c.charCodeAt(0)) % 360;
  return `linear-gradient(160deg, hsl(${h} 45% 38%), hsl(${(h + 40) % 360} 50% 22%))`;
}

function setTabs(name) {
  const tabs = $('#tabs');
  tabs.hidden = !name;
  tabs.querySelectorAll('a').forEach((a) => a.classList.toggle('on', a.dataset.tab === name));
}

// ---------- библиотека ----------
async function addBookFromParsed(parsed, format) {
  const paras = buildParagraphs(parsed.paragraphs);
  if (!paras.length) throw new Error('В книге не нашлось текста');
  const id = `b${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const meta = { id, title: parsed.title || 'Без названия', author: parsed.author || '', format, added: Date.now(), opened: 0,
    pos: { p: 0, s: 0 }, total: paras.length, words: countWords(paras) };
  await db.saveBook(meta, { paras });
  return meta;
}

async function importFiles(files) {
  for (const file of files) {
    toast(`Открываю «${file.name}»…`, 60000);
    try {
      const parsed = await parseFile(file, (p, n) => toast(`PDF: страница ${p} из ${n}…`, 60000));
      const fmt = (file.name.match(/\.(epub|fb2|txt|pdf|zip)$/i)?.[1] || 'txt').toUpperCase();
      const meta = await addBookFromParsed(parsed, fmt === 'ZIP' ? 'FB2' : fmt);
      toast(`Добавлено: ${meta.title}`);
    } catch (e) {
      console.error(e);
      toast(`Не удалось открыть ${file.name}: ${e.message}`, 5000);
    }
  }
  db.requestPersist();
  if (location.hash.startsWith('#/library') || !location.hash) renderLibrary();
}

function installHint() {
  if (!isIOS() || isStandalone() || localStorage.getItem('er.hideInstall')) return '';
  return `<div class="install" id="install">
    <b>Установите на экран «Домой»</b>
    Так приложение открывается без Safari, работает без интернета и не требует переустановки.
    <ol>
      <li>Нажмите «Поделиться» <span class="share">${icon('share')}</span>&nbsp;внизу Safari.</li>
      <li>Выберите «На экран „Домой“» → «Добавить».</li>
      <li>Запускайте EchoReader с домашнего экрана.</li>
    </ol>
    <button class="btn small ghost" id="hide-install" style="margin-top:8px">Понятно</button>
  </div>`;
}

async function renderLibrary() {
  setTabs('library');
  document.body.classList.remove('reader-mode');
  const books = await db.listBooks();
  app().innerHTML = `<div class="screen">
    <h1>Книги</h1>
    <p class="sub">Читайте и слушайте на английском, переводите слова и фразы.</p>
    ${installHint()}
    <div class="add-row">
      <label class="btn primary" for="file">${icon('plus')}Добавить книгу</label>
      <input class="file-input" id="file" type="file" multiple accept=".epub,.fb2,.txt,.pdf,.zip,application/epub+zip,application/pdf,text/plain">
    </div>
    <div class="books">${books.map((b) => {
      const pct = b.total ? Math.round((b.pos.p / Math.max(1, b.total - 1)) * 100) : 0;
      return `<a class="book" href="#/read/${b.id}">
        <div class="cover" style="background:${coverColor(b.title)}">${esc(b.title.slice(0, 40))}</div>
        <div class="info"><div class="title">${esc(b.title)}</div>
          <div class="author">${esc(b.author || '—')}</div>
          <div class="progress"><i style="width:${pct}%"></i></div>
          <div class="meta"><span>${esc(b.format)}</span><span>${pct}%</span><span>${b.words >= 1000 ? `${Math.round(b.words / 1000)} тыс. слов` : `${b.words} ${plural(b.words, 'слово', 'слова', 'слов')}`}</span></div>
        </div>
        <button class="icon-btn more" data-del="${b.id}" aria-label="Удалить книгу">${icon('more')}</button>
      </a>`;
    }).join('')}</div>
    ${books.length ? '' : `<div class="empty">${icon('book')}<div>Пока нет книг.<br>Добавьте EPUB, FB2, TXT или PDF — из «Файлов», iCloud или загрузок.</div>
      <button class="btn" id="sample" style="margin-top:16px">Открыть пример рассказа</button></div>`}
  </div>`;
  $('#file').addEventListener('change', (e) => { const f = [...e.target.files]; e.target.value = ''; if (f.length) importFiles(f); });
  $('#hide-install')?.addEventListener('click', () => { localStorage.setItem('er.hideInstall', '1'); $('#install').remove(); });
  $('#sample')?.addEventListener('click', async () => { const m = await addBookFromParsed(SAMPLE, 'TXT'); location.hash = `#/read/${m.id}`; });
  app().querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', async (e) => {
    e.preventDefault();
    e.stopPropagation();
    const book = books.find((x) => x.id === b.dataset.del);
    const s = openSheet(`<div class="word" style="font-size:20px">${esc(book.title)}</div>
      <div class="ipa">${esc(book.author)}</div>
      <div class="actions"><button class="btn" data-a="cancel">Отмена</button>
      <button class="btn" data-a="del" style="color:var(--bad)">${icon('trash')}Удалить книгу</button></div>`);
    s.querySelector('[data-a=cancel]').onclick = closeSheet;
    s.querySelector('[data-a=del]').onclick = async () => { await db.deleteBook(book.id); closeSheet(); renderLibrary(); };
  }));
}

// ---------- читалка ----------
const WINDOW_BEFORE = 20;
const WINDOW_AFTER = 120;

class Reader {
  constructor(meta, paras) {
    this.meta = meta;
    this.paras = paras;
    this.pos = { p: Math.min(meta.pos?.p || 0, paras.length - 1), s: meta.pos?.s || 0 };
    if (this.pos.s >= paras[this.pos.p].s.length) this.pos.s = 0;
    this.playing = false;
    this.repeat = false;
    this.gen = 0;
    this.from = 0;
    this.to = 0;
    this.userScrollAt = 0;
    this.trSeq = 0;
    this.wakeLock = null;
    this.saveTimer = 0;
  }

  render() {
    setTabs(null);
    document.body.classList.add('reader-mode');
    app().innerHTML = `<div class="reader">
      <div class="reader-top">
        <a class="icon-btn" href="#/library" aria-label="К списку книг">${icon('back')}</a>
        <div class="t">${esc(this.meta.title)}</div>
        <div class="pct" id="pct"></div>
      </div>
      <div class="page" id="page"></div>
      <div class="player">
        <div class="tr" id="tr" ${settings.autoTr ? '' : 'hidden'}></div>
        <div class="row">
          <button class="icon-btn ${this.repeat ? 'on' : ''}" id="rep" aria-label="Повторять фразу">${icon('repeat')}</button>
          <button class="icon-btn" id="prev" aria-label="Предыдущая фраза">${icon('prev')}</button>
          <button class="play" id="play" aria-label="Читать вслух">${icon('play')}</button>
          <button class="icon-btn" id="next" aria-label="Следующая фраза">${icon('next')}</button>
          <button class="icon-btn rate" id="rate" aria-label="Скорость">${settings.rate}×</button>
        </div>
        <div class="status-line" id="status"></div>
      </div>
    </div>`;
    this.page = $('#page');
    const start = Math.max(0, this.pos.p - WINDOW_BEFORE);
    this.from = start;
    this.to = start;
    this.renderMore(this.pos.p + WINDOW_AFTER);
    this.highlight(false);
    requestAnimationFrame(() => this.scrollToCurrent('auto'));
    this.bind();
    this.updatePct();
    this.showTranslation();
  }

  paraHtml(i) {
    const p = this.paras[i];
    return `<p data-p="${i}" class="${p.h ? 'h' : ''}">${p.s.map((s, j) => `<span class="s" data-p="${i}" data-s="${j}">${esc(s)}</span>`).join(' ')}</p>`;
  }

  renderMore(until) {
    const end = Math.min(this.paras.length, until);
    if (end <= this.to) return;
    let html = '';
    for (let i = this.to; i < end; i++) html += this.paraHtml(i);
    $('#more-down', this.page)?.remove();
    this.page.insertAdjacentHTML('beforeend', html);
    this.to = end;
    if (this.to < this.paras.length) {
      this.page.insertAdjacentHTML('beforeend', '<div id="more-down" style="height:1px"></div>');
      this.observer?.observe($('#more-down', this.page));
    }
    this.ensureTopButton();
  }

  renderBefore(count = 80) {
    if (this.from === 0) return;
    const newFrom = Math.max(0, this.from - count);
    let html = '';
    for (let i = newFrom; i < this.from; i++) html += this.paraHtml(i);
    const anchor = this.page.querySelector(`p[data-p="${this.from}"]`);
    const top = anchor.getBoundingClientRect().top;
    $('#more-up', this.page)?.remove();
    anchor.insertAdjacentHTML('beforebegin', html);
    this.from = newFrom;
    window.scrollBy(0, anchor.getBoundingClientRect().top - top);
    this.ensureTopButton();
  }

  ensureTopButton() {
    if (this.from > 0 && !$('#more-up', this.page)) {
      this.page.insertAdjacentHTML('afterbegin', `<button class="btn small load-more" id="more-up">Показать предыдущий текст</button>`);
      $('#more-up', this.page).onclick = () => this.renderBefore();
    }
  }

  /** Перейти к фразе, которой ещё нет на странице: перерисовать окно вокруг неё. */
  ensureRendered(p) {
    if (p >= this.from && p < this.to) return;
    if (p >= this.to && p < this.to + 200) { this.renderMore(p + WINDOW_AFTER); return; }
    this.page.innerHTML = '';
    this.from = this.to = Math.max(0, p - WINDOW_BEFORE);
    this.renderMore(p + WINDOW_AFTER);
  }

  sentenceEl(pos = this.pos) { return this.page.querySelector(`.s[data-p="${pos.p}"][data-s="${pos.s}"]`); }
  text(pos = this.pos) { return this.paras[pos.p]?.s[pos.s] || ''; }

  highlight(scroll = true) {
    this.page.querySelectorAll('.s.cur').forEach((n) => n.classList.remove('cur'));
    this.ensureRendered(this.pos.p);
    const el = this.sentenceEl();
    if (el) el.classList.add('cur');
    if (scroll && Date.now() - this.userScrollAt > 4000) this.scrollToCurrent('smooth');
    this.updatePct();
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.savePos(), 800);
  }

  scrollToCurrent(behavior = 'smooth') {
    const el = this.sentenceEl();
    if (!el) return;
    const r = el.getBoundingClientRect();
    const target = window.scrollY + r.top - window.innerHeight * 0.33;
    window.scrollTo({ top: Math.max(0, target), behavior });
  }

  updatePct() {
    const pct = Math.round((this.pos.p / Math.max(1, this.paras.length - 1)) * 100);
    const el = $('#pct');
    if (el) el.textContent = `${pct}%`;
  }

  async savePos() {
    this.meta.pos = { ...this.pos };
    this.meta.opened = Date.now();
    try { await db.put('books', this.meta); } catch (_) { /* не критично */ }
  }

  step(dir) {
    let { p, s } = this.pos;
    if (dir > 0) {
      s += 1;
      while (p < this.paras.length && s >= this.paras[p].s.length) { p += 1; s = 0; }
      if (p >= this.paras.length) return false;
    } else {
      s -= 1;
      while (p >= 0 && s < 0) { p -= 1; s = p >= 0 ? this.paras[p].s.length - 1 : 0; }
      if (p < 0) return false;
    }
    this.pos = { p, s };
    return true;
  }

  nextTexts(n) {
    const save = this.pos;
    const out = [];
    for (let i = 0; i < n && this.step(1); i++) out.push(this.text());
    this.pos = save;
    return out;
  }

  // ----- чтение вслух -----
  async play() {
    if (this.playing) return;
    const eng = engine();
    if (eng.unlock) eng.unlock();
    this.playing = true;
    this.setPlayIcon();
    this.keepAwake(true);
    this.mediaSession();
    const gen = ++this.gen;
    if (eng === engines.supertonic && !eng.tts) {
      this.status('Загружаю голос Supertonic…');
      try {
        await prepareSupertonic((t) => this.status(t));
      } catch (e) {
        this.status('');
        toast(`Supertonic не загрузился: ${e.message}. Читаю голосом iPhone.`, 5000);
        settings.engine = 'system';
        saveSettings();
      }
      if (gen !== this.gen) return;
    }
    this.status('');
    this.loop(gen);
  }

  async loop(gen) {
    while (this.playing && gen === this.gen) {
      this.highlight();
      this.showTranslation();
      const eng = engine();
      const text = this.text();
      try {
        const [next1, next2] = this.nextTexts(2);
        eng.want([text, next1, next2]);        // остальные заготовки (после перехода по книге) пропускаются
        const speaking = eng.speak(text, (busy) => {   // сначала текущая фраза…
          if (gen === this.gen) this.status(busy ? 'Готовлю фразу…' : '');
        });
        eng.prefetch(next1);                   // …потом две следующие (встают в очередь за ней)
        eng.prefetch(next2);
        await speaking;
      } catch (e) {
        if (gen !== this.gen) return;
        console.error(e);
        toast(`Озвучка: ${e.message || e}`, 4000);
        this.pause();
        return;
      }
      if (gen !== this.gen || !this.playing) return;
      if (this.repeat) continue;
      if (!this.step(1)) { this.pause(); toast('Конец книги'); return; }
    }
  }

  pause() {
    this.playing = false;
    this.gen += 1;
    engines.system.stop();
    engines.supertonic.stop();
    this.setPlayIcon();
    this.keepAwake(false);
    this.savePos();
  }

  restart() {
    const was = this.playing;
    this.gen += 1;
    engines.system.stop();
    engines.supertonic.stop();
    this.highlight();
    this.showTranslation();
    if (was) { this.playing = false; this.play(); }
  }

  jumpTo(p, s) {
    this.pos = { p, s };
    this.userScrollAt = 0;
    this.restart();
  }

  setPlayIcon() {
    const b = $('#play');
    if (b) { b.innerHTML = icon(this.playing ? 'pause' : 'play'); b.setAttribute('aria-label', this.playing ? 'Пауза' : 'Читать вслух'); }
    if ('mediaSession' in navigator) navigator.mediaSession.playbackState = this.playing ? 'playing' : 'paused';
  }

  status(t) { const el = $('#status'); if (el) el.textContent = t; }

  async keepAwake(on) {
    try {
      if (on && settings.wake && 'wakeLock' in navigator && !this.wakeLock) {
        this.wakeLock = await navigator.wakeLock.request('screen');
        this.wakeLock.addEventListener('release', () => { this.wakeLock = null; });
      } else if (!on && this.wakeLock) {
        await this.wakeLock.release();
        this.wakeLock = null;
      }
    } catch (_) { /* экран может погаснуть — не страшно */ }
  }

  mediaSession() {
    if (!('mediaSession' in navigator)) return;
    try {
      navigator.mediaSession.metadata = new MediaMetadata({ title: this.meta.title, artist: this.meta.author || 'EchoReader' });
      navigator.mediaSession.setActionHandler('play', () => this.play());
      navigator.mediaSession.setActionHandler('pause', () => this.pause());
      navigator.mediaSession.setActionHandler('nexttrack', () => { if (this.step(1)) this.restart(); });
      navigator.mediaSession.setActionHandler('previoustrack', () => { if (this.step(-1)) this.restart(); });
    } catch (_) { /* не везде поддерживается */ }
  }

  async showTranslation() {
    const box = $('#tr');
    if (!box || !settings.autoTr) return;
    const text = this.text();
    const seq = ++this.trSeq;
    box.classList.toggle('hidden-tr', settings.hideTr);
    box.dataset.revealed = '';
    try {
      const t = await translateText(text, settings.tl);
      if (seq === this.trSeq) box.textContent = t;
    } catch (_) {
      if (seq === this.trSeq) box.textContent = navigator.onLine ? 'Перевод недоступен' : 'Нет интернета — перевод недоступен';
    }
  }

  bind() {
    $('#play').onclick = () => (this.playing ? this.pause() : this.play());
    $('#next').onclick = () => { if (this.step(1)) { this.userScrollAt = 0; this.restart(); } };
    $('#prev').onclick = () => { if (this.step(-1)) { this.userScrollAt = 0; this.restart(); } };
    $('#rep').onclick = (e) => {
      this.repeat = !this.repeat;
      e.currentTarget.classList.toggle('on', this.repeat);
      toast(this.repeat ? 'Повторяю текущую фразу' : 'Повтор выключен', 1500);
    };
    $('#rate').onclick = (e) => {
      const steps = [0.7, 0.8, 0.9, 1, 1.1, 1.25, 1.5];
      settings.rate = steps[(steps.indexOf(settings.rate) + 1) % steps.length] || 1;
      saveSettings();
      e.currentTarget.textContent = `${settings.rate}×`;
      if (this.playing) this.restart();
    };
    $('#tr').onclick = (e) => e.currentTarget.classList.remove('hidden-tr');
    this.page.addEventListener('click', (e) => this.onTap(e));
    this.observer = new IntersectionObserver((entries) => {
      if (entries.some((x) => x.isIntersecting)) this.renderMore(this.to + WINDOW_AFTER);
    }, { rootMargin: '1200px 0px' });
    const down = $('#more-down', this.page);
    if (down) this.observer.observe(down);
    this.onScroll = () => { this.userScrollAt = Date.now(); };
    window.addEventListener('touchmove', this.onScroll, { passive: true });
    window.addEventListener('wheel', this.onScroll, { passive: true });
    this.onVis = () => {
      if (document.visibilityState === 'visible' && this.playing) {
        // iOS останавливает речь в фоне — продолжаем с той же фразы
        this.keepAwake(false).then(() => this.keepAwake(true));
        this.restart();
      } else if (document.visibilityState === 'hidden') {
        this.savePos();
      }
    };
    document.addEventListener('visibilitychange', this.onVis);
  }

  destroy() {
    this.pause();
    this.observer?.disconnect();
    window.removeEventListener('touchmove', this.onScroll);
    window.removeEventListener('wheel', this.onScroll);
    document.removeEventListener('visibilitychange', this.onVis);
  }

  onTap(e) {
    const sEl = e.target.closest('.s');
    if (!sEl) return;
    const p = +sEl.dataset.p, s = +sEl.dataset.s;
    let word = null, range = null;
    const caret = document.caretRangeFromPoint ? document.caretRangeFromPoint(e.clientX, e.clientY)
      : (document.caretPositionFromPoint ? (() => {
        const cp = document.caretPositionFromPoint(e.clientX, e.clientY);
        if (!cp) return null;
        const r = document.createRange(); r.setStart(cp.offsetNode, cp.offset); return r;
      })() : null);
    if (caret && caret.startContainer.nodeType === Node.TEXT_NODE && sEl.contains(caret.startContainer)) {
      const node = caret.startContainer;
      word = wordAt(node.textContent, caret.startOffset);
      if (word) {
        const t = node.textContent;
        let a = caret.startOffset, b = caret.startOffset;
        const re = /[A-Za-zÀ-ÖØ-öø-ÿĀ-žА-Яа-яЁё0-9'’\-]/;
        while (a > 0 && re.test(t[a - 1])) a--;
        while (b < t.length && re.test(t[b])) b++;
        range = document.createRange();
        range.setStart(node, a);
        range.setEnd(node, b);
      }
    }
    if (word) {
      if (range) { try { const m = document.createElement('span'); m.className = 'w-hit'; range.surroundContents(m); } catch (_) { /* не страшно */ } }
      wordSheet(word, this.paras[p].s[s], { reader: this, p, s });
    } else {
      this.jumpTo(p, s);
    }
  }
}

let current = null;

async function renderReader(id) {
  const meta = await db.get('books', id);
  const text = await db.getBookText(id);
  if (!meta || !text) { location.hash = '#/library'; return; }
  current = new Reader(meta, text.paras);
  current.render();
  meta.opened = Date.now();
  db.put('books', meta);
}

// ---------- карточка слова ----------
async function wordSheet(word, sentence, ctx = {}) {
  const norm = normWord(word);
  const saved = (await db.byIndex('vocab', 'norm', norm)).length > 0;
  const hl = esc(sentence).replace(new RegExp(`(^|[^\\p{L}])(${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})(?![\\p{L}])`, 'u'), '$1<mark>$2</mark>');
  const s = openSheet(`<div class="word">${esc(word)} <button class="icon-btn" data-a="say" aria-label="Произнести">${icon('speaker')}</button></div>
    <div class="ipa" id="ipa"></div>
    <div id="wbody"><div style="padding:16px 0"><span class="spinner"></span></div></div>
    <div class="ctx">${hl}</div>
    <div class="ctx-tr" id="ctx-tr"></div>
    <div class="actions">
      <button class="btn ${saved ? '' : 'primary'}" data-a="save">${icon(saved ? 'check' : 'star')}${saved ? 'В словаре' : 'В словарь'}</button>
      <button class="btn" data-a="ctx">${icon('translate')}Перевод фразы</button>
      ${ctx.reader ? `<button class="btn ghost" data-a="from">${icon('play')}Читать отсюда</button>` : ''}
    </div>`);
  let info = null;
  let ctxTr = '';
  const showCtx = async () => {
    const box = $('#ctx-tr', s);
    box.innerHTML = '<span class="spinner"></span>';
    try { ctxTr = await translateText(sentence, settings.tl); box.textContent = ctxTr; } catch (e) { box.textContent = 'Перевод недоступен'; }
  };
  s.querySelector('[data-a=say]').onclick = () => speakWord(word, info);
  s.querySelector('[data-a=ctx]').onclick = showCtx;
  s.querySelector('[data-a=from]')?.addEventListener('click', () => { closeSheet(); ctx.reader.jumpTo(ctx.p, ctx.s); if (!ctx.reader.playing) ctx.reader.play(); });
  s.querySelector('[data-a=save]').onclick = async (e) => {
    const btn = e.currentTarget;
    if (btn.dataset.saved || saved) return;
    if (!ctxTr) { try { ctxTr = await translateText(sentence, settings.tl); } catch (_) { ctxTr = ''; } }
    await db.put('vocab', {
      term: word, norm, translation: info ? (info.entries[0]?.terms.slice(0, 3).join(', ') || info.translation) : '',
      ipa: info?.ipa || '', pos: info?.entries[0]?.pos || info?.definitions[0]?.pos || '',
      definition: info?.definitions[0]?.text || '', context: sentence, context_tr: ctxTr,
      book: current?.meta.title || '', added: Date.now(),
    });
    btn.dataset.saved = '1';
    btn.classList.remove('primary');
    btn.innerHTML = `${icon('check')}В словаре`;
    toast('Слово сохранено', 1400);
  };
  try {
    info = await lookupWord(word, settings.tl);
    if ($('#sheet').hidden) return;
    $('#ipa', s).textContent = info.ipa || '';
    $('#wbody', s).innerHTML = `<div class="main-tr">${esc(info.translation)}</div>
      ${info.entries.length ? `<div class="entries">${info.entries.map((d) => `<div><b>${esc(d.pos)}</b>${esc(d.terms.join(', '))}</div>`).join('')}</div>` : ''}
      ${info.definitions.length ? `<div class="defs">${info.definitions.map((d) => `<div><b>${esc(d.pos)}</b> ${esc(d.text)}${d.example ? `<i>${esc(d.example)}</i>` : ''}</div>`).join('')}</div>` : ''}`;
  } catch (e) {
    $('#wbody', s).innerHTML = `<div class="err">${navigator.onLine ? 'Переводчик не ответил. Попробуйте ещё раз.' : 'Нет интернета — перевод слова недоступен.'}</div>`;
  }
}

function speakWord(word, info) {
  if (info?.audio) {
    const a = new Audio();
    a.crossOrigin = 'anonymous';             // страница изолирована (COEP): чужое аудио — только через CORS
    a.src = info.audio;
    a.play().catch(() => engines.system.speak(word).catch(() => {}));
    return;
  }
  const e = engine();
  if (e === engines.supertonic && !e.tts) engines.system.speak(word).catch(() => {});
  else e.speak(word).catch(() => {});
}

// ---------- словарь ----------
async function renderVocab() {
  setTabs('vocab');
  document.body.classList.remove('reader-mode');
  const items = (await db.all('vocab')).sort((a, b) => b.added - a.added);
  app().innerHTML = `<div class="screen">
    <h1>Словарь</h1>
    <p class="sub">${items.length ? `${items.length} ${plural(items.length, 'слово', 'слова', 'слов')} с примерами из книг` : 'Нажмите на слово в книге и сохраните его звёздочкой.'}</p>
    ${items.length ? `<div class="toolbar">
      <button class="btn small" id="export">${icon('share')}Экспорт для Anki (TSV)</button>
    </div>
    <input class="search" id="q" type="search" placeholder="Поиск по словам и переводам" autocomplete="off">` : ''}
    <div class="vocab-list" id="vlist"></div>
  </div>`;
  const list = $('#vlist');
  const draw = (q = '') => {
    const ql = q.trim().toLowerCase();
    const shown = ql ? items.filter((v) => `${v.term} ${v.translation} ${v.context}`.toLowerCase().includes(ql)) : items;
    list.innerHTML = shown.map((v) => {
      const ctxHtml = esc(v.context).replace(new RegExp(`(^|[^\\p{L}])(${esc(v.term).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})(?![\\p{L}])`, 'iu'), '$1<mark>$2</mark>');
      return `<div class="vitem" data-id="${v.id}">
        <div class="top"><span class="term">${esc(v.term)}</span>
          <button class="icon-btn" data-say aria-label="Произнести">${icon('speaker')}</button>
          <span style="flex:1"></span>
          <button class="icon-btn" data-del aria-label="Удалить">${icon('trash')}</button></div>
        <div class="vtr">${esc(v.translation)}${v.ipa ? ` <span style="color:var(--dim)">${esc(v.ipa)}</span>` : ''}</div>
        ${v.context ? `<div class="vctx">${ctxHtml}</div>` : ''}
        ${v.context_tr ? `<div class="vsrc">${esc(v.context_tr)}</div>` : ''}
        ${v.book ? `<div class="vsrc">${esc(v.book)}</div>` : ''}
      </div>`;
    }).join('');
  };
  draw();
  $('#q')?.addEventListener('input', (e) => draw(e.target.value));
  list.addEventListener('click', async (e) => {
    const item = e.target.closest('.vitem');
    if (!item) return;
    const v = items.find((x) => x.id === +item.dataset.id);
    if (e.target.closest('[data-say]')) speakWord(v.term, null);
    if (e.target.closest('[data-del]')) {
      await db.del('vocab', v.id);
      items.splice(items.indexOf(v), 1);
      item.remove();
      toast(`Удалено: ${v.term}`, 1400);
    }
  });
  $('#export')?.addEventListener('click', () => exportTsv(items));
}

function plural(n, one, few, many) {
  const m10 = n % 10, m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 10 || m100 >= 20)) return few;
  return many;
}

export function vocabTsv(items) {
  const clean = (s) => String(s || '').replace(/[\t\r\n]+/g, ' ').trim();
  return items.map((v) => [v.term, v.translation, v.context, v.context_tr, v.ipa, v.book].map(clean).join('\t')).join('\n') + '\n';
}

async function exportTsv(items) {
  const blob = new Blob([vocabTsv(items)], { type: 'text/tab-separated-values' });
  const name = `echoreader-words-${new Date().toISOString().slice(0, 10)}.tsv`;
  const file = new File([blob], name, { type: 'text/tab-separated-values' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: 'Слова EchoReader' }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
}

// ---------- настройки ----------
let logListener = null;
async function renderSettings() {
  setTabs('settings');
  document.body.classList.remove('reader-mode');
  const voices = await SystemVoice.voices();
  const st = engines.supertonic;
  const cached = !st.tts && settings.engine === 'supertonic' ? await modelCached() : false;
  const log = stLogRead();
  const seg = (name, opts) => `<div class="seg" data-seg="${name}">${opts.map(([v, l]) => `<button data-v="${v}" class="${String(settings[name]) === String(v) ? 'on' : ''}">${l}</button>`).join('')}</div>`;
  const sw = (name) => `<label class="switch"><input type="checkbox" data-sw="${name}" ${settings[name] ? 'checked' : ''}><span></span></label>`;
  app().innerHTML = `<div class="screen">
    <h1>Настройки</h1>
    <div class="section-title">Голос</div>
    <div class="group">
      <div class="field stack"><div class="lbl">Озвучка<small>Голоса iPhone работают сразу. Supertonic — нейросетевой голос, скачивается один раз.</small></div>
        ${seg('engine', [['system', 'iPhone'], ['supertonic', 'Supertonic']])}</div>
      <div class="field stack" ${settings.engine === 'system' ? '' : 'hidden'}><label for="sysv">Голос iPhone<small>Лучшие голоса («Улучшенный») скачиваются в Настройках iOS → Универсальный доступ → Устное содержимое → Голоса.</small></label>
        <select id="sysv"><option value="">Автоматически</option>${voices.map((v) => `<option value="${esc(v.voiceURI)}" ${v.voiceURI === settings.sysVoice ? 'selected' : ''}>${esc(v.name)} (${esc(v.lang)})</option>`).join('')}</select></div>
      <div class="field" ${settings.engine === 'supertonic' ? '' : 'hidden'}><label for="stv">Голос Supertonic</label>
        <select id="stv">${Object.entries(SUPERTONIC_VOICES).map(([k, l]) => `<option value="${k}" ${k === settings.stVoice ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
      <div class="field" ${settings.engine === 'supertonic' ? '' : 'hidden'}><div class="lbl">Модель Supertonic<small class="st-status" id="st-status">${st.tts ? `Готова (${st.backend})` : stCrashed
          ? 'Прошлая загрузка не поместилась в память и закрыла страницу. Можно попробовать ещё раз — закройте другие вкладки и приложения.'
          : cached ? 'Скачана. После каждого запуска приложения её нужно загрузить в память — секунд 10–20, без интернета.'
            : 'Не скачана. На iPhone — облегчённая версия (~190 МБ), лучше по Wi-Fi; потом работает без интернета.'}</small></div>
        <button class="btn small" id="st-load">${st.tts ? 'Проверить' : cached ? 'Загрузить' : 'Скачать'}</button></div>
      <div class="field stack" ${settings.engine === 'supertonic' ? '' : 'hidden'}><div class="lbl">Качество Supertonic<small>Больше шагов — чище звук, но дольше подготовка фразы.</small></div>
        ${seg('stSteps', [[3, 'Быстро'], [5, 'Норма'], [8, 'Лучше']])}</div>
      <div class="field"><div class="lbl">Скорость чтения</div>${seg('rate', [[0.8, '0.8'], [0.9, '0.9'], [1, '1'], [1.1, '1.1'], [1.25, '1.25']])}</div>
      <div class="field"><div class="lbl">Не гасить экран во время чтения<small>iOS не даёт веб-приложениям говорить при заблокированном экране.</small></div>${sw('wake')}</div>
    </div>
    <div class="note"><button class="btn small" id="test-voice">${icon('speaker')}Проверить голос</button></div>

    <div class="section-title">Перевод</div>
    <div class="group">
      <div class="field"><div class="lbl">Переводить фразу, которую читает голос</div>${sw('autoTr')}</div>
      <div class="field"><div class="lbl">Режим тренировки<small>Перевод фразы размыт, пока не коснёшься его — сначала попробуй понять сам.</small></div>${sw('hideTr')}</div>
      <div class="field"><label for="tl">Язык перевода</label>
        <select id="tl">${Object.entries(LANGS).map(([k, l]) => `<option value="${k}" ${k === settings.tl ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
    </div>

    <div class="section-title">Экран</div>
    <div class="group">
      <div class="field"><div class="lbl">Тема</div>${seg('theme', [['dark', 'Тёмная'], ['sepia', 'Сепия'], ['light', 'Светлая']])}</div>
      <div class="field"><div class="lbl">Размер текста<small id="font-v">${settings.font} px</small></div>
        <input type="range" min="15" max="28" step="1" value="${settings.font}" id="font"></div>
    </div>

    <div class="section-title">О приложении</div>
    <div class="group">
      <div class="field"><div class="lbl">EchoReader ${VERSION}<small>${isStandalone() ? 'Установлено на экран «Домой».' : 'Откройте в Safari → «Поделиться» → «На экран „Домой“».'}</small></div></div>
      <div class="field"><div class="lbl">Хранилище<small id="storage">…</small></div></div>
      <div class="field" id="st-cache-row" hidden><div class="lbl">Голос Supertonic на телефоне<small id="st-cache">…</small></div>
        <button class="btn small" id="st-del" style="color:var(--bad)">Удалить</button></div>
    </div>
    <p class="note">Книги и словарь хранятся только на этом устройстве. Для перевода нужен интернет; уже переведённые слова и фразы открываются и без него.</p>

    <details class="debug" id="debug-box" ${localStorage.getItem('er.debugOpen') ? 'open' : ''}>
      <summary class="section-title" style="cursor:pointer">Для отладки</summary>
      <div class="group">
        <div class="field"><div class="lbl">Движок Supertonic<small>${self.crossOriginIsolated ? `Изоляция страницы включена · потоков: ${threadCount()}` : (isIOS() ? 'Один поток: на iPhone в 4 потока синтез медленнее и страница падает' : 'Один поток: многопоточность включится со следующего запуска приложения')}${localStorage.getItem('er.noThreads') ? ' · многопоточность отключена после сбоя' : ''}</small></div>
          ${localStorage.getItem('er.noThreads') ? '<button class="btn small" id="threads-reset">Снова попробовать</button>' : ''}</div>
      <div class="field stack" ${isIOS() ? '' : 'hidden'}><div class="lbl">Где считать голос<small>«Процессор» — стабильно. На видеокарте быстрее, но в Safari на iPhone видеокарта вместе со звуком роняет страницу. Если между фразами паузы — поставьте качество «Быстро». После смены приложение перезапустится.</small></div>
        ${seg('stDevice', [['cpu', 'Процессор'], ['hybrid', 'Гибрид'], ['gpu', 'Видеокарта']])}</div>
      <div class="field" ${settings.engine === 'supertonic' ? '' : 'hidden'}><div class="lbl">Тест памяти<small id="mt-status">Для отладки падений. «Без звука»: минута покоя и 10 фраз. «Звук»: 8 фраз вслух через &lt;audio&gt;. «Звук 2»: то же через Web Audio. Итог — в «Журнале загрузки».</small></div>
        <div style="display:flex;flex-direction:column;gap:6px"><button class="btn small" id="mt-run">Без звука</button><button class="btn small" id="mt-audio">Звук</button><button class="btn small" id="mt-audio2">Звук 2</button></div></div>
        <div class="field stack"><div class="lbl">Журнал загрузки голоса
          <details style="margin-top:6px" ${localStorage.getItem('er.logOpen') ? 'open' : ''} id="st-log-box"><summary style="font-size:13px;color:var(--dim)">Показать</summary><pre id="st-log" style="font-size:11px;white-space:pre-wrap;color:var(--dim);margin:6px 0 0">${esc(log.join('\n')) || 'пусто'}</pre></details></div></div>
      </div>
    </details>
  </div>`;

  app().querySelectorAll('[data-seg]').forEach((g) => g.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const name = g.dataset.seg;
    const raw = b.dataset.v;
    const before = settings[name];
    settings[name] = typeof DEFAULTS[name] === 'number' ? +raw : raw;
    saveSettings();
    // модель уже загружена в другом режиме — перезапуск, чтобы старая не висела в памяти
    if (name === 'stDevice' && before !== settings[name] && engines.supertonic.tts) { location.reload(); return; }
    applyLook();
    renderSettings();
  }));
  app().querySelectorAll('[data-sw]').forEach((i) => i.addEventListener('change', () => { settings[i.dataset.sw] = i.checked; saveSettings(); }));
  $('#sysv')?.addEventListener('change', (e) => { settings.sysVoice = e.target.value; saveSettings(); });
  $('#stv')?.addEventListener('change', (e) => { settings.stVoice = e.target.value; saveSettings(); });
  $('#tl').addEventListener('change', (e) => { settings.tl = e.target.value; saveSettings(); });
  $('#font').addEventListener('input', (e) => { settings.font = +e.target.value; $('#font-v').textContent = `${settings.font} px`; applyLook(); saveSettings(); });
  $('#st-load')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    st.unlock();
    const status = $('#st-status');
    try {
      await prepareSupertonic((t) => { if (t) status.textContent = t; });
      status.textContent = `Готова (${st.backend}). Проверяю…`;
      btn.textContent = 'Проверить';
      await st.speak('Hello! I will read your books aloud.');
      status.textContent = `Готова (${st.backend})`;
      db.requestPersist();
    } catch (err) {
      console.error(err);
      status.textContent = `Ошибка: ${err.message}`;
    }
    btn.disabled = false;
  });
  $('#debug-box')?.addEventListener('toggle', (e) => {
    if (e.currentTarget.open) localStorage.setItem('er.debugOpen', '1'); else localStorage.removeItem('er.debugOpen');
  });
  $('#threads-reset')?.addEventListener('click', () => { localStorage.removeItem('er.noThreads'); location.reload(); });
  $('#st-log-box')?.addEventListener('toggle', (e) => {
    if (e.currentTarget.open) localStorage.setItem('er.logOpen', '1'); else localStorage.removeItem('er.logOpen');
  });
  if (logListener) window.removeEventListener('er-stlog', logListener);
  logListener = () => { const pre = $('#st-log'); if (pre) pre.textContent = stLogRead().join('\n'); };
  window.addEventListener('er-stlog', logListener);
  const runTest = async (btn, fn, withSound, mode = 'element') => {
    btn.disabled = true;
    st.audioMode = mode;
    st.device = settings.stDevice || 'cpu';
    st.steps = settings.stSteps;
    if (withSound) st.unlock();          // звук разблокируем только в тесте звука
    localStorage.setItem('er.logOpen', '1');
    $('#st-log-box')?.setAttribute('open', '');
    $('#debug-box')?.setAttribute('open', '');
    const status = $('#mt-status');
    try {
      st.voice = settings.stVoice;
      await fn(st, (t) => { if (t) status.textContent = t; });
      status.textContent = 'Тест пройден — пришлите скриншот журнала';
    } catch (err) {
      stLog(`ТЕСТ: ошибка ${err?.message || err}`);
      status.textContent = `Ошибка: ${err?.message || err}`;
    }
    btn.disabled = false;
    if (!$('#st-log')) renderSettings();
  };
  $('#mt-run')?.addEventListener('click', (e) => runTest(e.currentTarget, memoryTest, false));
  $('#mt-audio')?.addEventListener('click', (e) => runTest(e.currentTarget, audioTest, true, 'element'));
  $('#mt-audio2')?.addEventListener('click', (e) => runTest(e.currentTarget, audioTest, true, 'webaudio'));
  $('#test-voice').addEventListener('click', async () => {
    const e = engine();
    if (e.unlock) e.unlock();
    if (e === engines.supertonic && !e.tts) { toast('Сначала скачайте модель Supertonic'); return; }
    try { await e.speak('The dream that he had would come true.'); } catch (err) { toast(`Озвучка: ${err.message}`); }
  });
  modelCacheInfo().then((info) => {
    if (!info.files || !$('#st-cache-row')) return;
    $('#st-cache-row').hidden = false;
    $('#st-cache').textContent = info.bytes ? `${Math.round(info.bytes / 1048576)} МБ · книги и словарь это не затронет` : 'Книги и словарь это не затронет';
  });
  $('#st-del').addEventListener('click', () => {
    const s = openSheet(`<div class="word" style="font-size:20px">Удалить голос Supertonic?</div>
      <p class="ipa" style="line-height:1.45">Освободится место на телефоне. Книги, словарь и голоса iPhone останутся. Чтобы снова слушать Supertonic, его нужно будет скачать (~190 МБ).</p>
      <div class="actions"><button class="btn" data-a="cancel">Отмена</button>
      <button class="btn" data-a="del" style="color:var(--bad)">${icon('trash')}Удалить</button></div>`);
    s.querySelector('[data-a=cancel]').onclick = closeSheet;
    s.querySelector('[data-a=del]').onclick = async () => {
      engines.supertonic.stop();
      engines.supertonic.tts = null;
      engines.supertonic.style = null;
      engines.supertonic.styleName = '';
      await deleteModelCache();
      if (settings.engine === 'supertonic') { settings.engine = 'system'; saveSettings(); }
      closeSheet();
      toast('Голос Supertonic удалён');
      renderSettings();
    };
  });
  if (navigator.storage?.estimate) {
    const est = await navigator.storage.estimate();
    const persisted = navigator.storage.persisted ? await navigator.storage.persisted() : false;
    const el = $('#storage');
    if (el) el.textContent = `Занято ${(est.usage / 1048576).toFixed(1)} МБ${persisted ? ' · защищено от очистки' : ''}`;
  }
}

// ---------- маршруты ----------
async function route() {
  closeSheet();
  if (current) { current.destroy(); current = null; }
  window.scrollTo(0, 0);
  const h = location.hash || '#/library';
  const m = h.match(/^#\/read\/(.+)$/);
  try {
    if (m) await renderReader(decodeURIComponent(m[1]));
    else if (h.startsWith('#/vocab')) await renderVocab();
    else if (h.startsWith('#/settings')) await renderSettings();
    else await renderLibrary();
  } catch (e) {
    console.error(e);
    app().innerHTML = `<div class="screen"><h1>Ошибка</h1><p class="sub">${esc(e.message)}</p><a class="btn" href="#/library">К книгам</a></div>`;
  }
}

function init() {
  // файлы приложения из разных версий (браузер отдал старый tts.js из своего кэша) — чистим и перезапускаемся
  if (TTS_VERSION !== VERSION) {
    if (!sessionStorage.getItem('er.fixVersion')) {
      sessionStorage.setItem('er.fixVersion', '1');
      caches.keys()
        .then((keys) => Promise.all(keys.filter((k) => k !== 'er-models').map((k) => caches.delete(k))))
        .catch(() => {})
        .finally(() => location.reload());
      return;
    }
    console.warn(`версии не совпадают: app ${VERSION}, tts ${TTS_VERSION}`);
  } else {
    sessionStorage.removeItem('er.fixVersion');
  }
  applyLook();
  if (stCrashed && settings.engine === 'supertonic' && !sessionStorage.getItem('er.stNoticed')) {
    settings.engine = 'system';
    saveSettings();
    sessionStorage.setItem('er.stNoticed', '1');
    setTimeout(() => toast('Supertonic не поместился в память и закрыл страницу. Включены голоса iPhone.', 6000), 400);
  }
  document.querySelectorAll('[data-icon]').forEach((n) => { n.outerHTML = icon(n.dataset.icon); });
  $('#sheet-backdrop').addEventListener('click', closeSheet);
  window.addEventListener('hashchange', route);
  // книга, отправленная в приложение через «Поделиться»/«Открыть в» (где поддерживается)
  if ('launchQueue' in window) {
    window.launchQueue.setConsumer(async (params) => {
      const files = await Promise.all((params.files || []).map((h) => h.getFile()));
      if (files.length) importFiles(files);
    });
  }
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    // новая версия приложения скачалась — перезагружаемся сразу (кроме момента, когда идёт чтение вслух),
    // чтобы не работать на старой версии до следующего запуска
    const hadController = !!navigator.serviceWorker.controller;
    let reloading = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController || reloading) return;
      if (current?.playing) { toast('Вышло обновление — перезапустите приложение после чтения', 5000); return; }
      reloading = true;
      location.reload();
    });
    navigator.serviceWorker.register('sw.js').then((reg) => {
      reg.update().catch(() => {});
      reg.addEventListener('updatefound', () => {
        const w = reg.installing;
        w?.addEventListener('statechange', () => {
          if (w.state === 'installed' && navigator.serviceWorker.controller) toast('Обновление установлено — перезапустите приложение', 5000);
        });
      });
    }).catch(() => {});
  }
  route();
  preloadSupertonic();
}

// Supertonic выбран и уже скачан — загружаем его в память в фоне сразу при запуске,
// пока человек выбирает книгу: к нажатию ▶ голос обычно уже готов.
async function preloadSupertonic() {
  if (settings.engine !== 'supertonic' || stCrashed || engines.supertonic.tts) return;
  if (!(await modelCached())) return;
  await new Promise((r) => setTimeout(r, 1500));      // сначала дать открыться экрану
  if (settings.engine !== 'supertonic' || engines.supertonic.tts) return;
  try {
    await prepareSupertonic((t) => { if (current) current.status(t); });
    if (current && !current.playing) current.status('');
  } catch (e) {
    console.warn('Supertonic: фоновая загрузка не удалась', e);
  }
}

window.__echoreader = { settings, engines, db, get reader() { return current; } };   // для тестов и отладки
init();

// Читалка: текст, место в книге, чтение вслух с подсветкой, перевод текущей фразы.
import * as db from './db.js';
import * as dict from './dict.js';
import * as lexicon from './lexicon.js';
import * as stats from './stats.js';
import { MODES, applyLook, saveSettings, settings } from './settings.js';
import { buildToc, isRussian, readable, spoken, wordIndexAt, wordsOf } from './text.js';
import { cachedText, translateAhead, translateText } from './translate.js';
import { BookVoice } from './tts.js';
import { canOffer, getTranslator } from './phone-translator.js';
import { engine, engines, prepareSupertonic, silence } from './voice.js';
import { openCard } from './card.js';
import { contentsSheet, lookSheet, voiceSheet } from './reader-sheets.js';
import { $, $$, app, closeSheet, esc, icon, isIOS, setTabs, sheetOpen, time, toast } from './ui.js';

const BEFORE = 20, AFTER = 90;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class Reader {
  constructor(meta, text) {
    this.meta = meta;
    this.paras = text.paras;
    this.toc = text.toc || [];
    // знаков до каждого абзаца: проценты и минуты считаем по объёму текста, а не по числу абзацев
    this.cum = new Uint32Array(this.paras.length + 1);
    this.paras.forEach((p, i) => { let n = 0; if (readable(p)) for (const s of p.s) n += s.length + 1; this.cum[i + 1] = this.cum[i] + n; });
    this.pos = this.clamp(meta.pos);
    this.home = { ...this.pos };
    this.playing = false;
    this.cur = false;                       // выделена ли текущая фраза (после голоса, перехода, касания)
    this.gen = 0;
    this.from = this.to = 0;
    this.trSeq = 0;
    this.touchedAt = Date.now();
    this.scrolledAt = 0;
    this.autoUntil = 0;
    this.sleepAt = 0;
    this.sleepChapter = -1;
    this.furthest = this.charsAt(this.pos);
    this.off = new AbortController();
    if (meta.audio) {
      const clips = [];
      this.paras.forEach((p, i) => p.a?.forEach((a, j) => clips.push({ p: i, s: j, f: a[0], a: a[1], b: a[2] })));
      if (clips.length) this.record = new BookVoice(clips, (n) => db.bookSound(meta.id, n));
    }
  }

  clamp(pos) {
    const p = Math.max(0, Math.min(pos?.p || 0, this.paras.length - 1));
    return { p, s: Math.max(0, Math.min(pos?.s || 0, this.paras[p].s.length - 1)) };
  }

  // ---------- место в книге ----------
  charsAt({ p, s }) { let n = this.cum[p]; if (readable(this.paras[p])) for (let j = 0; j < s; j++) n += this.paras[p].s[j].length + 1; return n; }
  get total() { return this.cum[this.paras.length] || 1; }
  pct(pos = this.pos) {
    const last = pos.p >= this.lastReadable();
    return last && pos.s >= this.paras[pos.p].s.length - 1 ? 100 : (this.charsAt(pos) / this.total) * 100;
  }
  lastReadable() { if (this._last === undefined) { let i = this.paras.length - 1; while (i > 0 && !readable(this.paras[i])) i--; this._last = i; } return this._last; }
  posAt(pct) {
    const want = (pct / 100) * this.total;
    let lo = 0, hi = this.paras.length - 1;
    while (lo < hi) { const m = (lo + hi + 1) >> 1; if (this.cum[m] <= want) lo = m; else hi = m - 1; }
    return { p: lo, s: 0 };
  }
  chapter(p = this.pos.p) {
    let lo = 0, hi = this.toc.length - 1;
    if (hi < 0 || this.toc[0].p > p) return -1;
    while (lo < hi) { const m = (lo + hi + 1) >> 1; if (this.toc[m].p <= p) lo = m; else hi = m - 1; }
    return lo;
  }
  chapterEnd(i) { return this.toc[i + 1]?.p ?? this.paras.length; }
  chapterName(p = this.pos.p) { const i = this.chapter(p); return i < 0 ? '' : this.toc[i].t; }
  words(chars) { return (chars / this.total) * (this.meta.words || this.total / 5.7); }
  /** Слов в минуту: своя скорость, когда она уже известна; у голоса — его собственная. */
  speed() { return this.playing || this.record ? 150 * settings.rate : this.wpm || 130; }

  // ---------- экран ----------
  render() {
    setTabs(null);
    document.body.classList.remove('quiet');
    app().innerHTML = `<div class="reader">
      <header class="reader-top">
        <a class="icon-btn" href="#/library" aria-label="К книгам">${icon('back')}</a>
        <button class="where" id="where" aria-label="Содержание, поиск, закладки"><b id="chap"></b><span id="left"></span></button>
        <button class="icon-btn" id="look" aria-label="Вид текста">${icon('look')}</button>
        <button class="icon-btn" id="toc" aria-label="Содержание и поиск">${icon('list')}</button>
      </header>
      <article class="page" id="page" lang="en"></article>
      <button class="chip" id="backto" hidden></button>
      <footer class="player">
        <div class="tr" id="tr" hidden><p id="trt" lang="${settings.tl}"></p><button class="icon-btn" id="eye"></button></div>
        <div class="echo" id="echo" hidden><i></i><span>Повторите вслух</span></div>
        <div class="row">
          <button class="icon-btn" id="mode"></button>
          <button class="icon-btn" id="prev" aria-label="Предыдущая фраза">${icon('prev')}</button>
          <button class="play" id="play" aria-label="Читать вслух">${icon('play')}</button>
          <button class="icon-btn" id="next" aria-label="Следующая фраза">${icon('next')}</button>
          <button class="icon-btn rate" id="rate" aria-label="Скорость и голос"></button>
        </div>
        <div class="status-line" id="status" role="status"></div>
      </footer>
      <div class="thin" id="thin" aria-hidden="true"></div>
    </div>`;
    this.page = $('#page');
    this.window(this.pos.p);
    this.buttons();
    this.where();
    this.bind();
    // высота панели меняется вместе с длиной перевода: по ней стоят кнопка «Вернуться» и нижний отступ
    this.size = new ResizeObserver(() => { const h = $('.player')?.offsetHeight; if (h) document.documentElement.style.setProperty('--player', `${h}px`); });
    this.size.observe($('.player'));
    this.scrollTo(this.pos, 'auto');
    this.record?.load(this.pos.p, this.pos.s).catch(() => {});
    if (!localStorage.getItem('er.hint')) { localStorage.setItem('er.hint', '1'); toast('Нажмите слово, чтобы узнать значение. Задержите палец — будет вся фраза', 8000); }
    stats.total().then((t) => { if (t.s > 600) { this.wpm = Math.max(60, Math.min(300, t.w / (t.s / 60))); this.where(); } });
  }

  buttons() {
    const m = MODES[settings.mode] || MODES.flow, b = $('#mode');
    b.innerHTML = icon(settings.mode === 'flow' ? 'repeat' : m.icon);
    b.classList.toggle('on', settings.mode !== 'flow');
    b.setAttribute('aria-label', `Как читать: ${m.name.toLowerCase()}`);
    $('#rate').textContent = `${String(settings.rate).replace('.', ',')}×`;
    $('#eye').innerHTML = icon(settings.hideTr ? 'eyeOff' : 'eye');
    $('#eye').setAttribute('aria-label', settings.hideTr ? 'Показывать перевод сразу' : 'Прятать перевод: сначала понять самому');
  }

  sentence(text) {
    if (settings.marks === 'none') return esc(text);
    const ws = wordsOf(text), cls = ws.map((x) => lexicon.mark(x.w));
    if (lexicon.hasPhrases() && dict.phrasals) for (const g of dict.phrasals.groups(text)) if (lexicon.savedPhrase(g.key)) g.words.forEach((i) => { cls[i] = 'saved'; });
    if (!cls.some(Boolean)) return esc(text);
    let out = '', at = 0;
    ws.forEach((x, i) => { if (cls[i]) { out += `${esc(text.slice(at, x.a))}<b class="${cls[i]}">${esc(text.slice(x.a, x.b))}</b>`; at = x.b; } });
    return out + esc(text.slice(at));
  }
  paragraph(i) {
    const p = this.paras[i];
    if (p.sep) return `<p data-p="${i}" class="sep">${/\d/.test(p.s[0]) ? esc(p.s[0].replace(/[·•\s]+/g, ' ').trim()) : '⁂'}</p>`;
    if (p.img !== undefined) return `<p data-p="${i}" class="pic"><img data-img="${p.img}" width="${p.w}" height="${p.hh}" alt="${esc(p.s[0])}"${p.k ? ` style="width:${p.k}%"` : ''}></p>`;
    if (p.ru) return `<p data-p="${i}" class="ru" lang="ru">${esc(p.s.join(' '))}</p>`;
    const marks = (this.meta.marks || []).filter((m) => m.p === i).map((m) => m.s);
    return `<p data-p="${i}"${p.h ? ' class="h"' : ''}>${p.s.map((s, j) => `<span class="s${marks.includes(j) ? ' mk' : ''}" data-s="${j}">${this.sentence(s)}</span>`).join(' ')}</p>`;
  }

  /** Показать окно текста вокруг абзаца p. */
  window(p) {
    this.page.innerHTML = '<div id="up"></div><div id="down"></div>';
    this.from = this.to = Math.max(0, p - BEFORE);
    this.more(p + AFTER);
    this.watch?.disconnect();
    this.watch = new IntersectionObserver((list) => {
      for (const x of list) if (x.isIntersecting) { if (x.target.id === 'down') this.more(this.to + AFTER); else this.earlier(); }
    }, { rootMargin: '1400px 0px' });
    this.watch.observe($('#down', this.page));
    // верх — только после первой прокрутки к месту: иначе текст выше добавится раньше времени
    setTimeout(() => { const up = $('#up', this.page); if (up) this.watch.observe(up); }, 300);
  }
  more(until) {
    const end = Math.min(this.paras.length, until);
    let html = '';
    for (let i = this.to; i < end; i++) html += this.paragraph(i);
    if (html) $('#down', this.page).insertAdjacentHTML('beforebegin', html);
    this.to = Math.max(this.to, end);
    this.pictures();
    if (this.to >= this.paras.length && !$('.fin', this.page)) $('#down', this.page).insertAdjacentHTML('beforebegin', '<p class="fin">Конец книги</p>');
  }
  earlier(n = 60) {
    if (!this.from) return;
    const first = $(`[data-p="${this.from}"]`, this.page), top = first.getBoundingClientRect().top;
    const from = Math.max(0, this.from - n);
    let html = '';
    for (let i = from; i < this.from; i++) html += this.paragraph(i);
    $('#up', this.page).insertAdjacentHTML('afterend', html);
    this.from = from;
    this.pictures();
    this.autoUntil = Date.now() + 200;
    window.scrollBy(0, first.getBoundingClientRect().top - top);
    const up = $('#up', this.page);
    this.watch.unobserve(up);
    if (this.from) this.watch.observe(up);
  }
  /** Картинки берутся из хранилища, когда их абзац появился на странице; место под них известно заранее. */
  pictures() {
    for (const el of $$('img[data-img]:not([data-on])', this.page)) {
      const n = el.dataset.img;
      el.dataset.on = '1';
      (this.pics ||= new Map()).get(n) || this.pics.set(n, db.bookPicture(this.meta.id, n).then((b) => (b ? URL.createObjectURL(b) : '')));
      this.pics.get(n).then((u) => { if (u) el.src = u; else el.parentElement.remove(); }).catch(() => el.parentElement?.remove());
    }
  }
  /** Отметки слов изменились — обновить то, что на экране. */
  remark() {
    for (const el of $$('.s', this.page)) {
      const p = +el.parentElement.dataset.p, html = this.sentence(this.paras[p].s[+el.dataset.s]);
      if (el.innerHTML !== html) el.innerHTML = html;
    }
  }

  el(pos = this.pos) { return $(`[data-p="${pos.p}"] > [data-s="${pos.s}"]`, this.page) || $(`[data-p="${pos.p}"]`, this.page); }
  text(pos = this.pos) { return this.paras[pos.p]?.s[pos.s] || ''; }

  scrollTo(pos, behavior = 'smooth') {
    if (pos.p < this.from || pos.p >= this.to) { if (pos.p >= this.to && pos.p < this.to + 150) this.more(pos.p + AFTER); else this.window(pos.p); }
    const el = this.el(pos);
    if (!el) return;
    this.autoUntil = Date.now() + (behavior === 'auto' ? 250 : 900);
    window.scrollTo({ top: Math.max(0, window.scrollY + el.getBoundingClientRect().top - window.innerHeight * 0.24), behavior });
  }
  /** Подвинуть текст, только если фраза ушла вниз или за край: страница не дёргается на каждой фразе. */
  keepInSight() {
    if (Date.now() - this.scrolledAt < 5000) return;
    const el = this.el();
    if (!el || !el.isConnected) { this.scrollTo(this.pos); return; }
    const r = el.getBoundingClientRect(), bottom = window.innerHeight - ($('.player')?.offsetHeight || 0);
    if (r.top < 80 || r.bottom > bottom - 24 || r.top > bottom * 0.72) this.scrollTo(this.pos, matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth');
  }

  highlight(on = true) {
    $$('.s.cur', this.page).forEach((n) => n.classList.remove('cur'));
    this.cur = on;
    if (!on) return;
    if (this.pos.p < this.from || this.pos.p >= this.to) this.scrollTo(this.pos, 'auto');
    this.el()?.classList.add('cur');
  }

  /** Глава, проценты и сколько осталось. */
  where() {
    if (!$('#chap')) return;
    const i = this.chapter(), pct = this.pct(), at = this.charsAt(this.pos);
    const end = i < 0 ? this.total : this.cum[this.chapterEnd(i)];
    const left = this.words(Math.max(0, end - at)) / this.speed();
    $('#chap').textContent = i < 0 ? this.meta.title : this.toc[i].t;
    const shown = pct >= 99.95 ? 'прочитано' : `${pct < 10 && pct > 0 && this.meta.words > 60000 ? pct.toFixed(1).replace('.', ',') : Math.floor(pct)} %`;
    $('#left').textContent = pct >= 99.95 ? 'книга прочитана' : `${shown}, ${i < 0 || this.toc.length < 2 ? 'до конца' : 'до конца главы'} ${time(left)}`;
    $('#thin').textContent = `${i < 0 ? '' : `${this.toc[i].t.slice(0, 42)}  `}${shown}`;
  }

  setPos(p, s) {
    if (p === this.pos.p && s === this.pos.s) return;
    this.pos = { p, s };
    const at = this.charsAt(this.pos), gain = this.words(at - this.furthest);
    if (gain > 0) { if (gain < 400) stats.add('w', Math.round(gain)); this.furthest = at; }
    this.where();
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.savePos(), 700);
    clearTimeout(this.homeTimer);
    this.homeTimer = setTimeout(() => { this.home = { ...this.pos }; }, 8000);
  }
  async savePos() {
    clearTimeout(this.saveTimer);
    Object.assign(this.meta, { pos: { ...this.pos }, pct: Math.round(this.pct() * 10) / 10, where: this.chapterName(), opened: Date.now() });
    try { await db.put('books', this.meta); } catch (e) { if (e?.name === 'QuotaExceededError') toast('Место в книге не сохранилось: на телефоне нет места', 5000); }
  }

  /** Чтение глазами: место в книге — первая фраза на экране. */
  track() {
    if (this.playing || !this.page?.isConnected) return;
    const top = document.body.classList.contains('quiet') ? 30 : 76;
    if (this.cur) {                                              // выделенная фраза ещё видна — место не меняем
      const r = this.el()?.getBoundingClientRect();
      if (r && r.bottom > top && r.top < window.innerHeight - 40) return;
      this.highlight(false);
      this.translation(false);
    }
    const list = this.page.children;
    let lo = 1, hi = list.length - 2;
    while (lo < hi) { const m = (lo + hi) >> 1; if (list[m].getBoundingClientRect().bottom > top) hi = m; else lo = m + 1; }
    const el = list[lo];
    if (!el) return;
    if (el.classList.contains('fin') || window.scrollY + window.innerHeight > document.documentElement.scrollHeight - 40) {
      if (this.to >= this.paras.length) { const p = this.lastReadable(); this.setPos(p, this.paras[p].s.length - 1); return; }
    }
    if (el.dataset.p === undefined) return;
    const spans = $$('.s', el), j = spans.findIndex((x) => x.getBoundingClientRect().bottom > top + 4);
    this.setPos(+el.dataset.p, Math.max(0, j));
    if (Math.abs(this.words(this.charsAt(this.pos) - this.charsAt(this.home))) > 1500) this.offerBack(this.home, 12000);
  }

  offerBack(pos, ms = 30000) {
    const b = $('#backto');
    if (!b) return;
    if (b.hidden || ms > 20000) {
      b.innerHTML = `${icon('undo')}Вернуться на ${Math.floor(this.pct(pos))} %`;
      b.hidden = false;
      b.onclick = () => { b.hidden = true; this.goto(pos.p, pos.s, false); };
    }
    clearTimeout(this.backTimer);
    this.backTimer = setTimeout(() => { b.hidden = true; }, ms);
  }
  /** Переход по содержанию, поиску или закладке. */
  goto(p, s = 0, back = true) {
    const was = { ...this.pos }, play = this.playing;
    if (play) this.pause();
    this.pos = this.clamp({ p, s });
    if (!readable(this.paras[this.pos.p])) this.pos = this.step(1) || this.step(-1) || this.pos;
    this.furthest = this.charsAt(this.pos);
    this.home = { ...this.pos };
    this.scrolledAt = 0;
    this.window(this.pos.p);
    this.highlight();
    this.scrollTo(this.pos, 'auto');
    this.where();
    this.savePos();
    this.translation();
    document.body.classList.remove('quiet');
    if (back && Math.abs(this.charsAt(was) - this.charsAt(this.pos)) > 600) this.offerBack(was); else $('#backto').hidden = true;
    if (play) this.play(); else this.record?.load(this.pos.p, this.pos.s).catch(() => {});
  }

  /** Перейти к фразе с этим текстом (из словарика). */
  find(text) {
    for (let p = 0; p < this.paras.length; p++) { const s = this.paras[p].s.indexOf(text); if (s >= 0) { this.goto(p, s); return true; } }
    toast('Это место в книге не нашлось', 2500);
    return false;
  }

  step(dir, from = this.pos) {
    let { p, s } = from;
    for (;;) {
      s += dir;
      while (p >= 0 && p < this.paras.length && (s < 0 || s >= this.paras[p].s.length || !readable(this.paras[p]))) { p += dir; s = dir > 0 ? 0 : (this.paras[p]?.s.length || 1) - 1; }
      if (p < 0 || p >= this.paras.length) return null;
      if (spoken(this.paras[p].s[s])) return { p, s };
    }
  }
  /** Следующие n фраз (для заготовок голоса и перевода). */
  ahead(n) { const out = []; for (let at = this.pos; out.length < n;) { at = this.step(1, at); if (!at) break; out.push(this.text(at)); } return out; }

  // ---------- чтение вслух ----------
  get useRecord() { return this.record && settings.bookVoice && !this.badRecord; }

  async play() {
    if (this.playing) return;
    this.held = false;
    if (!readable(this.paras[this.pos.p]) || !spoken(this.text())) { const n = this.step(1) || this.step(-1); if (!n) return; this.setPos(n.p, n.s); }
    if (this.pct() >= 99.95 && !this.cur) { this.goto(0, 0, false); }
    this.playing = true;
    this.scrolledAt = 0;
    document.body.classList.remove('quiet');
    this.icon();
    this.awake(true);
    this.session();
    const gen = ++this.gen;
    if (this.useRecord) { this.playRecord(gen); return; }
    const eng = engine();
    eng.unlock?.();
    if (eng === engines.supertonic && !eng.tts) {
      this.status('Загружаю голос Supertonic…');
      try { await prepareSupertonic((t) => { if (gen === this.gen) this.status(t); }); } catch (e) {
        toast(`Supertonic не загрузился: ${e.message}. Читаю голосом телефона.`, 6000);
        saveSettings({ engine: 'system' });
      }
      if (gen !== this.gen) return;
    }
    this.status('');
    this.loop(gen);
  }

  playRecord(gen) {
    this.record.rate = settings.rate;
    this.record.mode = settings.mode;
    this.record.play(this.pos.p, this.pos.s, {
      phrase: (p, s) => { if (gen !== this.gen) return; if (this.done(p)) return; this.setPos(p, s); this.show(); },
      echo: (ms) => { if (gen === this.gen) this.echo(ms); },
      end: () => { if (gen === this.gen) this.finish(); },
      paused: () => { if (gen === this.gen) this.pause(); },                  // звонок, наушники, другое приложение
      error: (e) => { if (gen !== this.gen) return; console.warn('озвучка книги:', e.message); this.badRecord = true; this.pause(); toast('Озвучка этой книги здесь не проигрывается. Нажмите ▶, и её прочитает голос телефона', 6000); },
    }).catch((e) => { if (gen === this.gen) { this.pause(); toast(e.message, 5000); } });
  }

  async loop(gen) {
    let bad = 0;
    while (gen === this.gen) {
      this.show();
      const eng = engine(), text = spoken(this.text());
      let from = performance.now();                     // когда фраза зазвучала: по ней длится пауза «Эхо»
      try {
        const [n1, n2] = this.ahead(2).map(spoken);
        eng.want([text, n1, n2]);                       // остальные заготовки (после перехода по книге) пропускаются
        const speaking = eng.speak(text, (busy) => { if (!busy) from = performance.now(); if (gen === this.gen) this.status(busy ? 'Готовлю фразу…' : ''); });
        eng.prefetch(n1);
        eng.prefetch(n2);
        await speaking;
        bad = 0;
      } catch (e) {
        if (gen !== this.gen) return;
        console.error(e);
        bad += 1;
        if (bad > 1) { this.pause(); toast(`Голос: ${e.message || e}`, 5000); return; }
        await sleep(300);                               // одиночный сбой голоса — повторяем фразу
        continue;
      }
      if (gen !== this.gen) return;
      if (settings.mode === 'echo') { const ms = Math.max(1500, (performance.now() - from) * 1.2 + 700); this.echo(ms); await sleep(ms); if (gen !== this.gen) return; }
      if (settings.mode === 'repeat') { await sleep(450); continue; }
      const n = this.step(1);
      if (!n) { this.finish(); return; }
      if (this.done(n.p)) return;
      this.setPos(n.p, n.s);
    }
  }
  /** Таймер сна и «до конца главы». */
  done(p) {
    if ((this.sleepAt && Date.now() > this.sleepAt) || (this.sleepChapter >= 0 && this.chapter(p) > this.sleepChapter)) {
      this.sleepAt = 0; this.sleepChapter = -1;
      this.pause();
      toast('Чтение остановлено по таймеру', 4000);
      return true;
    }
    return false;
  }
  finish() { this.pause(); const p = this.lastReadable(); this.setPos(p, this.paras[p].s.length - 1); this.savePos(); toast('Конец книги', 4000); }
  echo(ms) {
    const e = $('#echo');
    if (!e) return;
    e.hidden = false;
    e.style.setProperty('--ms', `${ms}ms`);
    const i = $('i', e); i.replaceWith(i.cloneNode());
    clearTimeout(this.echoTimer);
    this.echoTimer = setTimeout(() => { e.hidden = true; }, ms);
  }

  /** Показать текущую фразу: выделение, прокрутка, перевод. */
  show() {
    this.shownAt = Date.now();
    this.highlight();
    this.keepInSight();
    if (document.visibilityState !== 'hidden') this.translation();                                                                     // экран погашен — переводить некому
    if (this.playing && this.chapter() !== this.named) { this.named = this.chapter(); this.session(); }       // на экране блокировки — новая глава
  }

  pause() {
    this.playing = false;
    this.gen += 1;
    silence();
    this.record?.stop();
    clearTimeout(this.echoTimer);
    if ($('#echo')) $('#echo').hidden = true;
    this.status('');
    this.icon();
    this.awake(false);
    this.savePos();
  }
  restart() { if (this.playing) { this.pause(); this.play(); } }

  /** Кнопки «вперёд» и «назад»: «назад» сперва повторяет начатую фразу. */
  move(dir) {
    const again = dir < 0 && this.playing && Date.now() - this.shownAt > 2200, n = again ? this.pos : this.step(dir);
    if (!n) return;
    if (this.playing && this.useRecord) {
      clearTimeout(this.echoTimer);
      if ($('#echo')) $('#echo').hidden = true;
      this.scrolledAt = 0;
      this.record.jump(n.p, n.s);
      return;
    }
    if (again) { this.restart(); return; }
    const was = this.playing;
    if (was) this.pause();
    this.scrolledAt = 0;
    this.setPos(n.p, n.s);
    if (was) this.play(); else { this.show(); this.record?.load(n.p, n.s).catch(() => {}); }
  }
  /** Читать вслух с этой фразы. */
  playFrom(p, s) { if (this.playing) this.pause(); this.setPos(p, s); this.scrolledAt = 0; this.play(); }

  icon() {
    const b = $('#play');
    if (b) { b.innerHTML = icon(this.playing ? 'pause' : 'play'); b.setAttribute('aria-label', this.playing ? 'Пауза' : 'Читать вслух'); }
    if ('mediaSession' in navigator) navigator.mediaSession.playbackState = this.playing ? 'playing' : 'paused';
    this.where();
  }
  status(t) { const el = $('#status'); if (el) el.textContent = t; }

  async awake(on) {
    try {
      if (on && settings.wake && 'wakeLock' in navigator && !this.lock) {
        const l = await navigator.wakeLock.request('screen');
        if (!this.playing) { l.release(); return; }
        this.lock = l;
        l.addEventListener('release', () => { this.lock = null; });
      } else if (!on && this.lock) { const l = this.lock; this.lock = null; await l.release(); }
    } catch (_) { /* экран может погаснуть — не страшно */ }
  }

  session() {
    if (!('mediaSession' in navigator)) return;
    try {
      const m = navigator.mediaSession, set = (a, f) => { try { m.setActionHandler(a, f); } catch (_) { /* действие не поддерживается */ } };
      m.metadata = new MediaMetadata({ title: this.chapterName() || this.meta.title, artist: this.meta.author || 'EchoReader', album: this.meta.title,
        artwork: this.meta.cover ? [{ src: this.meta.cover, type: 'image/jpeg' }] : [{ src: new URL('../icons/icon-512.png', import.meta.url).href, sizes: '512x512', type: 'image/png' }] });
      set('play', () => this.play());
      set('pause', () => this.pause());
      set('nexttrack', () => this.move(1));
      set('previoustrack', () => this.move(-1));
    } catch (_) { /* не везде поддерживается */ }
  }

  // ---------- перевод текущей фразы ----------
  async translation(on = true) {
    const box = $('#tr'), out = $('#trt');
    if (!box) return;
    const seq = ++this.trSeq, text = this.text();
    box.hidden = !on || !settings.autoTr || !this.cur || !/[A-Za-z]/.test(text);
    if (box.hidden) return;
    out.textContent = '';                                       // перевод прошлой фразы не должен стоять под новой
    out.classList.toggle('blur', settings.hideTr);
    const wait = setTimeout(() => { if (seq === this.trSeq) out.textContent = '…'; }, 350);
    try {
      const { t } = await translateText(text, settings.tl);
      if (seq === this.trSeq) out.textContent = t;
    } catch (_) {
      if (seq === this.trSeq) {
        out.classList.remove('blur');
        out.textContent = navigator.onLine ? 'Переводчики в сети не отвечают. ' : 'Нет интернета. ';
        if (await canOffer(settings.tl)) {
          const b = Object.assign(document.createElement('button'), { className: 'link', textContent: 'Скачать переводчик в телефон, 25 МБ' });
          b.onclick = async (e) => { e.stopPropagation(); if (await getTranslator((t) => { $('#trt').textContent = t; })) this.translation(); };
          if (seq === this.trSeq) out.append(b);
        }
      }
    } finally { clearTimeout(wait); }
    this.prepareAhead();
  }
  /** Следующие фразы переводятся заранее, пачкой: к их началу перевод уже готов. */
  async prepareAhead() {
    if (this.preparing || !this.playing) return;
    const next = this.ahead(24);
    if (!next.length || (await cachedText(next[Math.min(7, next.length - 1)], settings.tl))) return;
    this.preparing = true;
    const gen = this.gen;
    await translateAhead(next, settings.tl, { stop: () => gen !== this.gen && !this.playing }).catch(() => {});
    this.preparing = false;
  }

  // ---------- события ----------
  bind() {
    const on = (t, e, f, o = {}) => t.addEventListener(e, f, { signal: this.off.signal, ...o });
    $('#play').onclick = () => (this.playing ? this.pause() : this.play());
    $('#next').onclick = () => this.move(1);
    $('#prev').onclick = () => this.move(-1);
    $('#mode').onclick = () => {
      const k = Object.keys(MODES);
      saveSettings({ mode: k[(k.indexOf(settings.mode) + 1) % k.length] });
      this.buttons();
      toast(MODES[settings.mode].say, 2200);
      if (this.record) this.record.mode = settings.mode;
    };
    $('#rate').onclick = () => voiceSheet(this);
    $('#look').onclick = () => lookSheet(this);
    $('#toc').onclick = $('#where').onclick = () => contentsSheet(this);
    $('#eye').onclick = () => { saveSettings({ hideTr: !settings.hideTr }); this.buttons(); $('#trt').classList.toggle('blur', settings.hideTr); };
    $('#trt').onclick = () => $('#trt').classList.remove('blur');
    on(this.page, 'click', (e) => this.tap(e));
    on(this.page, 'contextmenu', (e) => { const x = this.target(e); if (x) { e.preventDefault(); if (!this.pressed) this.card(x.p, x.s, -1); } });
    // долгое нажатие — вся фраза
    let timer = 0, x0 = 0, y0 = 0;
    on(this.page, 'touchstart', (e) => {
      const t = e.touches[0];
      x0 = t.clientX; y0 = t.clientY; this.pressed = false;
      clearTimeout(timer);
      if (e.touches.length === 1) timer = setTimeout(() => { const x = this.target({ target: document.elementFromPoint(x0, y0) }); if (x) { this.pressed = true; navigator.vibrate?.(8); this.card(x.p, x.s, -1); } }, 480);
    }, { passive: true });
    on(this.page, 'touchmove', (e) => { const t = e.touches[0]; if (Math.hypot(t.clientX - x0, t.clientY - y0) > 10) clearTimeout(timer); }, { passive: true });
    for (const n of ['touchend', 'touchcancel']) on(this.page, n, (e) => { clearTimeout(timer); if (this.pressed && e.cancelable) e.preventDefault(); });
    // прокрутка: место в книге и панели
    const byHand = () => { this.scrolledAt = this.touchedAt = Date.now(); };
    on(window, 'touchmove', byHand, { passive: true });
    on(window, 'wheel', byHand, { passive: true });
    let y = window.scrollY, turn = y, frame = 0;
    on(window, 'scroll', () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        const n = window.scrollY, auto = Date.now() < this.autoUntil;
        if ((n > y) !== (y > turn)) turn = y;
        if (!auto && !this.playing && !sheetOpen()) {
          this.touchedAt = Date.now();
          if (n - turn > 40 && n > 200) document.body.classList.add('quiet');
          if (turn - n > 40 || n < 120) document.body.classList.remove('quiet');
          clearTimeout(this.trackTimer);
          this.trackTimer = setTimeout(() => this.track(), 160);
        }
        y = n;
      });
    }, { passive: true });
    on(document, 'keydown', (e) => {
      if (sheetOpen() || e.target.closest?.('input, textarea, select') || e.metaKey || e.ctrlKey || e.altKey) return;
      this.touchedAt = Date.now();
      if (e.key === ' ') { e.preventDefault(); if (this.playing) this.pause(); else this.play(); }
      if (e.key === 'ArrowRight') this.move(1);
      if (e.key === 'ArrowLeft') this.move(-1);
    });
    on(window, 'er-words', () => this.remark());
    on(document, 'visibilitychange', () => {
      if (document.visibilityState === 'hidden') {
        this.savePos();
        stats.flush();
        // в фоне iOS «проговаривает» фразы мгновенно и без звука: ждём возвращения на той же фразе
        if (this.playing && !this.useRecord && isIOS()) { this.pause(); this.held = true; }
        return;
      }
      this.tickAt = Date.now();
      if (!this.playing && this.record) this.record.stale = true;
      if (this.held) { this.held = false; this.play(); return; }
      if (!this.playing) return;
      this.lock = null;
      this.awake(true);
      if (this.useRecord) this.show();
    });
    on(window, 'pagehide', () => { this.savePos(); stats.flush(); });
    this.tickAt = Date.now();
    this.tick = setInterval(() => {
      const now = Date.now(), dt = (now - this.tickAt) / 1000;
      this.tickAt = now;
      if (this.playing) stats.add('s', Math.min(dt, 90)); else if (document.visibilityState === 'visible' && now - this.touchedAt < 90000) stats.add('s', Math.min(dt, 10));
    }, 5000);
  }

  destroy() {
    this.pause();
    this.gen += 1;
    this.off.abort();
    this.watch?.disconnect();
    this.size?.disconnect();
    this.record?.destroy();
    for (const u of this.pics?.values() || []) u.then((x) => x && URL.revokeObjectURL(x)).catch(() => {});
    clearInterval(this.tick);
    for (const t of [this.trackTimer, this.homeTimer, this.backTimer]) clearTimeout(t);
    stats.flush();
    document.body.classList.remove('quiet');
  }

  target(e) {
    const el = e.target?.closest?.('.s');
    return el && this.page.contains(el) ? { el, p: +el.parentElement.dataset.p, s: +el.dataset.s } : null;
  }
  tap(e) {
    if (this.pressed) { this.pressed = false; return; }
    this.touchedAt = Date.now();
    const x = this.target(e);
    if (!x) { document.body.classList.toggle('quiet', !this.playing && !document.body.classList.contains('quiet')); return; }
    const text = this.paras[x.p].s[x.s];
    let node = null, at = 0;
    if (document.caretPositionFromPoint) { const c = document.caretPositionFromPoint(e.clientX, e.clientY); node = c?.offsetNode; at = c?.offset || 0; }
    if (!node && document.caretRangeFromPoint) { const c = document.caretRangeFromPoint(e.clientX, e.clientY); node = c?.startContainer; at = c?.startOffset || 0; }
    let i = -1;
    if (node && x.el.contains(node)) {
      const r = document.createRange();
      r.setStart(x.el, 0);
      r.setEnd(node, at);
      const ws = wordsOf(text);
      i = wordIndexAt(ws, r.toString().length);
      if (i >= 0 && /[А-Яа-яЁё]/.test(ws[i].w)) i = -1;
    }
    this.card(x.p, x.s, i);
  }
  /** Карточка слова (i ≥ 0) или фразы. Голос замолкает, пока она открыта, и продолжает после. */
  card(p, s, i) {
    const was = this.playing;
    if (was) this.pause();
    let resume = was;
    const el = this.el({ p, s });
    el?.classList.add('look');
    openCard({
      sentence: this.paras[p].s[s], index: i, book: this.meta, english: !isRussian(this.paras[p].s[s]),
      marked: () => (this.meta.marks || []).some((m) => m.p === p && m.s === s),
      mark: () => { this.bookmark(p, s); },
      play: () => { resume = false; closeSheet(); this.playFrom(p, s); },
      close: () => { this.pressed = false; el?.classList.remove('look'); if (resume) this.play(); },
    });
  }
  bookmark(p, s) {
    const list = (this.meta.marks ||= []), i = list.findIndex((m) => m.p === p && m.s === s);
    if (i >= 0) list.splice(i, 1); else list.push({ p, s, t: this.paras[p].s[s].slice(0, 120), at: Date.now() });
    list.sort((a, b) => a.p - b.p || a.s - b.s);
    this.el({ p, s })?.classList.toggle('mk', i < 0);
    this.savePos();
    toast(i >= 0 ? 'Закладка убрана' : 'Закладка поставлена', 1500);
  }
  restyle() { const at = { ...this.pos }; applyLook(); this.scrollTo(at, 'auto'); }
}

/** Книги прошлых версий: пометить русские строки и собрать содержание. */
function upgrade(text) {
  if (text.v === 2) return false;
  text.paras = text.paras.filter((p) => p.s?.length && p.s.some((s) => s.trim()));
  for (const p of text.paras) {
    const all = p.s.join(' ');
    if (!/\p{L}/u.test(all)) p.sep = 1; else if (isRussian(all)) p.ru = 1;
  }
  text.toc = buildToc(text.paras);
  text.v = 2;
  return true;
}

export async function openReader(id) {
  const [meta, text] = await Promise.all([db.get('books', id), db.getBookText(id)]);
  if (!meta || !text) { location.hash = '#/library'; return null; }
  if (upgrade(text)) db.put('texts', text).catch(() => {});
  await Promise.race([lexicon.load().catch(() => {}), sleep(700)]);        // отметки слов — сразу, но текст их долго не ждёт
  const r = new Reader(meta, text);
  r.render();
  meta.opened = Date.now();
  db.put('books', meta).catch(() => {});
  lexicon.load().then(() => { if (r.page?.isConnected) r.remark(); }).catch(() => {});
  return r;
}


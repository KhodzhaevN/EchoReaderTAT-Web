// Чтение книг: EPUB (и со звуком), FB2, DOCX, PDF, TXT, HTML → { title, author, paragraphs, toc, cover, audio }.
// Абзац — строка или { text, h: заголовок, id: место из оглавления, s/a: готовые фразы и их звук }.
import { cleanParagraph, splitSentences } from './text.js';

const BLOCK = new Set(['P', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'LI', 'BLOCKQUOTE', 'DIV', 'PRE', 'DT', 'DD', 'FIGCAPTION', 'TD', 'TH',
  'SECTION', 'ARTICLE', 'ASIDE', 'HEADER', 'FOOTER', 'TR', 'TABLE', 'TBODY', 'UL', 'OL', 'DL', 'FIGURE', 'MAIN', 'HR']);
const HEAD = /^H[1-6]$/;
const NUM = '(?:\\d+|[ivxlcdm]+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|the|'
  + 'перв\\S+|втор\\S+|трет\\S+|четв[её]рт\\S+|пят\\S+|шест\\S+|седьм\\S+|восьм\\S+|девят\\S+|десят\\S+)';
const CHAPTER = new RegExp(`^(?:(?:chapters?|part|book|section|act|scene|глава|часть|книга)\\s+${NUM}(?=$|[\\s.:,;—–-]).{0,70}|(?:prologue|epilogue|introduction|preface|foreword|afterword|пролог|эпилог|предисловие|послесловие)[.:]?)$`, 'i');
const LABEL = new RegExp(`^(?:chapters?|part|book|section|act)\\s+${NUM}(?:\\s*[–-]\\s*\\d+)?$`, 'i');
const LAT = /[A-Za-z]/, CYR = /[А-Яа-яЁё]/;

let jszip = null;
function loadJSZip() {
  if (window.JSZip) return Promise.resolve(window.JSZip);
  jszip ||= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = new URL('../vendor/jszip.min.js', import.meta.url).href;
    s.onload = () => resolve(window.JSZip);
    s.onerror = () => { jszip = null; reject(new Error('Не удалось загрузить распаковщик')); };
    document.head.appendChild(s);
  });
  return jszip;
}

export function decodeText(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (u8[0] === 0xff && u8[1] === 0xfe) return new TextDecoder('utf-16le').decode(u8);
  if (u8[0] === 0xfe && u8[1] === 0xff) return new TextDecoder('utf-16be').decode(u8);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(u8); } catch (_) { return new TextDecoder('windows-1251').decode(u8); }
}
const baseName = (name) => name.replace(/\.(fb2\.zip|epub|fb2|txt|pdf|zip|docx|html?)$/i, '').replace(/_+/g, ' ').replace(/\s*\(\d+\)$/, '').trim();
const xml = (s) => new DOMParser().parseFromString(s, 'application/xml');
const local = (root, name) => Array.from(root.getElementsByTagName('*')).filter((e) => e.localName === name);
const squash = (s) => s.replace(/\s+/g, ' ').trim();
/** «D R A C U L A» → «DRACULA». */
const unspace = (t) => (/^(?:\S\s){3,}\S$/.test(t) ? t.replace(/\s/g, '') : /^(?:\S ){2,}\S(?: {2,}(?:\S ){1,}\S)+$/.test(t) ? t.replace(/ {2,}/g, '\u0001').replace(/ /g, '').replace(/\u0001/g, ' ') : t);

// ---------------------------------------------------------------- картинки
/** Картинки книги: мелкие украшения отбрасываются, большие ужимаются. Возвращает абзацы без пропавших картинок и сами картинки. */
async function pictures(paragraphs, blobs) {
  const images = [], where = new Map();
  for (const [n, blob] of blobs.entries()) {
    if (!blob) continue;
    const url = URL.createObjectURL(blob);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      const w = img.naturalWidth || 300, h = img.naturalHeight || 300;
      if (w < 90 || h < 90 || w / h > 8) continue;
      let out = blob;
      if (w > 1400 || blob.size > 500000 || /svg/.test(blob.type)) {
        const k = Math.min(1, 1200 / w), c = document.createElement('canvas'), g = c.getContext('2d');
        c.width = Math.round(w * k); c.height = Math.round(h * k);
        if (/png|svg/.test(blob.type) === false) { g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); }
        g.drawImage(img, 0, 0, c.width, c.height);
        out = (await new Promise((r) => c.toBlob(r, /png|svg/.test(blob.type) ? 'image/png' : 'image/jpeg', 0.84))) || blob;
      }
      where.set(n, { n: images.length, w, h });
      images.push(out);
    } catch (_) { /* не картинка */ } finally { URL.revokeObjectURL(url); }
  }
  let last = null;
  const list = [];
  for (const p of paragraphs) {
    if (typeof p !== 'object' || !p || p.img === undefined) { last = null; list.push(p); continue; }
    const x = where.get(p.img);
    if (!x) continue;
    const pic = { ...p, img: x.n, w: x.w, hh: x.h };
    // одна картинка подряд дважды: Word хранит копию для старых версий, EPUB — уменьшенную для маленьких экранов
    if (last && (last.img === pic.img || Math.abs((last.w / last.hh) / (pic.w / pic.hh) - 1) < 0.03) && (last.img === pic.img || Math.min(last.w, pic.w) < Math.max(last.w, pic.w) * 0.8)) { if (pic.w > last.w) Object.assign(last, pic); continue; }
    last = pic;
    list.push(pic);
  }
  return { paragraphs: list, images };
}
const mime = (name) => ({ jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml' }[name.split('.').pop().toLowerCase()] || '');
const XLINK = 'http://www.w3.org/1999/xlink';

// ---------------------------------------------------------------- TXT
export function parseTxt(text, fileName = '') {
  let norm = text.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n').replace(/\t/g, ' ');
  norm = norm.replace(/^[\s\S]{0,20000}?\*\*\* ?START OF [^\n]*\*\*\*/, '').replace(/\*\*\* ?END OF [\s\S]*$/, '');   // служебный текст Project Gutenberg
  const all = norm.split('\n');
  const full = all.filter((l) => l.trim());
  if (!full.length) return { title: baseName(fileName), author: '', paragraphs: [] };
  // Строки, перенесённые по ширине, почти одинаковой длины. Если это не так, каждая строка — свой абзац.
  const lens = full.map((l) => l.trim().length).sort((a, b) => a - b);
  const width = lens[Math.floor(lens.length * 0.9)];
  const near = full.filter((l) => l.trim().length > width * 0.72).length / full.length;
  const wrapped = width >= 40 && width <= 110 && near > 0.5;
  const out = [];
  let buf = '';
  const flush = () => { if (buf.trim()) out.push(buf.trim()); buf = ''; };
  for (const line of all) {
    const t = line.trim();
    if (!t) { flush(); continue; }
    if (!wrapped) {                                          // каждая строка — абзац, кроме явно оборванной: «…of a plain / text book»
      if (buf && /[\p{L},;]$/u.test(buf) && /^[a-zа-яё]/.test(t) && !CHAPTER.test(buf)) { buf += ` ${t}`; continue; }
      flush(); buf = t; continue;
    }
    const starts = /^ {2,}\S/.test(line) && !/^ {2,}/.test(buf);
    if (buf && (CHAPTER.test(t) || (starts && /[.!?…"”»:]$/.test(buf)))) flush();
    buf = !buf ? t : /[A-Za-zа-яё]-$/.test(buf) && /^[a-zа-яё]/.test(t) ? buf.slice(0, -1) + t : `${buf} ${t}`;
    if (CHAPTER.test(buf) || (t.length < width * 0.6 && /[.!?…"”»]$/.test(t))) flush();
  }
  flush();
  const paragraphs = out.map((p) => (p.length < 90 && (CHAPTER.test(p) || (LAT.test(p) && p === p.toUpperCase() && p.length > 3 && !/[.,;!?]$/.test(p) && (p.match(/[A-Z]/g) || []).length > 2))
    ? { text: p, h: 1 } : p));
  return { title: baseName(fileName) || 'Без названия', author: '', paragraphs };
}

// ---------------------------------------------------------------- FB2
export function parseFb2(bytes, fileName = '') {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const enc = new TextDecoder('ascii').decode(u8.slice(0, 200)).match(/encoding=["']([\w-]+)["']/i);
  let src;
  try { src = new TextDecoder(enc ? enc[1].toLowerCase() : 'utf-8').decode(u8); } catch (_) { src = decodeText(u8); }
  const doc = xml(src);
  if (doc.getElementsByTagName('parsererror').length) throw new Error('файл FB2 повреждён');
  const byTag = (root, tag) => Array.from(root.getElementsByTagName(tag));
  const ti = byTag(doc, 'title-info')[0];
  const title = ti ? squash(byTag(ti, 'book-title')[0]?.textContent || '') : '';
  const a = ti && byTag(ti, 'author')[0];
  const author = a ? ['first-name', 'middle-name', 'last-name'].map((t) => byTag(a, t)[0]?.textContent?.trim()).filter(Boolean).join(' ') : '';
  const bodies = byTag(doc, 'body').filter((b) => !b.getAttribute('name'));
  const paragraphs = [], toc = [];
  const walk = (el, depth) => {
    for (const child of Array.from(el.children)) {
      const tag = child.localName;
      if (tag === 'title') {
        const t = byTag(child, 'p').map((p) => squash(p.textContent)).filter(Boolean).join('. ').replace(/([.!?:])\.\s/g, '$1 ') || squash(child.textContent);
        if (t) { const id = `t${toc.length}`; paragraphs.push({ text: t, h: 1, id }); toc.push({ t, id, l: Math.min(2, Math.max(0, depth - 1)) }); }
      } else if (tag === 'empty-line') paragraphs.push('* * *');
      else if (['p', 'v', 'subtitle', 'text-author'].includes(tag)) {
        const c = child.cloneNode(true);
        byTag(c, 'a').filter((x) => x.getAttribute('type') === 'note').forEach((x) => x.remove());
        const t = squash(c.textContent);
        if (t) paragraphs.push(t);
      } else if (['section', 'epigraph', 'poem', 'stanza', 'cite', 'annotation'].includes(tag)) walk(child, tag === 'section' ? depth + 1 : depth);
    }
  };
  (bodies.length ? bodies : byTag(doc, 'body')).forEach((b) => walk(b, 0));
  let cover = null;
  const img = byTag(doc, 'coverpage')[0] && local(byTag(doc, 'coverpage')[0], 'image')[0];
  const ref = img && Array.from(img.attributes).find((x) => /href$/.test(x.name))?.value.replace('#', '');
  const bin = ref && byTag(doc, 'binary').find((b) => b.getAttribute('id') === ref);
  if (bin) { try { cover = new Blob([Uint8Array.from(atob(bin.textContent.replace(/\s+/g, '')), (c) => c.charCodeAt(0))], { type: bin.getAttribute('content-type') || 'image/jpeg' }); } catch (_) { /* без обложки */ } }
  return { title: title || baseName(fileName), author, paragraphs: paragraphs.filter((p, i, l) => p !== '* * *' || (i && l[i - 1] !== '* * *' && !l[i - 1].h)), toc, cover };
}

// ---------------------------------------------------------------- HTML и EPUB
/** Абзацы страницы. onId(id) — какой абзац начинается у этого места; clips — фразы со звуком (id → [файл, начало, конец]). */
function blocksFromHtml(doc, onId = null, clips = null, onImg = null) {
  const out = [];
  const body = doc.body || doc.getElementsByTagName('body')[0] || doc.documentElement;
  const mark = (el) => { const id = el.getAttribute?.('id') || (el.localName === 'a' && el.getAttribute('name')); if (id && onId) onId(id, out.length); };
  let loose = [];                                          // текст прямо в section/div рядом с абзацами
  const flush = () => { const t = squash(loose.join('')); loose = []; if (t) out.push(t); };
  const textOf = (el) => {
    const c = el.cloneNode(true);
    c.querySelectorAll('br').forEach((br) => br.replaceWith(' '));
    c.querySelectorAll('rt, script, style, sup a[href*="#"], a[*|type="noteref"]').forEach((n) => n.remove());
    return squash(c.textContent);
  };
  const picture = (el) => { const n = onImg?.(el.getAttribute('src') || el.getAttributeNS(XLINK, 'href') || el.getAttribute('xlink:href') || el.getAttribute('href')); if (n >= 0) out.push({ img: n, text: squash(el.getAttribute('alt') || ''), k: parseFloat((el.getAttribute('style') || '').match(/width:\s*([\d.]+)%/)?.[1]) / 100 || 0 }); };
  const add = (el, tag) => {
    if (onImg) el.querySelectorAll('img, image').forEach(picture);
    if (clips) {
      const parts = [el, ...el.querySelectorAll('[id]')].filter((x) => clips.has(x.getAttribute('id')));
      if (parts.length) {
        const s = [], a = [];
        for (const x of parts) {
          const t = textOf(x), c = clips.get(x.getAttribute('id'));
          // звук размечен по словам — собираем фразы сами
          if (s.length && a[a.length - 1][0] === c[0] && !/[.!?…]["'”’»)]*$/.test(s[s.length - 1]) && t.split(' ').length < 3) { s[s.length - 1] += ` ${t}`; a[a.length - 1][2] = c[2]; } else if (t) { s.push(t); a.push([...c]); }
        }
        if (s.length) { out.push({ s, a, ...(HEAD.test(tag) ? { h: 1 } : {}) }); return; }
      }
    }
    const t = textOf(el);
    if (t) out.push(HEAD.test(tag) ? { text: t, h: 1 } : t);
  };
  const visit = (el) => {
    for (const node of Array.from(el.childNodes)) {
      if (node.nodeType === 3) { loose.push(node.nodeValue); continue; }
      if (node.nodeType !== 1) continue;
      const tag = node.localName.toUpperCase();
      if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'NAV' || tag === 'TEMPLATE') continue;
      if (tag === 'HR') { flush(); out.push('* * *'); continue; }
      if (tag === 'IMG' || tag === 'IMAGE') { if (onImg) { flush(); picture(node); } continue; }
      const inner = Array.from(node.querySelectorAll('*')).some((d) => BLOCK.has(d.localName.toUpperCase()));
      if (BLOCK.has(tag)) {
        flush();
        mark(node);
        if (inner) { visit(node); flush(); continue; }
        node.querySelectorAll('[id], a[name]').forEach(mark);
        add(node, tag);
      } else if (inner || (onImg && node.querySelector('img, image'))) { mark(node); visit(node); } else { mark(node); loose.push(node.localName === 'br' ? ' ' : node.textContent); }
    }
  };
  visit(body);
  flush();
  return out;
}

export function parseHtml(text, fileName = '') {
  const doc = new DOMParser().parseFromString(text, 'text/html');
  return { title: squash(doc.title || '') || baseName(fileName), author: '', paragraphs: blocksFromHtml(doc) };
}

function resolvePath(base, rel) {
  const parts = base.split('/');
  parts.pop();
  let r = rel.split('#')[0];
  try { r = decodeURIComponent(r); } catch (_) { /* как есть */ }
  for (const seg of r.split('/')) { if (seg === '..') parts.pop(); else if (seg && seg !== '.') parts.push(seg); }
  return parts.join('/');
}
const frag = (h) => (h.includes('#') ? h.slice(h.indexOf('#') + 1) : '');
const seconds = (v) => {
  if (!v) return 0;
  if (/ms$/.test(v)) return parseFloat(v) / 1000;
  if (/(?:s|h|min)$/.test(v)) return parseFloat(v) * (/h$/.test(v) ? 3600 : /min$/.test(v) ? 60 : 1);
  return v.split(':').reduce((n, x) => n * 60 + parseFloat(x), 0);
};

export async function parseEpub(bytes, fileName = '') {
  const JSZip = await loadJSZip();
  const zip = await JSZip.loadAsync(bytes);
  const names = new Map(Object.keys(zip.files).map((k) => [k.toLowerCase(), k]));
  const entry = (path) => zip.file(path) || zip.file(names.get(path.toLowerCase()) || '');
  const read = async (path) => { const f = entry(path); if (!f) throw new Error(`в EPUB нет файла ${path}`); return f.async('string'); };
  const parsePage = (src) => { const d = new DOMParser().parseFromString(src, 'application/xhtml+xml'); return d.getElementsByTagName('parsererror').length ? new DOMParser().parseFromString(src, 'text/html') : d; };
  if (names.has('meta-inf/encryption.xml') && /EncryptedData/.test(await read('META-INF/encryption.xml')) && !/font/i.test(await read('META-INF/encryption.xml'))) throw new Error('книга защищена от копирования (DRM), открыть её нельзя');
  const opfPath = xml(await read('META-INF/container.xml')).getElementsByTagName('rootfile')[0]?.getAttribute('full-path');
  if (!opfPath) throw new Error('в EPUB нет описания книги');
  const opf = xml(await read(opfPath));
  const title = squash(local(opf, 'title')[0]?.textContent || ''), author = squash(local(opf, 'creator')[0]?.textContent || '');
  const items = {};
  for (const i of local(opf, 'item')) items[i.getAttribute('id')] = { href: i.getAttribute('href') || '', type: i.getAttribute('media-type') || '', props: i.getAttribute('properties') || '', overlay: i.getAttribute('media-overlay') || '' };

  const paragraphs = [], where = new Map(), sounds = [], pics = [];
  for (const ref of local(opf, 'itemref')) {
    const item = items[ref.getAttribute('idref')];
    if (!item || !/html|xml/.test(item.type) || /\bnav\b/.test(item.props)) continue;
    const path = resolvePath(opfPath, item.href);
    let doc;
    try { doc = parsePage(await read(path)); } catch (_) { continue; }
    let clips = null;
    const smil = item.overlay && items[item.overlay];
    if (smil) {
      try {
        const sp = resolvePath(opfPath, smil.href);
        clips = new Map();
        for (const par of local(xml(await read(sp)), 'par')) {
          const t = local(par, 'text')[0], a = local(par, 'audio')[0];
          if (!t || !a) continue;
          const f = resolvePath(sp, a.getAttribute('src'));
          if (!sounds.includes(f)) sounds.push(f);
          clips.set(frag(t.getAttribute('src')), [sounds.indexOf(f), seconds(a.getAttribute('clipBegin')), seconds(a.getAttribute('clipEnd'))]);
        }
        if (!clips.size) clips = null;
      } catch (_) { clips = null; }
    }
    const from = paragraphs.length;
    where.set(path.toLowerCase(), from);
    paragraphs.push(...blocksFromHtml(doc, (id, n) => { const k = `${path.toLowerCase()}#${id}`; if (!where.has(k)) where.set(k, from + n); }, clips, (src) => {
      if (!src || /^(?:data|https?):/.test(src)) return -1;
      const f = resolvePath(path, src);
      if (!pics.includes(f)) pics.push(f);
      return pics.indexOf(f);
    }));
  }
  // оглавление: nav (EPUB 3) или toc.ncx (EPUB 2)
  const toc = [];
  const point = (label, href, base, l) => {
    const path = resolvePath(base, href).toLowerCase();
    const p = where.get(frag(href) ? `${path}#${frag(href)}` : path) ?? where.get(path);
    if (label && p !== undefined && p < paragraphs.length) toc.push({ t: label, raw: p, l: Math.min(2, l) });
  };
  const nav = Object.values(items).find((i) => /\bnav\b/.test(i.props)), ncx = Object.values(items).find((i) => /ncx/.test(i.type));
  try {
    if (nav) {
      const np = resolvePath(opfPath, nav.href), d = parsePage(await read(np));
      const root = local(d, 'nav').find((n) => /toc/.test(n.getAttribute('epub:type') || n.getAttributeNS('http://www.idpf.org/2007/ops', 'type') || '')) || local(d, 'nav')[0];
      const walk = (ol, l) => { for (const li of Array.from(ol?.children || [])) { const a = Array.from(li.children).find((c) => /^(a|span)$/.test(c.localName)); if (a?.getAttribute('href')) point(squash(a.textContent), a.getAttribute('href'), np, l); const sub = Array.from(li.children).find((c) => c.localName === 'ol'); if (sub) walk(sub, l + 1); } };
      walk(Array.from(root?.children || []).find((c) => c.localName === 'ol'), 0);
    }
    if (!toc.length && ncx) {
      const np = resolvePath(opfPath, ncx.href);
      const walk = (el, l) => { for (const n of Array.from(el.children).filter((c) => c.localName === 'navPoint')) { const src = local(n, 'content')[0]?.getAttribute('src'); if (src) point(squash(local(n, 'text')[0]?.textContent || ''), src, np, l); walk(n, l + 1); } };
      const map = local(xml(await read(np)), 'navMap')[0];
      if (map) walk(map, 0);
    }
  } catch (_) { /* оглавление соберём из заголовков */ }
  for (const x of toc) {
    x.id = `p${x.raw}`;
    if (typeof paragraphs[x.raw] === 'string') paragraphs[x.raw] = { text: paragraphs[x.raw] };
    paragraphs[x.raw].id = x.id;
    delete x.raw;
  }
  // обложка
  let cover = null;
  const cid = local(opf, 'meta').find((m) => m.getAttribute('name') === 'cover')?.getAttribute('content');
  const ci = Object.values(items).find((i) => /cover-image/.test(i.props)) || (cid && items[cid]) || Object.values(items).find((i) => /^image\//.test(i.type) && /cover/i.test(i.href));
  if (ci && /^image\//.test(ci.type)) { const f = entry(resolvePath(opfPath, ci.href)); if (f) cover = new Blob([await f.async('uint8array')], { type: ci.type }); }
  let audio = null;
  if (sounds.length) {
    audio = [];
    for (const s of sounds) { const f = entry(s); if (!f) { audio = null; break; } audio.push({ name: s.split('/').pop(), blob: new Blob([await f.async('uint8array')], { type: /\.mp3$/i.test(s) ? 'audio/mpeg' : /\.(m4a|mp4|aac)$/i.test(s) ? 'audio/mp4' : /\.wav$/i.test(s) ? 'audio/wav' : 'audio/ogg' }) }); }
  }
  const blobs = [];
  for (const f of pics) { const x = entry(f); blobs.push(x && mime(f) ? new Blob([await x.async('uint8array')], { type: mime(f) }) : null); }
  return { title: title || baseName(fileName), author, ...(await pictures(paragraphs, blobs)), toc, cover, audio };
}

// ---------------------------------------------------------------- DOCX
export async function parseDocx(bytes, fileName = '') {
  const JSZip = await loadJSZip();
  const zip = await JSZip.loadAsync(bytes);
  const part = async (p) => (zip.file(p) ? xml(await zip.file(p).async('string')) : null);
  const doc = await part('word/document.xml');
  if (!doc) throw new Error('в файле Word нет текста');
  const styles = await part('word/styles.xml'), rels = {};
  for (const r of local((await part('word/_rels/document.xml.rels')) || doc, 'Relationship')) rels[r.getAttribute('Id')] = r.getAttribute('Target');
  const pics = [];
  const kid = (el, name) => Array.from(el?.children || []).find((c) => c.localName === name);
  const val = (el) => el?.getAttribute('w:val') ?? el?.getAttributeNS('http://schemas.openxmlformats.org/wordprocessingml/2006/main', 'val') ?? '';
  const st = {};
  let base = 22;
  if (styles) {
    const d = local(styles, 'docDefaults')[0];
    if (d) base = Number(val(local(d, 'sz')[0])) || base;
    for (const s of local(styles, 'style')) {
      const id = s.getAttribute('w:styleId') || s.getAttributeNS('http://schemas.openxmlformats.org/wordprocessingml/2006/main', 'styleId');
      st[id] = { name: val(kid(s, 'name')).toLowerCase(), size: Number(val(kid(kid(s, 'rPr'), 'sz'))) || 0, on: val(kid(s, 'basedOn')), out: val(kid(kid(s, 'pPr'), 'outlineLvl')), def: s.getAttribute('w:default') === '1' && s.getAttribute('w:type') === 'paragraph' };
      if (st[id].def && st[id].size) base = st[id].size;
    }
  }
  const sizeOf = (id) => { for (let s = st[id], n = 0; s && n < 8; s = st[s.on], n++) if (s.size) return s.size; return base; };
  const levelOf = (id) => { for (let s = st[id], n = 0; s && n < 8; s = st[s.on], n++) { const m = s.name.match(/^(?:heading|заголовок)\s*(\d)/); if (m) return Number(m[1]); if (s.name === 'title') return 1; if (s.out !== '' && Number(s.out) < 4) return Number(s.out) + 1; } return 0; };
  const rows = [];
  let drop = '';
  for (const p of local(doc, 'p')) {
    if (p.namespaceURI && !/wordprocessingml/.test(p.namespaceURI)) continue;
    let cell = null, inBox = false;
    for (let e = p.parentElement; e; e = e.parentElement) { if (e.localName === 'tc' && !cell) cell = e; if (e.localName === 'txbxContent') inBox = true; }
    if (inBox) continue;                                       // надписи и рамки Word повторяет дважды
    let raw = '';
    for (const x of Array.from(p.getElementsByTagName('*'))) {
      if (x.localName === 't') raw += x.textContent; else if (x.localName === 'tab' && x.parentElement.localName === 'r') raw += '   '; else if (x.localName === 'br' || x.localName === 'cr') raw += ' ';
      else if (x.localName === 'noBreakHyphen') raw += '-';
    }
    let t = squash(raw);
    for (const b of local(p, 'blip')) {
      const f = rels[b.getAttribute('r:embed') || b.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'embed')];
      if (!f) continue;
      if (!pics.includes(f)) pics.push(f);
      let box = b;
      while (box && !/^(?:inline|anchor)$/.test(box.localName)) box = box.parentElement;
      const cx = Number(kid(box, 'extent')?.getAttribute('cx')) || 0;
      rows.push({ t: '', raw: '', img: pics.indexOf(f), k: cx ? Math.min(1, Math.max(0.34, (cx / 5943600) * 1.8)) : 0 });      // доля ширины листа; на телефоне — крупнее
    }
    if (!t) continue;
    const pPr = kid(p, 'pPr'), sid = val(kid(pPr, 'pStyle'));
    const size = Number(val(local(p, 'sz').find((x) => x.parentElement?.parentElement?.localName === 'r'))) || sizeOf(sid);
    if (/^\p{L}$/u.test(t) && (kid(pPr, 'framePr') || size > base * 1.8)) { drop = t; continue; }     // буквица
    if (drop) { t = drop + (/^\s/.test(raw) || (drop === 'I' && !/^(?:t|n|f|s|ts|t's|nside|nstead|ndeed|mmediately|magine)\b/.test(t)) ? ' ' : '') + t; drop = ''; }
    const lvl = levelOf(sid);
    const big = size >= base * 1.35 && t.length < 90 && LAT.test(t) && !/[.,;:]$/.test(t);
    const prev = rows[rows.length - 1];
    if (cell && prev && prev.row && prev.row === cell.parentElement) { prev.t += ` — ${t}`; continue; }   // строка таблицы — одной строкой
    rows.push({ t, raw: raw.replace(/\s{3,}/g, '   ').trim(), h: lvl || big ? 1 : 0, lvl: lvl || 1, row: cell ? cell.parentElement : null, toc: /^(toc|оглавление)/.test(st[sid]?.name || '') });
  }
  // Титул и страница «Содержание»: строки, которые повторяют заголовки дальше по тексту, вслух читать незачем
  const heads = rows.filter((r) => r.h && LAT.test(r.t));
  const isLabel = (t) => LABEL.test(latin(t));
  let start = rows.findIndex((r, i) => r.h && LAT.test(r.t) && rows.slice(0, i).some((x) => x.t.toLowerCase().includes(r.t.toLowerCase())) && i + 1 < rows.length);
  if (start > 0) for (let j = Math.max(0, start - 3); j < start; j++) if (isLabel(rows[j].t)) { start = j; break; }
  if (start < 0 || !heads.length) start = 0;
  const paragraphs = [], toc = [];
  let label = '';
  rows.forEach((r, i) => {
    if (r.img !== undefined) { if (i >= start - 2) paragraphs.push({ img: r.img, text: '', k: r.k }); return; }
    if (i < start || r.toc) return;
    const en = latin(r.raw);
    if (en && isLabel(en) && !r.lvl2 && rows.slice(i + 1, i + 4).some((x) => x.h && LAT.test(x.t))) { label = en; return; }
    if (label && /^\W*\d+\W*$/.test(r.t)) return;              // крупный номер главы над названием
    if (r.h && LAT.test(r.t) && !isRu(r.t)) {
      const name = label ? `${label === label.toUpperCase() ? label[0] + label.slice(1).toLowerCase() : label}. ${en}` : en || r.t;
      label = '';
      const id = `h${toc.length}`;
      paragraphs.push({ text: name, h: 1, id });
      toc.push({ t: name, id, l: Math.min(2, r.lvl - 1) });
      return;
    }
    paragraphs.push(r.t);
  });
  const title = squash((await part('docProps/core.xml')) ? local(await part('docProps/core.xml'), 'title')[0]?.textContent || '' : '');
  const big = rows.slice(0, start || 6).filter((r) => LAT.test(r.t) && r.t.length < 70).sort((a, b) => b.h - a.h)[0];
  const cover = Object.keys(zip.files).filter((n) => /^word\/media\/image1\.(png|jpe?g)$/i.test(n))[0];
  const blobs = [];
  for (const f of pics) { const x = zip.file(`word/${f.replace(/^\/?(?:word\/)?/, '')}`); blobs.push(x && mime(f) ? new Blob([await x.async('uint8array')], { type: mime(f) }) : null); }
  return { title: title || (start && big?.h ? titleCase(big.t) : baseName(fileName)), author: '', ...(await pictures(paragraphs, blobs)), toc,
    cover: cover ? new Blob([await zip.file(cover).async('uint8array')], { type: /png$/i.test(cover) ? 'image/png' : 'image/jpeg' }) : null };
}
const isRu = (t) => (t.match(/[А-Яа-яЁё]/g) || []).length > (t.match(/[A-Za-z]/g) || []).length;
/** «Part 1 · Часть 1» → «Part 1». */
function latin(t) {
  if (!CYR.test(t)) return squash(t);
  return t.split(/\s+[·—–|]\s+|\s{3,}/).filter((x) => LAT.test(x) && !CYR.test(x)).join(' ').trim();
}
const SMALL = new Set(['a', 'an', 'the', 'and', 'or', 'of', 'in', 'on', 'at', 'to', 'for', 'with', 'by']);
const titleCase = (t) => (t !== t.toUpperCase() ? t : t.toLowerCase().split(' ').map((w, i) => (i && SMALL.has(w) ? w : w.charAt(0).toUpperCase() + w.slice(1))).join(' '));

// ---------------------------------------------------------------- PDF
export async function parsePdf(bytes, fileName = '', onProgress = null) {
  const pdfjs = await import('../vendor/pdfjs/pdf.min.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc = new URL('../vendor/pdfjs/pdf.worker.min.mjs', import.meta.url).href;
  const pdf = await pdfjs.getDocument({ data: new Uint8Array(bytes) }).promise;
  const info = (await pdf.getMetadata().catch(() => null))?.info;
  const pages = [];
  for (let n = 1; n <= pdf.numPages; n++) {
    const page = await pdf.getPage(n);
    const lines = [];
    let cur = null;
    for (const it of (await page.getTextContent()).items) {
      if (!('str' in it)) continue;
      const x = it.transform[4], y = it.transform[5], h = Math.abs(it.transform[3]) || it.height || 10;
      if (!it.str.trim() && !it.hasEOL && !cur) continue;
      if (!cur || Math.abs(cur.y - y) > Math.max(cur.h, h) * 0.5) { if (cur) lines.push(cur); cur = { t: '', x, y, h: 0, r: x }; }
      // между кусками строки бывает только расстояние, без пробела
      if (cur.t && it.str.trim() && x - cur.r > h * 0.22 && !/\s$/.test(cur.t) && !/^\s/.test(it.str)) cur.t += ' ';
      cur.t += it.str;
      if (it.str.trim()) { cur.h = Math.max(cur.h, h); cur.x = Math.min(cur.x, x); cur.r = Math.max(cur.r, x + (it.width || 0)); }
      if (it.hasEOL) { lines.push(cur); cur = null; }
    }
    if (cur) lines.push(cur);
    pages.push({ h: page.getViewport({ scale: 1 }).height, lines: lines.map((l) => ({ ...l, t: unspace(l.t.replace(/\u00a0/g, ' ').trim()).replace(/\s+/g, ' ') })).filter((l) => l.t) });
    page.cleanup();
    onProgress?.(n, pdf.numPages);
  }
  const paragraphs = joinLines(pages);
  let cover = null;
  try {
    const page = await pdf.getPage(1), v = page.getViewport({ scale: 1 }), scale = 320 / v.width;
    const c = document.createElement('canvas');
    c.width = 320; c.height = Math.round(v.height * scale);
    await page.render({ canvasContext: c.getContext('2d'), viewport: page.getViewport({ scale }) }).promise;
    cover = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.8));
  } catch (_) { /* без обложки */ }
  pdf.destroy?.();
  const meta = squash(info?.Title || '');
  return { title: meta && !/^(?:untitled|microsoft word|document\d*|\S+\.(?:docx?|indd|tex))/i.test(meta) ? meta : baseName(fileName), author: squash(info?.Author || ''), paragraphs, cover };
}

/** Строки страниц → абзацы: без колонтитулов и номеров страниц, со склейкой через перенос и границу страницы. */
export function joinLines(pages) {
  const same = (t) => t.toLowerCase().replace(/[\d\s.,·•|—–-]+/g, '');
  const edge = new Map();
  for (const p of pages) {
    const s = [...p.lines].sort((a, b) => b.y - a.y);
    for (const l of new Set([...s.slice(0, 2), ...s.slice(-2)])) { const k = same(l.t); if (k.length > 2) edge.set(k, (edge.get(k) || 0) + 1); }
  }
  const often = Math.max(3, Math.min(6, pages.length * 0.25));
  const lines = [];
  pages.forEach((p, i) => {
    const s = [...p.lines].sort((a, b) => b.y - a.y), ends = new Set([...s.slice(0, 2), ...s.slice(-2)]);
    for (const l of p.lines) {
      if (ends.has(l) && (edge.get(same(l.t)) >= often || /^\W*(?:page|стр\.?)?\s*\d{1,4}(?:\s*(?:of|из|\/)\s*\d+)?\W*$/i.test(l.t) || (/^[ivxl]{1,6}$/i.test(l.t) && pages.length > 5))) continue;
      lines.push({ ...l, p: i });
    }
  });
  if (!lines.length) return [];
  const by = (list, f) => { const m = new Map(); for (const l of list) { const k = f(l); m.set(k, (m.get(k) || 0) + l.t.length); } return [...m].sort((a, b) => b[1] - a[1])[0][0]; };
  const body = by(lines, (l) => Math.round(l.h * 2) / 2);
  const text = lines.filter((l) => Math.abs(l.h - body) < 1);
  const right = text.map((l) => l.r).sort((a, b) => a - b)[Math.floor(text.length * 0.9)] || 1;
  const left = by(text, (l) => Math.round(l.x));
  const gaps = [];
  for (let i = 1; i < lines.length; i++) if (lines[i].p === lines[i - 1].p && lines[i - 1].y > lines[i].y) gaps.push(lines[i - 1].y - lines[i].y);
  gaps.sort((a, b) => a - b);
  const step = gaps[Math.floor(gaps.length * 0.35)] || body * 1.3;
  const out = [];
  let buf = '', prev = null, head = false;
  const flush = () => { const t = cleanParagraph(buf); if (t) out.push(head || (t.length < 90 && CHAPTER.test(t)) ? { text: t, h: 1 } : t); buf = ''; };
  for (const l of lines) {
    const big = l.h > body * 1.2 && l.t.length < 100 && /\p{L}/u.test(l.t);
    if (prev) {
      const ended = /[.!?…:;]["'”’»)\]]*$|["”»]$/.test(buf), lower = /^[a-zа-яё,;)]/.test(l.t);
      const short = prev.r < right - (right - left) * 0.18, indent = l.x > left + body * 0.7 && l.x < left + body * 5;
      const gap = prev.p === l.p ? prev.y - l.y : 0;
      const far = gap > step * 1.45 || gap < -step;
      let cut;
      if (big || head) cut = !(big && head && prev.p === l.p && Math.abs(prev.h - l.h) < 1 && gap < l.h * 2);
      else if (lower && !far) cut = false;                       // фраза продолжается, в том числе на новой странице
      else if (prev.p !== l.p) cut = ended && (indent || short);
      else cut = far || (indent && ended) || (short && ended);
      if (cut) flush();
    }
    head = big;
    buf = !buf ? l.t : /[a-zа-яё]-$/.test(buf) && /^[a-zа-яё]/.test(l.t) ? buf.slice(0, -1) + l.t : `${buf} ${l.t}`;
    prev = l;
  }
  flush();
  // титул и страница «Содержание»: названия глав стоят там раньше самих глав
  const heads = out.map((x, i) => (x.h ? i : -1)).filter((i) => i > 0);
  const real = heads.find((i) => out.slice(0, i).some((x) => (x.text || x).toLowerCase().includes(out[i].text.toLowerCase())) && !heads.some((j) => j > i && out[j].text.toLowerCase().includes(out[i].text.toLowerCase())));
  return real && real < Math.min(200, out.length / 2) ? out.slice(real) : out;
}

// ---------------------------------------------------------------- выбор по имени файла
export const ACCEPT = '.epub,.fb2,.docx,.pdf,.txt,.html,.htm,.zip,application/epub+zip,application/pdf,text/plain,application/vnd.openxmlformats-officedocument.wordprocessingml.document';
export async function parseFile(file, onProgress = null) {
  const name = file.name || 'book', lower = name.toLowerCase();
  const bytes = new Uint8Array(await file.arrayBuffer());
  const zipped = bytes[0] === 0x50 && bytes[1] === 0x4b;
  const done = (format, book) => ({ toc: [], cover: null, audio: null, images: [], ...book, format });
  if (lower.endsWith('.pdf') || (bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44)) return done('PDF', await parsePdf(bytes, name, onProgress));
  if (lower.endsWith('.epub')) return done('EPUB', await parseEpub(bytes, name));
  if (lower.endsWith('.docx')) return done('DOCX', await parseDocx(bytes, name));
  if (lower.endsWith('.doc')) throw new Error('старый формат .doc не открывается: сохраните файл в Word как .docx');
  if (/\.(mobi|azw3?|kfx)$/.test(lower)) throw new Error('книги Kindle не открываются: нужен EPUB');
  if (lower.endsWith('.fb2')) return done('FB2', parseFb2(bytes, name));
  if (zipped) {
    const zip = await (await loadJSZip()).loadAsync(bytes);
    if (zip.file('META-INF/container.xml')) return done('EPUB', await parseEpub(bytes, name));
    if (zip.file('word/document.xml')) return done('DOCX', await parseDocx(bytes, name));
    const inner = Object.values(zip.files).find((f) => !f.dir && /\.(fb2|epub|docx|txt|pdf)$/i.test(f.name));
    if (!inner) throw new Error('в архиве нет книги');
    return parseFile(new File([await inner.async('uint8array')], inner.name.split('/').pop()), onProgress);
  }
  if (/\.html?$/.test(lower)) return done('HTML', parseHtml(decodeText(bytes), name));
  if (lower.endsWith('.txt') || file.type.startsWith('text/')) return done('TXT', parseTxt(decodeText(bytes), name));
  throw new Error('формат не поддерживается: нужен EPUB, FB2, DOCX, PDF или TXT');
}
export { splitSentences };

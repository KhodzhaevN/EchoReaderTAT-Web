// Чтение книг: EPUB, FB2 (и .fb2.zip), TXT, PDF → { title, author, paragraphs: [string | {text, h}] }

const BLOCK = new Set(['P', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'LI', 'BLOCKQUOTE', 'DIV', 'PRE', 'DT', 'DD',
  'FIGCAPTION', 'TD', 'SECTION', 'ARTICLE', 'ASIDE', 'HEADER', 'FOOTER', 'TR']);
const HEAD = /^H[1-6]$/;

let jszipPromise = null;
function loadJSZip() {
  if (window.JSZip) return Promise.resolve(window.JSZip);
  if (!jszipPromise) {
    jszipPromise = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = new URL('../vendor/jszip.min.js', import.meta.url).href;
      s.onload = () => resolve(window.JSZip);
      s.onerror = () => reject(new Error('Не удалось загрузить JSZip'));
      document.head.appendChild(s);
    });
  }
  return jszipPromise;
}

export function decodeText(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (u8[0] === 0xff && u8[1] === 0xfe) return new TextDecoder('utf-16le').decode(u8);
  if (u8[0] === 0xfe && u8[1] === 0xff) return new TextDecoder('utf-16be').decode(u8);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(u8);
  } catch (_) {
    return new TextDecoder('windows-1251').decode(u8);
  }
}

function baseName(name) {
  return name.replace(/\.(fb2\.zip|epub|fb2|txt|pdf|zip)$/i, '').replace(/[_]+/g, ' ').trim();
}

// ---------- TXT ----------
export function parseTxt(text, fileName = '') {
  const norm = text.replace(/\r\n?/g, '\n');
  const blocks = norm.split(/\n\s*\n/).map((b) => b.trim()).filter(Boolean);
  const lines = norm.split('\n').filter((l) => l.trim());
  let paragraphs;
  if (blocks.length >= 3 || blocks.length >= lines.length / 4) {
    paragraphs = blocks.map((b) => b.replace(/-\n(?=[a-zа-яё])/g, '').replace(/\n/g, ' '));
  } else {
    paragraphs = lines.map((l) => l.trim());
  }
  paragraphs = paragraphs.map((p) => (/^(chapter|глава|part|часть)\b[\s\dIVXLC.:-]*\S*.{0,60}$/i.test(p) && p.length < 80 ? { text: p, h: 1 } : p));
  return { title: baseName(fileName) || 'Без названия', author: '', paragraphs };
}

// ---------- FB2 ----------
export function parseFb2(bytes, fileName = '') {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const head = new TextDecoder('ascii').decode(u8.slice(0, 200));
  const m = head.match(/encoding=["']([\w-]+)["']/i);
  let xml;
  try {
    xml = new TextDecoder(m ? m[1].toLowerCase() : 'utf-8').decode(u8);
  } catch (_) {
    xml = decodeText(u8);
  }
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) throw new Error('FB2: файл повреждён');
  const byTag = (root, tag) => Array.from(root.getElementsByTagName(tag));
  const ti = byTag(doc, 'title-info')[0];
  const title = ti ? (byTag(ti, 'book-title')[0]?.textContent || '').trim() : '';
  let author = '';
  if (ti) {
    const a = byTag(ti, 'author')[0];
    if (a) author = ['first-name', 'middle-name', 'last-name'].map((t) => byTag(a, t)[0]?.textContent?.trim()).filter(Boolean).join(' ');
  }
  const bodies = byTag(doc, 'body').filter((b) => !b.getAttribute('name'));
  const paragraphs = [];
  const walk = (el) => {
    for (const child of Array.from(el.children)) {
      const tag = child.localName;
      if (tag === 'title') {
        const t = child.textContent.replace(/\s+/g, ' ').trim();
        if (t) paragraphs.push({ text: t, h: 1 });
      } else if (tag === 'p' || tag === 'v' || tag === 'subtitle' || tag === 'text-author') {
        const t = child.textContent.trim();
        if (t) paragraphs.push(t);
      } else if (tag === 'section' || tag === 'epigraph' || tag === 'poem' || tag === 'stanza' || tag === 'cite') {
        walk(child);
      }
    }
  };
  (bodies.length ? bodies : byTag(doc, 'body')).forEach(walk);
  return { title: title || baseName(fileName), author, paragraphs };
}

// ---------- EPUB ----------
function blocksFromHtml(doc) {
  const out = [];
  const body = doc.body || doc.getElementsByTagName('body')[0] || doc.documentElement;
  const visit = (el) => {
    for (const child of Array.from(el.children)) {
      const tag = child.tagName.toUpperCase();
      if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'NAV') continue;
      if (BLOCK.has(tag)) {
        const hasBlockChild = Array.from(child.querySelectorAll('*')).some((d) => BLOCK.has(d.tagName.toUpperCase()));
        if (hasBlockChild) { visit(child); continue; }
        child.querySelectorAll('br').forEach((br) => br.replaceWith(' '));
        child.querySelectorAll('rt, sup a[href^="#"]').forEach((n) => n.remove());
        const t = child.textContent.replace(/\s+/g, ' ').trim();
        if (t) out.push(HEAD.test(tag) ? { text: t, h: 1 } : t);
      } else {
        visit(child);
      }
    }
  };
  visit(body);
  return out;
}

function resolvePath(base, rel) {
  const parts = base.split('/');
  parts.pop();
  for (const seg of decodeURIComponent(rel.split('#')[0]).split('/')) {
    if (seg === '..') parts.pop();
    else if (seg && seg !== '.') parts.push(seg);
  }
  return parts.join('/');
}

export async function parseEpub(bytes, fileName = '') {
  const JSZip = await loadJSZip();
  const zip = await JSZip.loadAsync(bytes);
  const read = async (path) => {
    const f = zip.file(path) || zip.file(Object.keys(zip.files).find((k) => k.toLowerCase() === path.toLowerCase()) || '');
    if (!f) throw new Error(`EPUB: нет файла ${path}`);
    return f.async('string');
  };
  const parser = new DOMParser();
  const container = parser.parseFromString(await read('META-INF/container.xml'), 'application/xml');
  const opfPath = container.getElementsByTagName('rootfile')[0]?.getAttribute('full-path');
  if (!opfPath) throw new Error('EPUB: нет описания книги');
  const opf = parser.parseFromString(await read(opfPath), 'application/xml');
  const byLocal = (root, name) => Array.from(root.getElementsByTagName('*')).filter((e) => e.localName === name);
  const title = (byLocal(opf, 'title')[0]?.textContent || '').trim();
  const author = (byLocal(opf, 'creator')[0]?.textContent || '').trim();
  const manifest = {};
  for (const item of byLocal(opf, 'item')) {
    manifest[item.getAttribute('id')] = { href: item.getAttribute('href'), type: item.getAttribute('media-type') || '' };
  }
  const paragraphs = [];
  for (const ref of byLocal(opf, 'itemref')) {
    const item = manifest[ref.getAttribute('idref')];
    if (!item || !/html|xml/.test(item.type)) continue;
    let html;
    try { html = await read(resolvePath(opfPath, item.href)); } catch (_) { continue; }
    let doc = parser.parseFromString(html, 'application/xhtml+xml');
    if (doc.getElementsByTagName('parsererror').length) doc = parser.parseFromString(html, 'text/html');
    paragraphs.push(...blocksFromHtml(doc));
  }
  return { title: title || baseName(fileName), author, paragraphs };
}

// ---------- PDF ----------
export async function parsePdf(bytes, fileName = '', onProgress = null) {
  const pdfjs = await import('../vendor/pdfjs/pdf.min.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc = new URL('../vendor/pdfjs/pdf.worker.min.mjs', import.meta.url).href;
  const pdf = await pdfjs.getDocument({ data: new Uint8Array(bytes) }).promise;
  const meta = await pdf.getMetadata().catch(() => null);
  const lines = [];
  for (let p = 1; p <= pdf.numPages; p++) {
    const page = await pdf.getPage(p);
    const tc = await page.getTextContent();
    let cur = null;
    for (const it of tc.items) {
      if (!('str' in it)) continue;
      const y = Math.round(it.transform[5]);
      const x = it.transform[4];
      const h = Math.abs(it.transform[3]) || it.height || 10;
      if (!cur || Math.abs(cur.y - y) > h * 0.5) {
        if (cur) lines.push(cur);
        cur = { text: '', y, x, h, w: 0, page: p };
      }
      cur.text += it.str;
      cur.w = Math.max(cur.w, x + (it.width || 0) - cur.x);
      if (it.hasEOL) { lines.push(cur); cur = null; }
    }
    if (cur) lines.push(cur);
    lines.push({ pageBreak: true });
    if (onProgress) onProgress(p, pdf.numPages);
  }
  const textLines = lines.filter((l) => !l.pageBreak && l.text.trim() && !/^\s*\d{1,4}\s*$/.test(l.text));
  const widths = textLines.map((l) => l.w).sort((a, b) => a - b);
  const typical = widths[Math.floor(widths.length * 0.8)] || 1;
  const paragraphs = [];
  let buf = '';
  let prev = null;
  for (const l of lines) {
    if (l.pageBreak) continue;
    const t = l.text.replace(/\s+/g, ' ').trim();
    if (!t || /^\d{1,4}$/.test(t)) continue;
    const gap = prev && prev.page === l.page ? prev.y - l.y : 0;
    const newPara = !prev || (prev.w < typical * 0.75 && /[.!?:"”»]$/.test(buf)) || gap > prev.h * 1.9;
    if (newPara && buf) { paragraphs.push(buf); buf = ''; }
    if (buf.endsWith('-') && /^[a-zа-яё]/.test(t)) buf = buf.slice(0, -1) + t;
    else buf = buf ? `${buf} ${t}` : t;
    prev = l;
  }
  if (buf) paragraphs.push(buf);
  return { title: (meta?.info?.Title || '').trim() || baseName(fileName), author: (meta?.info?.Author || '').trim(), paragraphs };
}

/** Файл из <input type=file> → книга. */
export async function parseFile(file, onProgress = null) {
  const name = file.name || 'book';
  const bytes = new Uint8Array(await file.arrayBuffer());
  const lower = name.toLowerCase();
  if (lower.endsWith('.epub')) return parseEpub(bytes, name);
  if (lower.endsWith('.fb2')) return parseFb2(bytes, name);
  if (lower.endsWith('.pdf')) return parsePdf(bytes, name, onProgress);
  if (lower.endsWith('.zip')) {
    const JSZip = await loadJSZip();
    const zip = await JSZip.loadAsync(bytes);
    const inner = Object.values(zip.files).find((f) => !f.dir && /\.(fb2|txt|epub)$/i.test(f.name));
    if (!inner) throw new Error('В архиве нет книги FB2/TXT/EPUB');
    const data = await inner.async('uint8array');
    return parseFile(new File([data], inner.name), onProgress);
  }
  if (lower.endsWith('.txt') || file.type.startsWith('text/')) return parseTxt(decodeText(bytes), name);
  throw new Error('Формат не поддерживается: нужен EPUB, FB2, TXT или PDF');
}

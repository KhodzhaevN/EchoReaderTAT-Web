// Мелочи интерфейса: значки, уведомления, листы снизу, числа по-русски.

const ICONS = {
  books: '<path d="M4 5.5A1.5 1.5 0 0 1 5.5 4H9v16H5.5A1.5 1.5 0 0 1 4 18.5z"/><path d="M9 4h4v16H9z"/><path d="M14.2 5.2l3.4-.9 3 11.6-3.4.9z"/>',
  words: '<rect x="4" y="7" width="13" height="13" rx="2.5"/><path d="M8 4h9.5A2.5 2.5 0 0 1 20 6.5V16"/><path d="M8 17l2.6-6.5L13.2 17M8.9 14.8h3.4"/>',
  star: '<path d="M12 4l2.4 5 5.4.6-4 3.7 1.1 5.3L12 16l-4.9 2.6 1.1-5.3-4-3.7 5.4-.6z"/>',
  gear: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2.2"/><circle cx="9" cy="17" r="2.2"/>',
  back: '<path d="M15 5l-7 7 7 7"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  play: '<path fill="currentColor" stroke="none" d="M8 5.5v13l10.5-6.5z"/>',
  pause: '<path fill="currentColor" stroke="none" d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z"/>',
  prev: '<path d="M6 5v14"/><path fill="currentColor" d="M18 6v12l-9-6z"/>',
  next: '<path d="M18 5v14"/><path fill="currentColor" d="M6 6v12l9-6z"/>',
  flow: '<path d="M4 7h16M4 12h16M4 17h10"/>',
  repeat: '<path d="M17 2.5l3 3-3 3"/><path d="M4 11.5v-1a5 5 0 0 1 5-5h11"/><path d="M7 21.5l-3-3 3-3"/><path d="M20 12.5v1a5 5 0 0 1-5 5H4"/>',
  echo: '<rect x="9" y="3.5" width="6" height="10.5" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3"/>',
  translate: '<path d="M4 5h9M8.5 3v2M6 5c.6 3.4 2.8 6 6 7.5M11 5c-.7 3.6-3 6.5-7 8"/><path d="M12.5 21l4-9 4 9M14 18h5"/>',
  speaker: '<path d="M4 9.5h3l4-3.5v12l-4-3.5H4z"/><path d="M15 9a4 4 0 0 1 0 6"/><path d="M17.5 6.5a7.5 7.5 0 0 1 0 11"/>',
  headphones: '<path d="M4.5 15v-2.5a7.5 7.5 0 0 1 15 0V15"/><rect x="3.5" y="14" width="4" height="6" rx="1.8"/><rect x="16.5" y="14" width="4" height="6" rx="1.8"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  trash: '<path d="M5 7h14M10 7V4.5h4V7M7 7l1 13h8l1-13"/>',
  more: '<circle cx="5.5" cy="12" r="1.3" fill="currentColor"/><circle cx="12" cy="12" r="1.3" fill="currentColor"/><circle cx="18.5" cy="12" r="1.3" fill="currentColor"/>',
  share: '<path d="M12 3v12M8 7l4-4 4 4"/><path d="M6 11H5v10h14V11h-1"/>',
  load: '<path d="M12 4v11M8 11l4 4 4-4M5 20h14"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  book: '<path d="M4 5.5C6.5 4 9.5 4 12 6c2.5-2 5.5-2 8-.5V19c-2.5-1.5-5.5-1.5-8 .5-2.5-2-5.5-2-8-.5z"/><path d="M12 6v13.5"/>',
  text: '<path d="M5 6h14M5 11h14M5 16h9"/>',
  copy: '<rect x="8.5" y="8.5" width="11.5" height="11.5" rx="2.5"/><path d="M15.5 5.5A1.5 1.5 0 0 0 14 4H6a2 2 0 0 0-2 2v8a1.5 1.5 0 0 0 1.5 1.5"/>',
  list: '<path d="M9 6h11M9 12h11M9 18h11"/><path d="M4.5 6h.01M4.5 12h.01M4.5 18h.01" stroke-width="2.6"/>',
  look: '<path d="M3 18l4.5-12L12 18M4.6 14h5.8"/><path d="M14 18l3-8 3 8M15 15.5h4"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>',
  mark: '<path d="M7 4h10v16l-5-4-5 4z"/>',
  markFill: '<path fill="currentColor" d="M7 4h10v16l-5-4-5 4z"/>',
  eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.8"/>',
  eyeOff: '<path d="M4 4l16 16M9.8 6A9.6 9.6 0 0 1 12 5.5c6 0 9.5 6.5 9.5 6.5a17 17 0 0 1-3 3.7M6.4 7.6A16.4 16.4 0 0 0 2.5 12S6 18.5 12 18.5a9.5 9.5 0 0 0 4.4-1.1"/>',
  edit: '<path d="M5 19l1-4L16.5 4.5l3 3L9 18z"/>',
  undo: '<path d="M8 5L4 9l4 4"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>',
  moon: '<path d="M19.5 14.5A8 8 0 0 1 9.5 4.5a8 8 0 1 0 10 10z"/>',
  sync: '<path d="M19 8a8 8 0 0 0-14.5 2M5 16a8 8 0 0 0 14.5-2"/><path d="M19.5 4v4.5H15M4.5 20v-4.5H9"/>',
};
export function icon(name) {
  return `<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ''}</svg>`;
}

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const app = () => $('#app');

export function plural(n, one, few, many) {
  const m10 = n % 10, m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  return m10 >= 2 && m10 <= 4 && (m100 < 10 || m100 >= 20) ? few : many;
}
export const count = (n, one, few, many) => `${n.toLocaleString('ru-RU')} ${plural(n, one, few, many)}`;
export const wordsLabel = (n) => (n >= 10000 ? `${Math.round(n / 1000).toLocaleString('ru-RU')} тыс. слов` : count(n, 'слово', 'слова', 'слов'));
/** Минуты словами: «6 мин», «1 ч 20 мин», «22 ч». */
export function time(min) {
  if (min < 1) return 'меньше минуты';
  if (min < 60) return `${Math.round(min)} мин`;
  const h = Math.floor(min / 60), m = Math.round((min % 60) / 5) * 5;
  return h >= 10 || !m || m === 60 ? `${Math.round(min / 60)} ч` : `${h} ч ${m} мин`;
}
export const megabytes = (n) => `${n > 1e9 ? (n / 1073741824).toFixed(1).replace('.', ',') + ' ГБ' : Math.max(1, Math.round(n / 1048576)) + ' МБ'}`;

let toastTimer = 0;
/** Короткое сообщение; action — { label, run }: кнопка «Отменить» и подобные. */
export function toast(text, ms = 2600, action = null) {
  const t = $('#toast');
  t.textContent = text;
  if (action) {
    const b = document.createElement('button');
    b.textContent = action.label;
    b.onclick = () => { hideToast(); action.run(); };
    t.append(b);
  }
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hideToast, ms);
}
export function hideToast() { clearTimeout(toastTimer); $('#toast').hidden = true; }

// ---------- лист снизу ----------
let onClose = null, before = null;
export const sheetOpen = () => !$('#sheet').hidden;
/** Открыть лист. Прежний закрывается вместе со своим onClose — кроме случая, когда новый заменяет его (keep). */
export function openSheet(html, { label = '', close = null, keep = false, tall = false } = {}) {
  hideToast();
  if (sheetOpen() && !keep) closeSheet();
  const s = $('#sheet');
  if (s.hidden) before = document.activeElement;
  s.onclick = s.onkeydown = null;
  $('#sheet-backdrop').classList.remove('clear');
  s.innerHTML = `<button class="grip" aria-label="Закрыть"></button>${html}`;
  s.setAttribute('aria-label', label);
  s.classList.toggle('tall', tall);
  s.style.transform = '';
  s.hidden = false;
  $('#sheet-backdrop').hidden = false;
  s.scrollTop = 0;
  if (!keep) onClose = close;
  $('.grip', s).onclick = closeSheet;
  s.focus({ preventScroll: true });
  return s;
}
export function closeSheet() {
  const s = $('#sheet');
  if (s.hidden) return;
  s.hidden = true;
  s.innerHTML = '';
  $('#sheet-backdrop').hidden = true;
  const f = onClose;
  onClose = null;
  if (before?.isConnected) before.focus({ preventScroll: true });
  before = null;
  f?.();
}
export function initSheet() {
  const s = $('#sheet');
  $('#sheet-backdrop').addEventListener('click', closeSheet);
  document.addEventListener('keydown', (e) => {
    if (!sheetOpen()) return;
    if (e.key === 'Escape') { e.preventDefault(); closeSheet(); return; }
    if (e.key !== 'Tab') return;                                 // клавиша Tab не уходит под лист
    const f = $$('button, a[href], input, select, textarea, summary', s).filter((x) => !x.disabled && x.offsetParent);
    if (!f.length) return;
    const first = f[0], last = f[f.length - 1];
    if (e.shiftKey && (document.activeElement === first || document.activeElement === s)) { e.preventDefault(); last.focus(); } else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  });
  // клавиатура iPhone закрывает низ листа: добавляем столько же места
  window.visualViewport?.addEventListener('resize', () => s.style.setProperty('--kb', `${Math.max(0, Math.round(window.innerHeight - window.visualViewport.height))}px`));
  // смахнуть вниз — закрыть (только если лист прокручен к началу)
  let y0 = null, dy = 0;
  s.addEventListener('touchstart', (e) => { y0 = s.scrollTop <= 0 && !e.target.closest('input[type=range], .scroll') ? e.touches[0].clientY : null; dy = 0; }, { passive: true });
  s.addEventListener('touchmove', (e) => {
    if (s.scrollHeight <= s.clientHeight && e.cancelable && !e.target.closest('input[type=range], .scroll, textarea')) e.preventDefault();    // короткий лист не должен прокручивать страницу под собой
    if (y0 === null) return;
    dy = e.touches[0].clientY - y0;
    if (dy < 0 || s.scrollTop > 0) { y0 = null; dy = 0; s.style.transform = ''; return; }
    if (dy > 4 && e.cancelable) e.preventDefault();
    s.style.transform = `translateY(${dy}px)`;
  }, { passive: false });
  s.addEventListener('touchend', () => { if (y0 !== null && dy > 110) closeSheet(); s.style.transform = ''; y0 = null; });
}
/** Вопрос с двумя кнопками. */
export function confirmSheet({ title, text = '', yes, bad = false, run }) {
  const s = openSheet(`<h2>${esc(title)}</h2>${text ? `<p class="lead">${esc(text)}</p>` : ''}
    <div class="actions"><button class="btn" data-a="no">Отмена</button><button class="btn ${bad ? 'bad' : 'primary'}" data-a="yes">${esc(yes)}</button></div>`, { label: title });
  $('[data-a=no]', s).onclick = closeSheet;
  $('[data-a=yes]', s).onclick = () => { closeSheet(); run(); };
  return s;
}

export function setTabs(name) {
  const tabs = $('#tabs');
  tabs.hidden = !name;
  $$('a', tabs).forEach((a) => { const on = a.dataset.tab === name; a.classList.toggle('on', on); if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  document.body.classList.toggle('reader-mode', !name);
}

export const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const isStandalone = () => window.navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;

/** Отдать файл: на телефоне — через «Поделиться», на компьютере — загрузкой. */
export async function giveFile(name, text, type = 'text/plain') {
  const blob = new Blob([text], { type });
  const file = new File([blob], name, { type });
  if (isIOS() && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return true; } catch (e) { if (e.name === 'AbortError') return false; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
  return true;
}
/** Выбрать файл. */
export function pickFile(accept, multiple = false) {
  return new Promise((resolve) => {
    const i = document.createElement('input');
    i.type = 'file'; i.accept = accept; i.multiple = multiple; i.className = 'file-input';
    i.onchange = () => { resolve(multiple ? [...i.files] : i.files[0] || null); i.remove(); };
    i.addEventListener('cancel', () => { resolve(multiple ? [] : null); i.remove(); });
    document.body.appendChild(i);
    i.click();
  });
}

// Хранилище IndexedDB: книги, тексты, звук книг, словарик, кэш переводов, статистика.
// Приложение с экрана «Домой» хранит данные отдельно от Safari, и iOS не удаляет их через 7 дней.

const DB_NAME = 'echoreader';
const DB_VERSION = 2;
let dbPromise = null;

function open() {
  dbPromise ||= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (e) => {
      const db = req.result, tx = req.transaction;
      const make = (name, opt) => (db.objectStoreNames.contains(name) ? tx.objectStore(name) : db.createObjectStore(name, opt));
      const books = make('books', { keyPath: 'id' });
      const vocab = make('vocab', { keyPath: 'id', autoIncrement: true });
      if (!vocab.indexNames.contains('norm')) vocab.createIndex('norm', 'norm', { unique: false });
      const cache = make('cache');
      make('meta');
      const texts = make('texts', { keyPath: 'id' });      // тексты — отдельно, чтобы список книг не читал их с диска
      make('files');                                       // звук и картинки книг: «книга/номер», «книга/iномер» → { type, data }
      if (e.oldVersion === 1) {
        books.openCursor().onsuccess = (ev) => {
          const c = ev.target.result;
          if (!c) return;
          if (c.value.isText) { texts.put({ id: c.value.id.replace(/:text$/, ''), paras: c.value.paras }); c.delete(); }
          c.continue();
        };
        // карточки слов прошлых версий могли запомнить мусор запасного переводчика — собираем заново
        cache.openCursor(IDBKeyRange.bound('w|', 'w|\uffff')).onsuccess = (ev) => { const c = ev.target.result; if (c) { c.delete(); c.continue(); } };
      }
    };
    let done = false;
    req.onsuccess = () => { done = true; req.result.onversionchange = () => { req.result.close(); dbPromise = null; }; resolve(req.result); };
    req.onerror = () => { dbPromise = null; reject(req.error); };
    // прежняя страница ещё закрывается после обновления — ждём; отказ, только если база занята другой вкладкой
    req.onblocked = () => setTimeout(() => { if (!done) { dbPromise = null; reject(new Error('EchoReader открыт в другой вкладке. Закройте её и попробуйте снова')); } }, 8000);
  });
  return dbPromise;
}

const wrap = (req) => new Promise((resolve, reject) => { req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); });
const store = async (name, mode = 'readonly') => (await open()).transaction(name, mode).objectStore(name);

export async function get(name, key) { return wrap((await store(name)).get(key)); }
export async function put(name, value, key) { const s = await store(name, 'readwrite'); return wrap(key === undefined ? s.put(value) : s.put(value, key)); }
export async function del(name, key) { return wrap((await store(name, 'readwrite')).delete(key)); }
export async function all(name) { return wrap((await store(name)).getAll()); }
export async function keys(name, range) { return wrap((await store(name)).getAllKeys(range)); }
export async function clear(name) { return wrap((await store(name, 'readwrite')).clear()); }
export async function byIndex(name, index, value) { return wrap((await store(name)).index(index).getAll(value)); }

export async function listBooks() { return (await all('books')).sort((a, b) => (b.opened || b.added) - (a.opened || a.added)); }
export async function getBookText(id) { return get('texts', id); }
export async function saveBook(meta, text, audio = null, images = null) {
  await put('texts', { id: meta.id, ...text });
  // звук — байтами, а не Blob: Blob в IndexedDB Safari сохраняет не всегда (например, в закрытой вкладке)
  if (audio) for (let i = 0; i < audio.length; i++) await put('files', { type: audio[i].blob.type, data: await audio[i].blob.arrayBuffer() }, `${meta.id}/${i}`);
  if (images) for (let i = 0; i < images.length; i++) await put('files', { type: images[i].type, data: await images[i].arrayBuffer() }, `${meta.id}/i${i}`);
  await put('books', meta);
}
export async function bookPicture(id, n) { const f = await get('files', `${id}/i${n}`); return f ? new Blob([f.data], { type: f.type }) : null; }
export async function bookSound(id, n) { const f = await get('files', `${id}/${n}`); return f ? new Blob([f.data], { type: f.type }) : null; }
export async function deleteBook(id) {
  await del('books', id);
  await del('texts', id);
  await del('files', IDBKeyRange.bound(`${id}/`, `${id}/\uffff`));
}
export async function requestPersist() {
  try { if (navigator.storage?.persist) return await navigator.storage.persist(); } catch (_) { /* не во всех браузерах */ }
  return false;
}

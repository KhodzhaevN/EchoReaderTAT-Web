// Хранилище в IndexedDB: книги, словарь, кэш переводов.
// Приложение с экрана «Домой» хранит данные отдельно от Safari, и iOS не удаляет их через 7 дней.

const DB_NAME = 'echoreader';
const DB_VERSION = 1;
let dbPromise = null;

function open() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('books')) db.createObjectStore('books', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('vocab')) {
          const v = db.createObjectStore('vocab', { keyPath: 'id', autoIncrement: true });
          v.createIndex('norm', 'norm', { unique: false });
        }
        if (!db.objectStoreNames.contains('cache')) db.createObjectStore('cache');
        if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta');
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbPromise;
}

function wrap(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function store(name, mode = 'readonly') {
  const db = await open();
  return db.transaction(name, mode).objectStore(name);
}

export async function get(name, key) { return wrap((await store(name)).get(key)); }
export async function put(name, value, key) {
  const s = await store(name, 'readwrite');
  return wrap(key === undefined ? s.put(value) : s.put(value, key));
}
export async function del(name, key) { return wrap((await store(name, 'readwrite')).delete(key)); }
export async function all(name) { return wrap((await store(name)).getAll()); }
export async function byIndex(name, index, value) {
  return wrap((await store(name)).index(index).getAll(value));
}

// Книги храним в двух частях: краткая карточка (для списка) и текст — чтобы список открывался быстро.
export async function listBooks() {
  const metas = (await all('books')).filter((b) => !b.isText);
  return metas.sort((a, b) => (b.opened || b.added) - (a.opened || a.added));
}
export async function getBookText(id) { return get('books', `${id}:text`); }
export async function saveBook(meta, text) {
  await put('books', { id: `${meta.id}:text`, isText: true, ...text });
  await put('books', meta);
}
export async function deleteBook(id) {
  await del('books', id);
  await del('books', `${id}:text`);
}

export async function requestPersist() {
  try {
    if (navigator.storage && navigator.storage.persist) return await navigator.storage.persist();
  } catch (_) { /* не во всех браузерах */ }
  return false;
}

// Скачать переводчик в телефон: одно и то же из настроек, карточки и с полки.
import * as db from './db.js';
import * as mt from './mt.js';
import { resetSources } from './translate.js';
import { toast } from './ui.js';

let busy = false;
/** out(текст) — куда писать ход загрузки. Возвращает true, когда переводчик готов. */
export async function getTranslator(out = () => {}) {
  if (busy) return false;
  busy = true;
  try {
    await mt.download((x) => out(`Скачиваю переводчик: ${Math.round(x * 100)} %`));
    out('Проверяю…');
    await mt.translate(['Hello.']);
    resetSources();
    db.requestPersist();
    toast('Готово: теперь перевод работает и без интернета', 3500);
    return true;
  } catch (e) {
    out(navigator.onLine ? `Не получилось: ${e.message}` : 'Нет интернета: скачать переводчик пока нельзя');
    return false;
  } finally { busy = false; }
}
/** Можно ли предложить: устройство подходит, а переводчик ещё не скачан. */
export const canOffer = async (tl) => tl === 'ru' && mt.supported() && !mt.crashed() && !(await mt.ready());

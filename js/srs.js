// Интервальное повторение — те же правила, что в ContexTAT (contextat/srs.py, core/Srs.kt): прогресс слова общий.
// Время — секунды, интервал — дни.
export const AGAIN = 1, HARD = 2, GOOD = 3, EASY = 4;
export const LABELS = { [AGAIN]: 'Снова', [HARD]: 'Трудно', [GOOD]: 'Хорошо', [EASY]: 'Легко' };
const DAY = 86400, LEARN = [60, 600], RELEARN = [600], MAX = 365 * 3;
export const fresh = () => ({ state: 'new', step: 0, interval: 0, ease: 2.5, reps: 0, lapses: 0, due: 0, srs: 0 });

export function schedule(card, rating, now) {
  const c = { ...fresh(), ...pick(card) };
  c.reps += 1;
  const state = c.state || 'new';
  if (state !== 'review') {
    const again = state === 'relearning', steps = again ? RELEARN : LEARN, stage = again ? 'relearning' : 'learning';
    if (rating === AGAIN) return { ...c, state: stage, step: 0, due: now + steps[0] };
    if (rating === HARD) return { ...c, state: stage, due: now + (c.step === 0 && steps.length > 1 ? (steps[0] + steps[1]) / 2 : steps[Math.min(c.step, steps.length - 1)]) };
    if (rating === GOOD) {
      if (c.step + 1 < steps.length) return { ...c, state: stage, step: c.step + 1, due: now + steps[c.step + 1] };
      const i = again ? Math.max(1, c.interval || 1) : 1;
      return { ...c, state: 'review', step: 0, interval: i, due: now + i * DAY };
    }
    const i = again ? Math.max(2, (c.interval || 1) * 1.5) : 4;
    return { ...c, state: 'review', step: 0, interval: i, due: now + i * DAY };
  }
  const i = Math.max(c.interval || 1, 1);
  let ease = c.ease || 2.5;
  if (rating === AGAIN) return { ...c, state: 'relearning', step: 0, ease: Math.max(1.3, ease - 0.2), interval: Math.max(1, i * 0.3), due: now + RELEARN[0], lapses: c.lapses + 1 };
  let next;
  if (rating === HARD) { ease = Math.max(1.3, ease - 0.15); next = Math.max(i + 1, i * 1.2); }
  else if (rating === GOOD) next = Math.max(i + 1, i * ease);
  else { ease += 0.15; next = Math.max(i + 2, i * ease * 1.3); }
  next = Math.min(next, MAX);
  return { ...c, state: 'review', ease, interval: next, due: now + next * DAY };
}
const pick = (c) => { const o = {}; for (const k of Object.keys(fresh())) if (c[k] !== undefined && c[k] !== null) o[k] = c[k]; return o; };

export function human(sec) {
  if (sec < 60) return '<1 мин';
  if (sec < 3600) return `${Math.round(sec / 60)} мин`;
  if (sec < DAY) return `${Math.round(sec / 3600)} ч`;
  if (sec < 30 * DAY) return `${Math.round(sec / DAY)} д`;
  if (sec < 365 * DAY) return `${Math.round(sec / DAY / 30)} мес`;
  return `${(sec / DAY / 365).toFixed(1)} г`;
}

const NEW_A_DAY = 15;
/** Что повторять сейчас: сначала слова, которым подошёл срок, затем новые (не больше 15 в день). */
export function queue(words, now, introducedToday = 0) {
  const due = words.filter((w) => w.state && w.state !== 'new' && w.due <= now + 600).sort((a, b) => a.due - b.due);
  const add = words.filter((w) => !w.state || w.state === 'new').sort((a, b) => b.added - a.added).slice(0, Math.max(0, NEW_A_DAY - introducedToday));
  return [...due, ...add];
}

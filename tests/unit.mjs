// Проверка логики без браузера:  node tests/unit.mjs
// Повторение, фразовые глаголы и слияние словарей проверяются на тех же примерах, что программы ContexTAT для Windows и Android.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import zlib from 'node:zlib';

const at = (p) => new URL(`../${p}`, import.meta.url);
const text = await import(at('js/text.js')), lemma = await import(at('js/lemma.js')), dict = await import(at('js/dict.js'));
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };          // translate.js смотрит флаги переводчика
const translate = await import(at('js/translate.js'));
const srs = await import(at('js/srs.js')), sync = await import(at('js/sync.js')), { Phrasals } = await import(at('js/phrasal.js'));
const read = (p) => fs.readFileSync(at(p), 'utf8');
const core = JSON.parse(read('tests/cases/contextat_core.json')), shared = JSON.parse(read('tests/cases/contextat_sync.json'));
const phrasals = read('dict/phrasals.tsv');
dict.useDict(zlib.gunzipSync(fs.readFileSync(at('dict/en-ru.txt.gz'))).toString(), read('dict/levels.txt'), phrasals);

let n = 0;
const test = (name, fn) => { try { fn(); n += 1; console.log(`  ok  ${name}`); } catch (e) { console.error(`НЕТ  ${name}\n${e.message}`); process.exitCode = 1; } };

test('фразы: сокращения, инициалы, время, речь автора', () => {
  const s = text.splitSentences;
  assert.deepEqual(s('Mr. Smith met Dr. Brown at 5 p.m. They talked.'), ['Mr. Smith met Dr. Brown at 5 p.m.', 'They talked.']);
  assert.deepEqual(s('He said no. She left the room.'), ['He said no.', 'She left the room.']);
  assert.deepEqual(s('Room no. 5 is free. Take it.'), ['Room no. 5 is free.', 'Take it.']);
  assert.deepEqual(s('It was I. She knew it.'), ['It was I.', 'She knew it.']);
  assert.deepEqual(s('J. K. Rowling wrote it. Everyone read it.'), ['J. K. Rowling wrote it.', 'Everyone read it.']);
  assert.deepEqual(s('We bought apples, pears, etc. Then we went home.'), ['We bought apples, pears, etc.', 'Then we went home.']);
  assert.deepEqual(s('The U.S. Army came. It was cold.'), ['The U.S. Army came.', 'It was cold.']);
  assert.deepEqual(s('"Wait!" he cried. "Stop..." she said.'), ['"Wait!" he cried.', '"Stop..." she said.']);
  assert.deepEqual(s('Who is it from? — I asked. — It is a letter.'), ['Who is it from? — I asked.', '— It is a letter.']);
  assert.deepEqual(s('It costs 3.14 dollars. Cheap!'), ['It costs 3.14 dollars.', 'Cheap!']);
  assert.equal(s(`${'word, '.repeat(120)}end.`).every((x) => x.length <= 310), true);
});
test('фразы: ни одна буква не теряется', () => {
  const t = 'He paused... then ran! "Why?" she asked, "Who knows." 1. First. — Да, — сказал он. «Пойдём»… And so on';
  assert.equal(text.splitSentences(t).join(' ').replace(/\s/g, ''), t.replace(/\s/g, ''));
});
test('слова: апострофы, дефисы, слово под пальцем', () => {
  assert.deepEqual(text.wordsOf("The boys’ mother-in-law didn't say 'stop'.").map((x) => x.w), ['The', 'boys’', 'mother-in-law', "didn't", 'say', 'stop']);
  const w = text.wordsOf('gave up, then left');
  assert.equal(text.wordIndexAt(w, 6), 1);
  assert.equal(text.wordIndexAt(w, 8), 1);
  assert.equal(text.wordIndexAt(w, 500), -1);
});
test('абзацы: русские строки, разделители, водяные знаки, место из оглавления', () => {
  const p = text.buildParagraphs([{ text: 'Chapter 1', h: 1, id: 'a' }, 'Глава первая', '* * *', 'Hello there. How are you?', '✦ ✦ ✦', '✦', 'site.com', 'Bye.', 'site.com', 'site.com', '· 2 ·', { text: '***', id: 'b' }, 'End.']);
  assert.deepEqual(p.map((x) => (x.h ? 'h' : x.ru ? 'ru' : x.sep ? '-' : 'p')).join(' '), 'h ru p - p - p');
  assert.equal(p[6].id, 'b');
  assert.equal(text.countWords(p), 9);
  assert.equal(text.spoken('Part 1 · Часть 1'), 'Part 1');
  assert.equal(text.spoken('✦ Только русский'), '');
});
test('оглавление: из книги и из заголовков', () => {
  const p = text.buildParagraphs([{ text: 'Chapter 1', h: 1 }, { text: 'The Storm', h: 1 }, 'Text.', { text: 'Chapter 2', h: 1 }, 'More.']);
  assert.deepEqual(text.buildToc(p), [{ t: 'Chapter 1. The Storm', p: 0, l: 0 }, { t: 'Chapter 2', p: 3, l: 0 }]);
});
test('начальная форма: правильные и неправильные', () => {
  const b = (w) => lemma.baseOf(w, dict.hasWord);
  const want = { gave: 'give', wandered: 'wander', hoping: 'hope', hopping: 'hop', wolves: 'wolf', studied: 'study', making: 'make', stopped: 'stop', children: 'child', "don't": 'do', happier: 'happy', saw: 'see', lying: 'lie', wedding: 'wedding', coffins: 'coffin', 'give up': 'give up', opening: 'opening', visited: 'visit' };
  for (const [w, x] of Object.entries(want)) assert.equal(b(w), x, `${w}: ${b(w)} вместо ${x}`);
});
test('словарь: статьи, формы, современные слова', () => {
  const t = (w) => dict.entriesOf(dict.article(w)).flatMap((e) => e.terms);
  assert.ok(t('hoarse').includes('хриплый'));
  assert.ok(t('gave').includes('давать'));
  assert.ok(t('lay').includes('класть') && t('lay').includes('лежать'));
  assert.ok(t('left').includes('левый') && t('left').includes('покидать'));
  assert.ok(t('colour').includes('цвет') && t('color').includes('цвет'));
  assert.ok(t('website').includes('сайт') && t('afraid').includes('испуганный'));
  assert.equal(dict.article('gave').ipa, 'geɪv');
  assert.equal(dict.unfold("we're"), 'we are');
  assert.equal(dict.article('xyzzyq'), null);
  assert.equal(dict.levelOf('the'), 'A1');
  assert.ok(['C1', 'C2'].includes(dict.levelOf('hoarse')));
});
test('значение по переводу фразы: в словарик идёт одно значение, а не все подряд', () => {
  const best = (w, tr) => translate.bestOf(dict.entriesOf(dict.article(w)), tr);
  assert.equal(best('left', 'Он покинул комнату').tr, 'покидать');
  assert.equal(best('left', 'Она подняла левую руку').tr, 'левый');
  assert.equal(best('bank', 'Мы сидели на берегу реки').tr, 'берег');
  assert.equal(best('coffin', '').tr, 'гроб');
  assert.equal(best('gave', 'Она дала мне ключ').of, 'give');
  assert.equal(best('strange', 'Это была странная страна').hit, 'странный');
  assert.deepEqual(['странный', 'запирать', 'улыбаться', 'берег', 'волосы', 'дом'].map(translate.stem), ['странн', 'запир', 'улыб', 'берег', 'волос', 'дом']);
});
test('значение в этой фразе: чужое слово не показывается', () => {
  const c = translate.cleanContext;
  assert.equal(c('и он выглядел', 'looked', ['гл.']), 'выглядел');
  assert.equal(c('«запер»', 'locked', ['гл.']), 'запер');
  assert.equal(c('этом', 'coffin', ['сущ.']), '');
  assert.equal(c('долго', 'gave', ['гл.']), '');
  assert.equal(c('в гробнице', 'tomb', ['сущ.']), 'гробнице');
  assert.equal(c('проехать через сердце Люси', 'heart', ['сущ.']), '');
  assert.equal(c('бросил курить', 'gave up', []), 'бросил курить');
});
test(`фразовые глаголы: ${core.phrasal.length} примеров ContexTAT`, () => {
  const ph = new Phrasals(phrasals.split('\n'));
  for (const c of core.phrasal) {
    const got = ph.groups(c.text).map((g) => { const o = ph.ordered(c.text, g, c.tr); return [g.key, g.words, o[0], o]; });
    assert.deepEqual(got, c.groups, c.text);
  }
});
test(`повторение: ${core.srs.length} примеров ContexTAT`, () => {
  for (const c of core.srs) {
    const got = srs.schedule(c.card, c.rating, c.now);
    for (const [k, v] of Object.entries(c.next)) typeof v === 'number' ? assert.ok(Math.abs(got[k] - v) < 0.01, `${k}: ${got[k]} ≠ ${v}`) : assert.equal(got[k], v);
  }
});
test(`общий словарь: ${shared.cases.length} слияний ContexTAT, порядок и повторы не важны`, () => {
  for (const [i, c] of shared.cases.entries()) {
    const m = sync.merge(c.a, c.b, shared.now), want = sync.merge(c.merged, {}, shared.now);
    assert.deepEqual(m.words, want.words, `слова, пример ${i}`);
    assert.deepEqual(m.deleted, want.deleted, `удалённые, пример ${i}`);
    assert.deepEqual(m.reviews, want.reviews, `ответы, пример ${i}`);
    assert.deepEqual(sync.merge(c.b, c.a, shared.now), m);
    assert.deepEqual(sync.merge(m, c.a, shared.now), m);
  }
  for (const [a, b] of core.normalize) assert.equal(sync.normalize(a), b);
});
test('общий словарь: туда и обратно слово не меняется, ключ — начальная форма', () => {
  const v = [{ id: 7, term: 'gave up', norm: 'give up', base: 'give up', translation: 'бросить', ipa: '', pos: 'фраз. гл.', definition: '', context: 'He gave up.', context_tr: 'Он бросил.', source: 'Dracula', audio: '', notes: '',
    added: 1798000000123, upd: 1798000000.123, book: 'Dracula', bookId: 'b1', ...srs.fresh() }];
  const state = sync.merge(sync.toState(v), {}, 1798000500);
  assert.deepEqual(Object.keys(state.words), ['give up']);
  assert.deepEqual(sync.fromState(state, v), { put: [], drop: [] });
  const other = sync.merge(state, { words: {}, deleted: { 'give up': 1798000400 } }, 1798000500);
  assert.equal(sync.fromState(other, v).drop[0].id, 7);
});
console.log(process.exitCode ? 'Есть ошибки' : `Все ${n} проверок прошли`);

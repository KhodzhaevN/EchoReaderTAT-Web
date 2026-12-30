// Начальная форма слова: gave → give, running → run, wolves → wolf. Правильные формы проверяются по словарю.

const IRREGULAR = `be:am is are was were been being 'm 're|have:has had having 've|do:does did done doing|go:goes went gone going|say:says said saying|
get:gets got gotten getting|make:makes made making|know:knew known|think:thought|take:took taken taking|see:saw seen|come:came coming|give:gave given giving|
find:found|tell:told|become:became becoming|leave:left leaving|feel:felt|put:puts putting|bring:brought|begin:began begun beginning|keep:kept|hold:held|
write:wrote written writing|stand:stood|hear:heard|let:lets letting|mean:meant|set:sets setting|meet:met|run:ran running|pay:paid|sit:sat sitting|speak:spoke spoken|
lie:lay lain lying|lead:led|read:reads reading|grow:grew grown|lose:lost losing|fall:fell fallen|send:sent|build:built|understand:understood|draw:drew drawn|
break:broke broken|spend:spent|cut:cuts cutting|rise:rose risen rising|drive:drove driven driving|buy:bought|wear:wore worn|choose:chose chosen choosing|
seek:sought|throw:threw thrown|catch:caught|deal:dealt|win:won winning|forget:forgot forgotten forgetting|lay:laid|sell:sold|fight:fought|bear:bore borne born|
teach:taught|eat:ate eaten|sing:sang sung|strike:struck stricken|hang:hung|shake:shook shaken shaking|ride:rode ridden riding|feed:fed|shoot:shot|drink:drank drunk|
hit:hits hitting|arise:arose arisen|fly:flew flown flies|spread:spreads|sleep:slept|cost:costs|beat:beaten|light:lit|bind:bound|cast:casts|hide:hid hidden hiding|
swing:swung|steal:stole stolen|sweep:swept|wake:woke woken waking|ring:rang rung|spring:sprang sprung|shut:shuts shutting|burst:bursts|stick:stuck|bend:bent|
bite:bit bitten biting|freeze:froze frozen|tear:tore torn|swear:swore sworn|sink:sank sunk sunken|swim:swam swum swimming|dig:dug digging|slide:slid sliding|
creep:crept|weep:wept|kneel:knelt|flee:fled|lend:lent|bleed:bled|breed:bred|spin:spun spinning|sling:slung|cling:clung|fling:flung|sting:stung|string:strung|
wring:wrung|grind:ground|wind:wound|shrink:shrank shrunk|stink:stank stunk|slay:slew slain|tread:trod trodden|forgive:forgave forgiven|forbid:forbade forbidden|
withdraw:withdrew withdrawn|undergo:underwent undergone|overcome:overcame|mistake:mistook mistaken|foresee:foresaw foreseen|shine:shone|dive:dove|blow:blew blown|
quit:quits quitting|split:splits splitting|hurt:hurts|bet:bets betting|rid:rids ridding|thrust:thrusts|weave:wove woven|strive:strove striven|stride:strode|
spit:spat spitting|speed:sped|dream:dreamt|learn:learnt|burn:burnt|spell:spelt|smell:smelt|spill:spilt|spoil:spoilt|lean:leant|leap:leapt|
show:shown|sew:sewn|sow:sown|mow:mown|prove:proven|swell:swollen|shear:shorn|shed:sheds shedding|will:would 'll|can:could|may:might|shall:should|
good:better best|bad:worse worst|far:farther farthest further furthest|little:less least|much:more most|many:more most|old:elder eldest|
man:men|woman:women|child:children|foot:feet|tooth:teeth|goose:geese|mouse:mice|louse:lice|ox:oxen|person:people|die:dice dies died dying|penny:pence|
wife:wives|life:lives|knife:knives|wolf:wolves|half:halves|shelf:shelves|self:selves|thief:thieves|leaf:leaves|loaf:loaves|calf:calves|elf:elves|scarf:scarves|hoof:hooves|
tie:tying|vie:vying|I:me my mine myself|he:him his himself|she:her hers herself|it:its itself|we:us our ours ourselves|they:them their theirs themselves|you:your yours yourself yourselves|
this:these|that:those|who:whom whose|a:an`;

const FORMS = new Map();
const KIND = new Map();                                            // форма → часть речи основы: «left» — от глагола leave, а не от «отпуск»
let kind = 'гл.';
for (const row of IRREGULAR.replace(/\s*\n\s*/g, '').split('|')) {
  const [base, forms] = row.split(':');
  kind = { good: 'прил.', man: 'сущ.', tie: 'гл.', I: '' }[base] ?? kind;
  for (const f of forms.split(' ')) {
    if (!FORMS.has(f)) FORMS.set(f, []);
    FORMS.get(f).push(base.toLowerCase());
    KIND.set(`${f}>${base.toLowerCase()}`, base === 'die' && f !== 'dice' ? 'гл.' : kind);
  }
}
/** Какие части речи основы относятся к этой форме: gave → глагол, wolves → существительное, pulls → и то и другое. */
export function kindsOf(word, base) {
  const k = KIND.get(`${word}>${base}`);
  if (k !== undefined) return k ? [k] : [];
  if (/(?:ed|ing|in')$/.test(word)) return ['гл.'];
  if (/(?:er|est)$/.test(word)) return ['прил.', 'нареч.'];
  if (/s$/.test(word)) return ['сущ.', 'гл.'];
  return [];
}
/** Неправильная форма глагола: в книгах «saw» почти всегда «видел», а не «пила». */
const OWN_FIRST = new Set(['ground', 'wound', 'bit', 'dove', 'shot', 'bound', 'thought', 'wove', 'dug']);
export const verbForm = (word) => !OWN_FIRST.has(word) && (FORMS.get(word) || []).some((b) => KIND.get(`${word}>${b}`) === 'гл.');
const CONTRACTED = [["n't", ''], ["'re", ''], ["'ll", ''], ["'ve", ''], ["'m", ''], ["'d", ''], ["'s", ''], ["s'", 's']];
const V = 'aeiou';

/** Возможные начальные формы, лучшая — первой. known(слово) — есть ли слово в словаре. */
export function lemmas(word, known = () => true) {
  let w = word.toLowerCase().replace(/’/g, "'");
  const out = [];
  const add = (x) => { if (x && x.length > 1 && !out.includes(x) && known(x)) out.push(x); };
  for (const [tail, back] of CONTRACTED) {
    if (w.endsWith(tail) && w.length > tail.length) { w = w.slice(0, -tail.length) + back; if (w === 'ca') w = 'can'; if (w === 'wo') w = 'will'; if (w === 'sha') w = 'shall'; add(w); break; }
  }
  for (const b of FORMS.get(w) || []) add(b);
  const cut = (n) => w.slice(0, -n);
  const undouble = (x) => (x.length > 2 && x[x.length - 1] === x[x.length - 2] && !V.includes(x[x.length - 1]) ? x.slice(0, -1) : '');
  const verb = (x) => {
    if (/[^aeiou]i$/.test(x)) add(`${x.slice(0, -1)}y`);
    if (undouble(x) && !/(?:ll|ss|ff|zz)$/.test(x)) add(undouble(x));
    if (/^[^aeiou]*[aeiouy][bcdfgklmnprstvz]$/.test(x) && known(`${x}e`)) { add(`${x}e`); return; }   // hoping — от hope: у hop согласная удвоилась бы
    add(x); add(`${x}e`);
    if (undouble(x)) add(undouble(x));
  };
  if (w.length > 3) {
    if (w.endsWith('ies')) { add(`${cut(3)}y`); add(`${cut(3)}ie`); }
    if (w.endsWith('es')) { if (/(?:s|x|z|ch|sh|o)es$/.test(w)) add(cut(2)); add(cut(1)); add(cut(2)); if (w.endsWith('ves')) { add(`${cut(3)}f`); add(`${cut(3)}fe`); } }
    else if (w.endsWith('s') && !/(?:ss|us|is)$/.test(w)) add(cut(1));
    if (w.endsWith('ied')) add(`${cut(3)}y`);
    if (w.endsWith('ed')) verb(cut(2));
    if (w.endsWith('ing') && w.length > 4) verb(cut(3));
    if (w.endsWith("in'")) verb(cut(3));
    if (w.endsWith('er') && w.length > 4) verb(cut(2));
    if (w.endsWith('est') && w.length > 5) verb(cut(3));
    if (w.endsWith('ily')) add(`${cut(3)}y`);
    if (w.endsWith('ly')) { add(cut(2)); add(`${cut(1)}e`); add(`${cut(2)}le`.replace(/lle$/, 'le')); }
    if (w.endsWith('ness')) { add(cut(4)); add(`${cut(5)}y`); }
  }
  return out;
}

/** Ключ слова в словарике: одна запись на все формы («pull», «pulled», «pulling»). */
export function baseOf(word, known) {
  const w = word.toLowerCase().replace(/’/g, "'");
  if (/\s/.test(w)) return w;                                      // фразы и фразовые глаголы — как есть
  const irregular = FORMS.get(w);
  if (irregular) return irregular[0];
  const strong = lemmas(w, known).filter((x) => !/(?:ly|ness|er|est)$/.test(w) || known(w) === false);
  if (!strong.length) return w;
  // «wedding», «building», «interesting» — самостоятельные слова: словарь знает их сам
  if (/ing$/.test(w) && known(w)) return w;
  return strong[0];
}

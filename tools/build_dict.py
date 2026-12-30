"""Словарь для карточки слова без интернета: англо-русский словарь В. К. Мюллера (7-е изд.) → dict/en-ru.txt.gz.

Источник — пакет Debian/Ubuntu mueller7-dict (GPL-2.0-or-later, S. Starostin, E. S. Cymbalyuk):

    apt-get download mueller7-dict && dpkg-deb -x mueller7-dict_*.deb x
    python tools/build_dict.py x/usr/share/dictd/mueller7 dict/en-ru.txt.gz

Порядок частей речи — по живому употреблению (tools/pos_order.tsv: «want» — сначала глагол), файл считается из корпуса Брауна:

    python tools/build_dict.py --pos-order brown/ tools/pos_order.tsv x/usr/share/dictd/mueller7

Строка файла: слово ⇥ транскрипция ⇥ статья. Статья: «часть речи:значение|значение~пример = перевод», части речи через «;;».
Формы слова: «=give» (gave → give). Строки отсортированы — приложение ищет делением пополам, без разбора всего файла.
"""
import gzip
import re
import sys
from pathlib import Path

B64 = {c: i for i, c in enumerate("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/")}
POS = {"n": "сущ.", "v": "гл.", "a": "прил.", "adv": "нареч.", "prep": "предл.", "cj": "союз", "conj": "союз", "pron": "мест.",
       "int": "межд.", "num": "числ.", "poss": "мест.", "demonstr": "мест.", "inter": "мест.", "indef": "мест.", "rel": "мест.",
       "pers": "мест.", "refl": "мест.", "emph": "мест."}
IPA = [("ɘ:", "ɔː"), ("ɜ:", "\1"), ("ɘ", "ɒ"), ("ɛɪ", "eɪ"), ("ɛɜ", "eə"), ("ɜ", "ə"), ("\1", "ɜː"), ("ɛ", "e"), ("ʊ:", "uː"), ("u:", "uː"),
       ("a:", "ɑː"), ("i:", "iː"), (":", "ː"), ("↗", "ˈ"), ("↘", "ˌ")]
CYR = re.compile(r"[А-Яа-яЁё]")
FORM = re.compile(r"^(?:_(?:p|pp|p-p|past|pl|pres|sing|comp|superl|ger)[-\w]*\.?\s*(?:и|,)?\s*)+(?:ч\.\s*)?от\s+([a-z][a-z' -]*?)(?:\s+[IVX]+)?(?:,?\s*\d.*)?$")


def num(s):
    v = 0
    for c in s:
        v = v * 64 + B64[c]
    return v


def ipa(s):
    for a, b in IPA:
        s = s.replace(a, b)
    return re.sub(r"\s+", " ", s).strip()


def clean(s):
    s = re.sub(r"(?:^|(?<=\s))(?:\d+\.\s*)?(?:_?употр\.\s*)?_?как\s+_?(?:прил|сущ|нареч|мест|глагол-связка)[-а-яё]*\.?", " ", s)
    s = re.sub(r"\{[^{}]*(?:\}|$)", " ", s)                                     # отсылки «{см. тж.}»
    s = re.sub(r"^[^а-яё]*полная форма\).*?(?:редуцированн\w+ форм\w+\)|$)", " ", s)
    s = re.sub(r"_[А-Яа-яЁёA-Za-z-]+\.(?:-[а-яё]+\.)?|_(?=\W|$)", " ", s)       # пометы _разг. _воен. _comp.
    s = re.sub(r"\([^()]*(?:тж\.|обыкн\.|преим\.|см\.|тк\.|особ\.|on, upon|-?\s*[a-z]+\s*-\s*[a-z]+)[^()]*\)", " ", s)
    s = re.sub(r"\((?:[a-z ,-]+)\)", " ", s)                                   # (on), (laid)
    s = re.sub(r"\s+([,.;:!?)])", r"\1", re.sub(r"\s+", " ", s))
    return re.sub(r"^[\s,.;:]+|[\s,;:]+$", "", s)


def sense(text):
    """Одно значение → (русские толкования, примеры)."""
    text = re.sub(r"(?:^|\s)[а-я]\)\s", " ; ", text)                           # подзначения а) б) — в общий ряд
    glosses, ex = [], []
    for part in clean(text).split(";"):
        part = part.strip(" ,.")
        if not part:
            continue
        m = re.match(r"^([A-Za-z][^А-Яа-яЁё]*?)\s*((?:\([^()]*\)\s*)?[А-Яа-яЁё].*)$", part)
        if m:
            en, ru = m.group(1).strip(" ,.(="), m.group(2).strip(" ,.")
            if 1 < len(en.split()) < 9 and len(en) < 60 and len(ru) < 70 and "(или" not in en and not re.search(r"\b(?:smb|smth|one's)\b.*\b(?:smb|smth)\b", en):
                ex.append((en, ru))
        elif CYR.search(part):
            g = re.sub(r"\s*[A-Za-z][A-Za-z' ,-]*$", "", part).strip(" ,.(=")
            if g and len(g) < 90 and g not in glosses and not re.match(r"^(?:тж|ср|см|напр)\b", g):
                glosses.append(g)
    return "; ".join(glosses), ex


def article(raw):
    lines = raw.split("\n")
    head = lines[0].strip()
    body = " ".join(x.strip() for x in lines[1:])
    body = re.sub(r"(\S)-\s(?=[а-яё])", r"\1-", body)
    tr = re.search(r"\[([^\]]+)\]", body)
    tr = ipa(tr.group(1)) if tr else ""
    groups, base = [], ""
    for hom in re.split(r"(?:^|\s)_[IVX]+\s*(?=[\[_\d])", body):
        hom = re.sub(r"\[[^\]]*[ɪʊəɜɘɛæʌθðʃʒŋː:a-z↗][^\]]*\]", " ", hom, count=1).strip()
        if not hom:
            continue
        f = FORM.match(re.sub(r"\s+", " ", re.sub(r"^\d+\.\s*", "", hom)).strip())
        if f and len(re.findall(r"(?:^|\s)\d+\.\s*_", hom)) < 2:
            base = base or f.group(1).strip()
            continue
        parts = re.split(r"(?:^|\s)\d+\.\s*(?=_[a-z])", hom)
        for g in parts:
            g = g.strip()
            f = FORM.match(re.sub(r"\s+", " ", g))
            if f:
                base = base or f.group(1).strip()
                continue
            m = re.match(r"^((?:_[a-z][a-z-]*\.\s*)+)", g)
            if not m:
                same = re.match(r"^=\s*([a-z][a-z' -]*?)(?:\s+[IVX]+)?(?:\s+\d.*)?$", g)
                if same:
                    base = base or same.group(1).strip()
                    continue
                if not groups and CYR.search(g):
                    groups.append(["", [sense(x) for x in re.split(r"(?:^|\s)\d+\)\s*", re.sub(r"^[a-z]\s", "", g))]])
                continue
            tags = re.findall(r"_([a-z-]+)\.", m.group(1))
            pos = next((POS[t] for t in tags if t in POS), "")
            rest = g[m.end():]
            same = re.match(r"^\s*=\s*([a-z][a-z' -]*?)(?:\s+[IVX]+)?(?:\s+\d.*)?$", rest)
            if same:
                base = base or same.group(1).strip()
                continue
            groups.append([pos, [sense(x) for x in re.split(r"(?:^|\s)\d+\)\s*", rest)]])
    out = []
    for pos, ss in groups:
        ss = [(g, e) for g, e in ss if g]
        pos = pos or ("гл." if ss and re.match(r"\w+(?:ть|ться|ти|чь)\b", ss[0][0]) else "сущ." if ss and not re.match(r"\w+(?:ый|ий|ой)\b", ss[0][0]) else "")
        if not ss:
            continue
        for old in out:
            if old[0] == pos:
                old[1] += ss
                break
        else:
            out.append([pos, ss])
    return head, tr, out, base


def load(src):
    raw = gzip.open(src + ".dict.dz").read()
    seen = {}
    for line in Path(src + ".index").read_text(encoding="utf-8", errors="replace").split("\n"):
        p = line.split("\t")
        if len(p) < 3 or p[0].startswith("00database"):
            continue
        head, tr, groups, base = article(raw[num(p[1]):num(p[1]) + num(p[2])].decode("utf-8", "replace"))
        key = head.lower().replace("’", "'").strip()
        if not re.fullmatch(r"[a-z][a-z' .-]*", key) or (not groups and not base):
            continue
        body = [f"{pos}:" + "|".join(g + "".join(f"~{en} = {ru}" for en, ru in ex[:2]) for g, ex in ss[:9]) for pos, ss in groups[:5]]
        body = [re.sub(r"[\t\n\r]", " ", b) for b in body]
        val = (tr, ([f"={base}"] if base and base != key else []) + body)
        if val[1] and (key not in seen or len(";;".join(seen[key][1])) < len(";;".join(val[1]))):
            seen[key] = val
    extra = Path(__file__).with_name("dict_extra.tsv")                         # служебные и современные слова, которых у Мюллера нет
    for line in extra.read_text(encoding="utf-8").split("\n") if extra.exists() else []:
        p = line.split("\t")
        if len(p) == 3 and not line.startswith("#"):
            for w in p[0].split(","):
                old = seen.get(w.strip(), ("", []))
                seen[w.strip()] = (p[1].strip(" -") or old[0], p[2].strip().split(";;"))
    return seen


TAGS = {"nn": "сущ.", "nr": "сущ.", "vb": "гл.", "hv": "гл.", "do": "гл.", "be": "гл.", "md": "гл.", "jj": "прил.", "rb": "нареч.", "rn": "нареч.", "rp": "нареч.",
        "ql": "нареч.", "wr": "нареч.", "in": "предл.", "to": "предл.", "cc": "союз", "cs": "союз", "uh": "межд.", "pp": "мест.", "pn": "мест.", "wp": "мест.",
        "dt": "мест.", "ap": "мест.", "ab": "мест.", "wd": "мест.", "cd": "числ.", "od": "числ."}


def pos_order(brown, dst, src):
    """Корпус Брауна (1,1 млн слов с пометами) → в каком порядке показывать части речи."""
    words = load(src)

    def base(w):
        art = words.get(w)
        if art and art[1][0].startswith("="):
            return art[1][0][1:]
        for tail, backs in (("ies", ["y"]), ("es", ["", "e"]), ("s", [""]), ("ied", ["y"]), ("ed", ["", "e"]), ("ing", ["", "e"])):
            if w.endswith(tail) and len(w) - len(tail) > 1:
                x = w[:-len(tail)]
                for c in [x + b for b in backs] + ([x[:-1]] if len(x) > 2 and x[-1] == x[-2] else []):
                    if c in words:
                        return c
        return w

    count = {}
    for f in Path(brown).glob("c[a-r][0-9][0-9]"):
        for tok in f.read_text(encoding="latin-1").split():
            w, _, tag = tok.rpartition("/")
            p = TAGS.get(tag[:2])
            if p and re.fullmatch(r"[a-z][a-z'-]*", w.lower()):
                for k in {w.lower(), base(w.lower())}:
                    count.setdefault(k, {}).setdefault(p, 0)
                    count[k][p] += 1
    rows = []
    for w, (_, body) in sorted(words.items()):
        have = [b.split(":")[0] for b in body if not b.startswith("=")]
        c = count.get(w, {})
        want = sorted(have, key=lambda p: -c.get(p, 0) if p else 0)
        if len(have) > 1 and want != have and c.get(want[0], 0) > 1 and c.get(want[0], 0) > c.get(have[0], 0) * 1.4:
            rows.append(f"{w}\t{' '.join(want)}")
    Path(dst).write_text("# Порядок частей речи по корпусу Брауна (F. Kučera, W. N. Francis, 1964/1979): считается командой из build_dict.py\n" + "\n".join(rows) + "\n", encoding="utf-8")
    print(f"порядок изменён у {len(rows)} слов")


def main(src, dst):
    seen = load(src)
    order = Path(__file__).with_name("pos_order.tsv")
    for line in order.read_text(encoding="utf-8").split("\n") if order.exists() else []:
        w, _, ps = line.partition("\t")
        if w in seen and ps:
            rank = {p: i for i, p in enumerate(ps.split())}
            tr, body = seen[w]
            seen[w] = (tr, sorted(body, key=lambda b: -1 if b.startswith("=") else rank.get(b.split(":")[0], 99)))
    items = sorted((k, tr, ";;".join(body)) for k, (tr, body) in seen.items())
    text = "\n".join("\t".join(x) for x in items) + "\n"
    Path(dst).parent.mkdir(parents=True, exist_ok=True)
    with open(dst, "wb") as f, gzip.GzipFile(filename="", mode="wb", compresslevel=9, fileobj=f, mtime=0) as z:
        z.write(text.encode("utf-8"))
    print(f"{len(items)} слов, {len(text) / 1e6:.1f} млн знаков, файл {Path(dst).stat().st_size / 1e6:.2f} МБ")


if __name__ == "__main__":
    if sys.argv[1] == "--pos-order":
        pos_order(*sys.argv[2:5])
    else:
        main(*sys.argv[1:3])

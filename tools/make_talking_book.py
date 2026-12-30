"""Книга со звуком: DOCX, EPUB или TXT на английском → EPUB, в котором каждая фраза озвучена нейросетевым голосом.

Такая книга открывается в EchoReader (и в других читалках с поддержкой EPUB Media Overlays): звук уже готов,
поэтому телефону не нужно ничего вычислять, а чтение продолжается с выключенным экраном.
Звук лежит одним файлом на всю книгу (длинные книги — частями по часу): на iPhone при погашенном экране
следующий файл сам не начинается (https://bugs.webkit.org/show_bug.cgi?id=261858).

    pip install kokoro-onnx soundfile lxml
    python tools/make_talking_book.py "книга.docx" --model ПАПКА --out ПАПКА [--voice af_heart] [--speed 0.82]

В ПАПКЕ с моделью нужны kokoro-v1.0.onnx и voices-v1.0.bin (Apache 2.0):
https://github.com/thewh1teagle/kokoro-onnx/releases. Для сжатия звука нужен ffmpeg.

Готовые фразы лежат в кэше (--cache), поэтому прерванную работу можно продолжить: запустите ту же команду ещё раз.
"""
import argparse
import hashlib
import html
import json
import re
import subprocess
import sys
import uuid
import zipfile
from pathlib import Path

from lxml import etree

SR = 24000
CSS = """body { line-height: 1.5; margin: 0 5%; }
h1 { font-size: 1.4em; margin: 1.5em 0 .6em; }
p { margin: 0 0 .7em; }
.ru { color: #6b6b6b; font-size: .9em; }
.pic { text-align: center; }
.-epub-media-overlay-active { background: #ffe9a8; color: #111; }
"""
CYR, LAT = re.compile(r"[А-Яа-яЁё]"), re.compile(r"[A-Za-z]")
PART = re.compile(r"^(?:part|chapters?|book|act|section)\s+(?:\d+(?:\s*[–-]\s*\d+)?|[ivxlc]+|one|two|three|four|five|six|seven|"
                  r"eight|nine|ten|eleven|twelve)\b", re.I)
SAY = "said|asked|answered|cried|thought|shouted|replied|called|told|repeated|whispered|added|laughed|continued|explained|began"
ABBR = {"mr", "mrs", "ms", "dr", "st", "jr", "sr", "prof", "mt", "vs", "gen", "capt", "col", "lt", "sgt", "rev"}


def russian(t):
    c, la = len(CYR.findall(t)), len(LAT.findall(t))
    return c > 0 and c >= la * 0.6


def latin_part(t):
    """«Part 1 · Часть 1» → «Part 1»."""
    if not CYR.search(t):
        return t.strip()
    keep = [x for x in re.split(r"\s+[·—–|]\s+|\s{3,}", t) if LAT.search(x) and not CYR.search(x)]
    return " ".join(keep).strip()


def sentences(text):
    out, start = [], 0
    for m in re.finditer(r"[.!?…]+[\"'”’»)\]]*(?=\s|$)", text):
        before = re.search(r"([A-Za-z.]+)$", text[start:m.start()])
        w = before.group(1) if before else ""
        rest = text[m.end():].lstrip()
        if m.group()[0] == "." and (w.lower() in ABBR or (re.fullmatch(r"[A-Z]", w) and w != "I")):
            continue
        if rest and (re.match(r"[a-zа-яё]|[—–-]\s*[a-zа-яё]", rest) or re.match(rf"[—–-]\s*(?:I|[A-Z][a-z]+)\s+(?:{SAY})\b", rest)):
            continue                                       # «Yes! — he said.», «Who is it? — I asked.» — одна фраза
        s = text[start:m.end()].strip()
        if s:
            out.append(s)
        start = m.end()
    tail = text[start:].strip()
    if tail:
        out.append(tail)
    merged = []
    for s in out:                                          # «1.», «—» и прочие обрывки — к соседу
        if merged and len(re.findall(r"[A-Za-z]", s)) < 2:
            merged[-1] += " " + s
        else:
            merged.append(s)
    return merged


# ---------------------------------------------------------------- разбор книг: [(вид, текст)], вид: h — заголовок, p — абзац
W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"


def read_docx(path):
    z = zipfile.ZipFile(path)
    doc = etree.fromstring(z.read("word/document.xml"))
    styles = etree.fromstring(z.read("word/styles.xml"))
    rels = {r.get("Id"): r.get("Target") for r in etree.fromstring(z.read("word/_rels/document.xml.rels"))}
    names, sizes = {}, {}
    for s in styles.iter(W + "style"):
        names[s.get(W + "styleId")] = (s.find(W + "name").get(W + "val") or "").lower()
        sz = s.find(W + "rPr/" + W + "sz")
        sizes[s.get(W + "styleId")] = int(sz.get(W + "val")) if sz is not None else None
    d = styles.find(f"{W}docDefaults//{W}sz")
    base = sizes.get("Normal") or sizes.get("a") or (int(d.get(W + "val")) if d is not None else 22)
    items, drop = [], ""
    for p in doc.iter(W + "p"):
        if any(a.tag == W + "tbl" for a in p.iterancestors()):
            continue                                       # словарики в таблицах читать вслух незачем
        raw = "".join(x.text or "" if x.tag == W + "t" else " " if x.tag in (W + "tab", W + "br") else "" for x in p.iter())
        t = re.sub(r"[ \t\u00a0]+", " ", raw).strip()
        for pic in p.iter("{http://schemas.openxmlformats.org/drawingml/2006/main}blip"):
            name = rels.get(pic.get("{http://schemas.openxmlformats.org/officeDocument/2006/relationships}embed"), "")
            box = next((a for a in pic.iterancestors() if etree.QName(a).localname in ("inline", "anchor")), None)
            ext = box.find("{*}extent") if box is not None else None
            share = min(100, max(34, round(int(ext.get("cx")) / 5943600 * 180))) if ext is not None else 60
            if f"word/{name}" in z.namelist():
                items.append(("img", f"word/{name}|{share}"))
        if not t:
            continue
        st = p.find(f"{W}pPr/{W}pStyle")
        st = st.get(W + "val") if st is not None else ""
        sz = next((int(r.get(W + "val")) for r in p.iter(W + "sz")), None) or sizes.get(st) or base
        frame = p.find(f"{W}pPr/{W}framePr")
        if len(t) == 1 and t.isalpha() and (frame is not None or sz >= base * 1.8):
            drop = t                                       # буквица
            continue
        if drop:
            t = drop + (" " if raw[:1].isspace() or (drop == "I" and not re.match(r"(?:t|n|f|s|ts|t's|nside|nstead)\b", t)) else "") + t
            drop = ""
        name = names.get(st, "")
        head = name.startswith("heading") or (sz >= base * 1.35 and len(t) < 90 and LAT.search(t) and not re.search(r"[.,;:]$", t))
        items.append(("h" if head else "p", re.sub(r"\s{2,}", "   ", raw).strip() if CYR.search(t) and not drop else t))
    cover = next((n for n in z.namelist() if re.match(r"word/media/image1\.(png|jpe?g)$", n)), None)
    return items, (z.read(cover), cover.rsplit(".", 1)[1]) if cover else None


def read_epub(path):
    from urllib.parse import unquote
    z = zipfile.ZipFile(path)
    opf = etree.fromstring(z.read("META-INF/container.xml")).find(".//{*}rootfile").get("full-path")
    pkg, base = etree.fromstring(z.read(opf)), opf.rpartition("/")[0]
    man = {i.get("id"): i.get("href") for i in pkg.iter("{*}item")}
    items = []
    for ref in pkg.iter("{*}itemref"):
        d = etree.fromstring(z.read((base + "/" if base else "") + unquote(man[ref.get("idref")])), etree.XMLParser(recover=True))
        for e in d.iter("{*}h1", "{*}h2", "{*}h3", "{*}p", "{*}li", "{*}blockquote"):
            t = " ".join("".join(e.itertext()).split())
            if t and not (e.tag.endswith("blockquote") and e.find("{*}p") is not None):
                items.append(("h" if re.search(r"h[1-3]$", e.tag) else "p", t))
    return items, None


def read_txt(path):
    raw = path.read_bytes()
    try:
        s = raw.decode("utf-8-sig")
    except UnicodeDecodeError:
        s = raw.decode("cp1251")
    return [("h" if PART.match(t) and len(t) < 80 else "p", " ".join(t.split())) for t in re.split(r"\n\s*\n", s) if t.strip()], None


def chapters(items):
    """Главы: заголовок с подписью «Part 1», русские подзаголовки — отдельно и без звука, оглавление выброшено."""
    heads = [t for k, t in items if k == "h" and not CYR.search(t)]
    first = next((i for i, (k, t) in enumerate(items) if k == "h" and t in heads and i + 1 < len(items)
                  and sum(t.lower() in x.lower() for _, x in items[:i]) >= 1), 0)
    first = next((j for j in range(max(0, first - 3), first) if PART.match(latin_part(items[j][1]) or "")), first)   # «Chapter one» над названием
    out, cur, label, pics = [], None, "", []
    for i, (k, t) in enumerate(items):
        if k == "img":
            if i >= first - 2 and t not in pics:
                pics.append(t)                             # рисунок стоит над названием главы или внутри неё
            continue
        if i < first or not (LAT.search(t) or CYR.search(t)):
            continue                                       # титул, оглавление и украшения
        en = latin_part(t)
        if k != "h" and en and PART.match(en) and len(en) < 60 and any(kk == "h" for kk, _ in items[i + 1:i + 5]):
            label = en
            continue
        if re.fullmatch(r"(words from the book|словарь|glossary)", en or t, re.I):
            break
        if k == "h" and not russian(t):
            title = f"{label.title() if label.isupper() else label}. {en}" if label else en
            cur = {"title": title, "body": [("img", x) for x in pics] + [("h", title)]}
            out.append(cur)
            label, pics = "", []
            continue
        if cur is None:
            cur = {"title": "", "body": []}
            out.append(cur)
        cur["body"] += [("img", x) for x in pics]
        pics = []
        cur["body"].append(("ru" if russian(t) else "p", t if russian(t) else en or t))
    return [c for c in out if any(k == "p" for k, _ in c["body"])]


# ---------------------------------------------------------------- звук
class Voice:
    def __init__(self, model, cache, threads):
        import onnxruntime as ort
        from kokoro_onnx import Kokoro
        so = ort.SessionOptions()
        so.intra_op_num_threads = threads
        self.k = Kokoro.from_session(ort.InferenceSession(str(model / "kokoro-v1.0.onnx"), so, providers=["CPUExecutionProvider"]),
                                     str(model / "voices-v1.0.bin"))
        self.cache = cache
        cache.mkdir(parents=True, exist_ok=True)

    def say(self, text, voice, speed):
        import numpy as np
        import soundfile as sf
        t = re.sub(r"\s*[—–]\s*", ", ", text).replace("·", " ").strip(" ,")
        t = re.sub(r"([.!?…])\s*,", r"\1", t)
        if t.isupper() and len(t) > 8:
            t = t.capitalize()                             # ОБЪЯВЛЕНИЕ БОЛЬШИМИ БУКВАМИ голос иначе читает по буквам
        f = self.cache / (hashlib.sha1(f"{voice}|{speed}|{t}".encode()).hexdigest()[:20] + ".flac")
        if f.is_file():
            return sf.read(f, dtype="float32")[0]
        a, _ = self.k.create(t if re.search(r"[.!?…][\"'”’]*$", t) else t + ".", voice=voice, speed=speed,
                             lang="en-gb" if voice[0] == "b" else "en-us")
        ix = np.where(np.abs(a) > 0.01)[0]
        a = a[max(0, ix[0] - int(.04 * SR)):min(len(a), ix[-1] + int(.12 * SR))] if len(ix) else a
        sf.write(f, a, SR, subtype="PCM_16")
        return a.astype("float32")


def clock(sec):
    return f"{int(sec // 3600)}:{int(sec % 3600 // 60):02d}:{sec % 60:06.3f}"


def build(path, a):
    kind = path.suffix.lower()
    items, cover = {".docx": read_docx, ".epub": read_epub}.get(kind, read_txt)(path)
    chs = chapters(items)
    title = a.title or re.sub(r"[_]+", " ", path.stem)
    if a.dry:
        for c in chs:
            print("==", c["title"], sum(k == "p" for k, _ in c["body"]))
            for k, t in c["body"][:4]:
                print("   ", k, sentences(t) if k != "ru" else t)
        return
    import numpy as np
    import soundfile as sf
    v = Voice(Path(a.model), Path(a.cache or Path(a.out) / "cache"), a.threads)
    voices = json.loads(a.voices) if a.voices else {}
    tmp = Path(a.out) / f"tmp-{hashlib.sha1(title.encode()).hexdigest()[:8]}"
    tmp.mkdir(parents=True, exist_ok=True)
    pages, total, n, images = [], 0.0, 0, {}
    parts, wavs, offset = [], [], 0.0

    def close_part():
        """Накопленные главы → один файл звука."""
        nonlocal wavs, offset
        f = tmp / f"sound{len(parts) + 1}.m4a"
        sf.write(tmp / "part.wav", np.concatenate(wavs), SR)
        subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", str(tmp / "part.wav"), "-af", "loudnorm=I=-18:TP=-1.5:LRA=11",
                        "-ar", str(SR), "-ac", "1", "-c:a", "aac", "-b:a", "56k", "-movflags", "+faststart", str(f)], check=True)
        (tmp / "part.wav").unlink()
        parts.append(f)
        wavs, offset = [], 0.0

    for ci, c in enumerate(chs, 1):
        voice = next((x for key, x in voices.items() if key.lower() in " ".join(t for k, t in c["body"][:5] if k != "img").lower()), a.voice)
        wav, marks, body, pos = [np.zeros(int(.3 * SR), "float32")], [], [], .3
        for k, t in c["body"]:
            if k == "ru":
                body.append(f'<p class="ru" lang="ru">{html.escape(t)}</p>')
                continue
            if k == "img":
                name, _, share = t.partition("|")
                images.setdefault(name, f"img/{len(images) + 1:02d}.{name.rsplit('.', 1)[1].lower()}")
                body.append(f'<p class="pic"><img src="{images[name]}" alt="" style="width:{share}%"/></p>')
                continue
            spans = []
            for s in ([t] if k == "h" else sentences(t)):
                n += 1
                snd = v.say(s, voice, a.speed)
                marks.append((f"s{n}", pos, pos + len(snd) / SR))
                pause = np.zeros(int((.9 if k == "h" else .32) * SR), "float32")
                wav += [snd, pause]
                pos += (len(snd) + len(pause)) / SR
                spans.append(f'<span id="s{n}">{html.escape(s)}</span>')
            extra = np.zeros(int(.3 * SR), "float32")
            wav.append(extra)
            pos += len(extra) / SR
            body.append(f"<h1>{spans[0]}</h1>" if k == "h" else f'<p>{" ".join(spans)}</p>')
        wav.append(np.zeros(int(1.2 * SR), "float32"))     # перед новой главой — пауза
        chapter = np.concatenate(wav)
        if wavs and offset + len(chapter) / SR > a.part * 60:
            close_part()
        pages.append((c["title"] or title, body, [(s, b + offset, e + offset) for s, b, e in marks], len(chapter) / SR, len(parts) + 1))
        wavs.append(chapter)
        offset += len(chapter) / SR
        total += len(chapter) / SR
        print(f"{title}: глава {ci} из {len(chs)}, {pos / 60:.1f} мин, голос {voice}", flush=True)
    close_part()
    out = Path(a.out) / f"{re.sub(r'[^0-9A-Za-zА-Яа-яЁё ._-]+', '', title)}.epub"
    uid = str(uuid.uuid5(uuid.NAMESPACE_URL, "echoreader:" + title))
    man, spine, meta, toc = [], [], [f'<meta property="media:duration">{clock(total)}</meta>'], []
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("mimetype", "application/epub+zip", zipfile.ZIP_STORED)
        z.writestr("META-INF/container.xml", '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">'
                   '<rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>')
        if cover:
            ext = "jpg" if cover[1].startswith("jp") else cover[1]
            z.writestr(f"OEBPS/cover.{ext}", cover[0], zipfile.ZIP_STORED)
            man.append(f'<item id="cover" href="cover.{ext}" media-type="image/{"jpeg" if ext == "jpg" else ext}" properties="cover-image"/>')
        for i, (name, href) in enumerate(images.items(), 1):
            z.writestr(f"OEBPS/{href}", zipfile.ZipFile(path).read(name), zipfile.ZIP_STORED)
            man.append(f'<item id="i{i}" href="{href}" media-type="image/{"jpeg" if href.endswith(("jpg", "jpeg")) else href.rsplit(".", 1)[1]}"/>')
        z.writestr("OEBPS/style.css", CSS)                 # подсветка звучащей фразы в других читалках
        man.append('<item id="css" href="style.css" media-type="text/css"/>')
        for i, f in enumerate(parts, 1):
            z.write(f, f"OEBPS/{f.name}", zipfile.ZIP_STORED)
            man.append(f'<item id="sound{i}" href="{f.name}" media-type="audio/mp4"/>')
        for i, (t, body, marks, dur, part) in enumerate(pages, 1):
            c = f"ch{i:02d}"
            z.writestr(f"OEBPS/{c}.xhtml", '<?xml version="1.0" encoding="utf-8"?><!DOCTYPE html><html xmlns="http://www.w3.org/1999/xhtml" lang="en" xml:lang="en">'
                       f'<head><title>{html.escape(t)}</title><link rel="stylesheet" type="text/css" href="style.css"/></head><body>{"".join(body)}</body></html>')
            z.writestr(f"OEBPS/{c}.smil", '<?xml version="1.0" encoding="utf-8"?><smil xmlns="http://www.w3.org/ns/SMIL" version="3.0"><body>' + "".join(
                f'<par><text src="{c}.xhtml#{s}"/><audio src="sound{part}.m4a" clipBegin="{clock(b)}" clipEnd="{clock(e)}"/></par>' for s, b, e in marks) + "</body></smil>")
            man += [f'<item id="{c}" href="{c}.xhtml" media-type="application/xhtml+xml" media-overlay="{c}s"/>',
                    f'<item id="{c}s" href="{c}.smil" media-type="application/smil+xml"/>']
            meta.append(f'<meta property="media:duration" refines="#{c}s">{clock(dur)}</meta>')
            spine.append(f'<itemref idref="{c}"/>')
            toc.append(f'<li><a href="{c}.xhtml">{html.escape(t)}</a></li>')
        z.writestr("OEBPS/nav.xhtml", '<?xml version="1.0" encoding="utf-8"?><!DOCTYPE html><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops">'
                   f'<head><title>Contents</title></head><body><nav epub:type="toc"><h1>Contents</h1><ol>{"".join(toc)}</ol></nav></body></html>')
        man.append('<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>')
        z.writestr("OEBPS/content.opf", '<?xml version="1.0" encoding="utf-8"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id" xml:lang="en">'
                   f'<metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">urn:uuid:{uid}</dc:identifier><dc:title>{html.escape(title)}</dc:title>'
                   f'<dc:creator>{html.escape(a.author)}</dc:creator><dc:language>en</dc:language><meta property="dcterms:modified">2026-12-30T00:00:00Z</meta>'
                   f'<meta property="media:narrator">Kokoro ({html.escape(a.voice)}), синтезированный голос</meta>'
                   f'<meta property="media:active-class">-epub-media-overlay-active</meta>{"".join(meta)}</metadata>'
                   f'<manifest>{"".join(man)}</manifest><spine>{"".join(spine)}</spine></package>')
    print(f"Готово: {out} — {total / 60:.0f} мин, {out.stat().st_size / 1e6:.1f} МБ", flush=True)


def main():
    p = argparse.ArgumentParser(description="Книга со звуком для EchoReader")
    p.add_argument("book")
    p.add_argument("--model", default=".")
    p.add_argument("--out", default="talking-books")
    p.add_argument("--cache", default="")
    p.add_argument("--voice", default="af_heart")
    p.add_argument("--voices", default="", help='голос по главам: {"Mina": "af_heart"} — слово из начала главы → голос')
    p.add_argument("--speed", type=float, default=0.82)
    p.add_argument("--title", default="")
    p.add_argument("--author", default="Graded reader")
    p.add_argument("--threads", type=int, default=2)
    p.add_argument("--part", type=float, default=60, help="сколько минут звука держать в одном файле")
    p.add_argument("--dry", action="store_true", help="только показать, как книга разделилась на главы и фразы")
    a = p.parse_args()
    Path(a.out).mkdir(parents=True, exist_ok=True)
    build(Path(a.book), a)


if __name__ == "__main__":
    sys.exit(main())

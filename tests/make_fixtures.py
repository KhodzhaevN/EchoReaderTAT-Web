"""Маленькие книги для проверок: Word с оглавлением, рисунком и русскими подзаголовками, EPUB со звуком (Media Overlays).

    python tests/make_fixtures.py        # нужны python-docx, Pillow и ffmpeg; готовые файлы лежат в tests/fixtures
"""
import io
import subprocess
import zipfile
from pathlib import Path

FIX = Path(__file__).parent / "fixtures"
CHAPTERS = [
    ("The Letter", "Письмо", ["A letter arrived on Monday morning.", "Tom gave up his job and left the city.", "He looked after his old dog."]),
    ("The Island", "Остров", ["The boat was small, but the sea was calm.", "Nobody lived on the island.", "Tom smiled and lit a fire."]),
]


def docx():
    import docx
    from docx.shared import Inches
    from PIL import Image, ImageDraw
    pic = Image.new("RGB", (240, 180), "#bcd7ee")
    draw = ImageDraw.Draw(pic)
    draw.rectangle((0, 120, 240, 180), fill="#2f6fb4")
    draw.polygon([(60, 118), (180, 118), (150, 146), (90, 146)], fill="#7a4a21")
    draw.polygon([(120, 30), (120, 112), (170, 112)], fill="#ffffff")
    png = io.BytesIO()
    pic.save(png, "PNG")
    d = docx.Document()
    d.core_properties.title = "Tom and the Island"
    d.add_heading("TOM AND THE ISLAND", 0)
    d.add_paragraph("Содержание")
    for name, _, _ in CHAPTERS:
        d.add_paragraph(name)
    for i, (name, ru, text) in enumerate(CHAPTERS, 1):
        d.add_paragraph(f"Chapter {i} · Глава {i}")
        if i == 2:
            d.add_picture(png, width=Inches(1.3))
        d.add_heading(name, 1)
        d.add_paragraph(ru)
        d.add_paragraph(" ".join(text))
    d.save(FIX / "mini.docx")


def talking():
    """Вместо голоса — тон: каждая фраза звучит 0,6 с, между фразами 0,2 с. Две главы лежат в одном файле звука, третья — в своём: бывает и так, и так."""
    z = zipfile.ZipFile(FIX / "talking.epub", "w", zipfile.ZIP_DEFLATED)
    z.writestr("mimetype", "application/epub+zip", zipfile.ZIP_STORED)
    z.writestr("META-INF/container.xml", '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>')
    items, spine, nav, times, files = [], [], [], [], {"one": 0, "two": 0}
    for n, (name, ru, text) in enumerate([*CHAPTERS, ("The Fire", "Огонь", ["The fire was small and warm.", "The dog slept near it.", "It was a good evening."])], 1):
        sound = "one" if n < 3 else "two"
        at = files[sound]
        phrases = [name] + text
        body = f'<h1 id="s0">{name}</h1><p>{ru}</p><p>' + " ".join(f'<span id="s{i}">{t}</span>' for i, t in enumerate(text, 1)) + "</p>"
        z.writestr(f"OEBPS/c{n}.xhtml", f'<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>{name}</title></head><body>{body}</body></html>')
        pars = "".join(f'<par><text src="c{n}.xhtml#s{i}"/><audio src="{sound}.mp3" clipBegin="{at + i * 0.8:.3f}s" clipEnd="{at + i * 0.8 + 0.6:.3f}s"/></par>' for i in range(len(phrases)))
        z.writestr(f"OEBPS/c{n}.smil", f'<smil xmlns="http://www.w3.org/ns/SMIL" version="3.0"><body>{pars}</body></smil>')
        files[sound] = at + len(phrases) * 0.8
        times.append(f'<meta property="media:duration" refines="#m{n}">{len(phrases) * 0.8:.1f}s</meta>')
        items.append(f'<item id="c{n}" href="c{n}.xhtml" media-type="application/xhtml+xml" media-overlay="m{n}"/><item id="m{n}" href="c{n}.smil" media-type="application/smil+xml"/>')
        spine.append(f'<itemref idref="c{n}"/>')
        nav.append(f'<li><a href="c{n}.xhtml">{n}. {name}</a></li>')
    for i, (name, length) in enumerate(files.items(), 1):
        mp3 = FIX / f"{name}.mp3"
        subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-f", "lavfi", "-i", f"sine=frequency={300 + i * 100}:duration={length:.1f}", "-ac", "1", "-ar", "24000", "-b:a", "32k", str(mp3)], check=True)
        z.write(mp3, f"OEBPS/{name}.mp3")
        mp3.unlink()
        items.append(f'<item id="{name}" href="{name}.mp3" media-type="audio/mpeg"/>')
    z.writestr("OEBPS/nav.xhtml", f'<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>Contents</title></head><body><nav epub:type="toc"><ol>{"".join(nav)}</ol></nav></body></html>')
    z.writestr("OEBPS/book.opf", f'<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">talking-fixture</dc:identifier><dc:title>Tom Aloud</dc:title><dc:creator>EchoReader tests</dc:creator><dc:language>en</dc:language><meta property="dcterms:modified">2026-12-30T00:00:00Z</meta><meta property="media:duration">{sum(files.values()):.1f}s</meta>{"".join(times)}</metadata><manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>{"".join(items)}</manifest><spine>{"".join(spine)}</spine></package>')
    z.close()


if __name__ == "__main__":
    docx()
    talking()
    print(*(f"{p.name}: {p.stat().st_size} байт" for p in sorted(FIX.iterdir())), sep="\n")

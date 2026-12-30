"""Переводчик без интернета для сайта: модель Firefox Translations «английский → русский» и движок Bergamot (обе — MPL-2.0).

    python tools/build_translator.py [папка сайта]        # по умолчанию — корень проекта

Файлы берутся из npm с точными версиями и сверяются по SHA-256 с теми, что раздаёт сама Mozilla.
Результат: models/enru/{model.bin,vocab.spm}.gz и vendor/bergamot/. Сокращённый словарь модели (lex) не берём: см. js/mt-worker.js. В репозитории их нет — собирает GitHub Actions.
"""
import gzip
import hashlib
import io
import json
import re
import sys
import tarfile
import urllib.request
from pathlib import Path

REGISTRY = "https://registry.npmjs.org"
MODEL = ("@langle/mt-en-ru", "2026.1125.0")
ENGINE = ("@browsermt/bergamot-translator", "0.4.9")
SHA = {
    "model.bin": "184cb5cda528eeefc0f75f5d0035d787b71d74af135e3c5608d01ae02ecfb920",
    "vocab.spm": "56ee63e14e8cb926c394242adc3ed7cc602644c3d33058cff2ce2959d52a6258",
}


def package(name, version):
    meta = json.load(urllib.request.urlopen(f"{REGISTRY}/{name}/{version}", timeout=60))
    raw = urllib.request.urlopen(meta["dist"]["tarball"], timeout=600).read()
    want = meta["dist"].get("shasum")
    if want and hashlib.sha1(raw).hexdigest() != want:
        raise SystemExit(f"{name}: архив скачался с ошибкой")
    tar = tarfile.open(fileobj=io.BytesIO(raw), mode="r:gz")
    return {m.name: tar.extractfile(m).read() for m in tar.getmembers() if m.isfile()}


def main(site):
    site = Path(site)
    files = package(*MODEL)
    found = {hashlib.sha256(d).hexdigest(): d for d in files.values()}
    parts = {}                                                  # большая модель лежит в пакете частями: склеиваем по порядку имён
    for name in sorted(files):
        parts.setdefault(re.sub(r"[.-]?(?:part)?[.-]?\d+$|(?<=part)[a-z]+$", "", name), []).append(files[name])
    for chunks in parts.values():
        if len(chunks) > 1:
            data = b"".join(chunks)
            found[hashlib.sha256(data).hexdigest()] = data
    out = site / "models" / "enru"
    out.mkdir(parents=True, exist_ok=True)
    for name, sha in SHA.items():
        if sha not in found:
            raise SystemExit(f"{name}: контрольная сумма не совпала с Mozilla (в пакете: {sorted(files)})")
        to = out / f"{name}.gz"
        to.write_bytes(gzip.compress(found[sha], 9, mtime=0))
        print(f"{name}: {len(found[sha]) / 1e6:.1f} МБ → {to.stat().st_size / 1e6:.1f} МБ")
    engine = package(*ENGINE)
    to = site / "vendor" / "bergamot"
    to.mkdir(parents=True, exist_ok=True)
    for name in ("bergamot-translator-worker.js", "bergamot-translator-worker.wasm"):
        (to / name).write_bytes(next(d for n, d in engine.items() if n.endswith("/" + name)))
    print("движок:", ", ".join(p.name for p in sorted(to.iterdir())))


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else Path(__file__).resolve().parents[1])

"""Готовит голос Supertonic 3 для iPhone: облегчённую модель (fp16) с весами в отдельных файлах.

Зачем: если веса лежат внутри .onnx, onnxruntime-web копирует модель в свою память (WebAssembly),
и та разрастается до ~275 МБ и уже не уменьшается — Safari на iPhone закрывает страницу.
С весами в отдельном файле (.onnx_data) движок отдаёт их прямо видеокарте: его память ~16 МБ.

Запуск (в GitHub Actions при публикации сайта):  python tools/build_models.py _site/models/supertonic3-fp16
"""
import json
import os
import sys
import urllib.request

import onnx

FP16 = "https://huggingface.co/Kyumdroid/supertonic-3-quant/resolve/main/fp16/onnx"
ORIG = "https://huggingface.co/supertone-oss-archive/supertonic-3/resolve/aafc6e32416a594460b32413efc49d7fe4ce6d46"
PARTS = ["duration_predictor", "text_encoder", "vector_estimator", "vocoder"]
VOICES = [f"{g}{i}" for g in "MF" for i in range(1, 6)]


def download(url: str, path: str) -> None:
    if os.path.exists(path) and os.path.getsize(path) > 0:
        return
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = path + ".part"
    with urllib.request.urlopen(url, timeout=120) as r, open(tmp, "wb") as f:
        while chunk := r.read(1 << 20):
            f.write(chunk)
    os.replace(tmp, path)


def split_weights(src: str, out_dir: str, name: str) -> tuple[int, int]:
    """Модель → граф {name}.onnx + веса {name}.onnx_data. Возвращает размеры (граф, веса)."""
    model = onnx.load(src)
    weights_before = {t.name: len(t.raw_data) or t.ByteSize() for t in model.graph.initializer}
    graph_path = os.path.join(out_dir, f"{name}.onnx")
    data_name = f"{name}.onnx_data"
    data_path = os.path.join(out_dir, data_name)
    if os.path.exists(data_path):
        os.remove(data_path)
    onnx.save_model(model, graph_path, save_as_external_data=True, all_tensors_to_one_file=True,
                    location=data_name, size_threshold=1024, convert_attribute=False)
    # Строгий onnx.checker здесь не годится: в исходной fp16-модели узлы идут не в топологическом порядке
    # (onnxruntime это допускает). Проверяем главное: граф читается и все веса на месте.
    back = onnx.load(graph_path)
    weights_after = {t.name for t in back.graph.initializer}
    missing = set(weights_before) - weights_after
    if missing or len(back.graph.node) != len(model.graph.node):
        raise RuntimeError(f"{name}: после разделения потерялись веса или узлы: {sorted(missing)[:5]}")
    return os.path.getsize(graph_path), os.path.getsize(data_path)


def build(out_dir: str, src_fp16: str = FP16, src_orig: str = ORIG, cache_dir: str = ".model-cache") -> dict:
    os.makedirs(out_dir, exist_ok=True)
    report = {}
    for name in PARTS:
        raw = os.path.join(cache_dir, "fp16", f"{name}.onnx")
        download(f"{src_fp16}/{name}.onnx", raw)
        report[name] = split_weights(raw, out_dir, name)
        print(f"{name}: граф {report[name][0] / 1e6:.1f} МБ, веса {report[name][1] / 1e6:.1f} МБ")
    for name in ["tts.json", "unicode_indexer.json"]:
        download(f"{src_fp16}/{name}", os.path.join(out_dir, name))
    for v in VOICES:
        download(f"{src_orig}/voice_styles/{v}.json", os.path.join(out_dir, "voice_styles", f"{v}.json"))
    with open(os.path.join(out_dir, "manifest.json"), "w", encoding="utf-8") as f:
        json.dump({"model": "supertonic-3 fp16 (Kyumdroid/supertonic-3-quant), external data", "parts": report,
                   "license": "OpenRAIL-M (Supertone Inc.)"}, f, ensure_ascii=False, indent=1)
    return report


if __name__ == "__main__":
    build(sys.argv[1] if len(sys.argv) > 1 else "_site/models/supertonic3-fp16")

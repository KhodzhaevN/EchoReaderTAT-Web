// Переводчик Firefox (Bergamot, MPL-2.0) в отдельном потоке: английский → русский без интернета.
// Файлы модели приложение заранее кладёт в кэш (js/mt.js); здесь они распаковываются и переводят фразы.
'use strict';
var Module = {};                                   // имя обязательно: его ждёт движок
const GEMM = {
  int8_prepare_a: 'int8PrepareAFallback', int8_prepare_b: 'int8PrepareBFallback',
  int8_prepare_b_from_transposed: 'int8PrepareBFromTransposedFallback',
  int8_prepare_b_from_quantized_transposed: 'int8PrepareBFromQuantizedTransposedFallback',
  int8_prepare_bias: 'int8PrepareBiasFallback', int8_multiply_and_add_bias: 'int8MultiplyAndAddBiasFallback',
  int8_select_columns_of_b: 'int8SelectColumnsOfBFallback',
};
const CONFIG = ['beam-size: 1', 'normalize: 1.0', 'word-penalty: 0', 'cpu-threads: 0', 'gemm-precision: int8shiftAlphaAll', 'skip-cost: true',
  'alignment: soft', 'quiet: true', 'quiet-translation: true', 'max-length-break: 128', 'mini-batch-words: 256', 'workspace: 64', 'max-length-factor: 2.0', ''].join('\n');
let service = null, model = null;

async function bytes(cacheName, url) {
  const cache = await caches.open(cacheName);
  const res = (await cache.match(url)) || (await fetch(url));
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const raw = new Uint8Array(await res.arrayBuffer());
  if (raw[0] !== 0x1f || raw[1] !== 0x8b) return raw.buffer;
  return new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}

async function load({ cache, files }) {
  const wasm = await bytes(cache, files.wasm);
  await new Promise((resolve, reject) => {
    Object.assign(Module, {
      instantiateWasm: (info, accept) => {
        const gemm = Object.fromEntries(Object.entries(GEMM).map(([k, f]) => [k, (...a) => Module.asm[f](...a)]));
        WebAssembly.instantiate(wasm, { ...info, wasm_gemm: gemm }).then(({ instance }) => accept(instance)).catch(reject);
        return {};
      },
      onRuntimeInitialized: resolve,
    });
    self.importScripts(files.glue);
  });
  const put = async (url, align) => {
    const b = new Int8Array(await bytes(cache, url));
    const m = new Module.AlignedMemory(b.byteLength, align);
    m.getByteArrayView().set(b);
    return m;
  };
  const weights = await put(files.model, 256);
  // К модели прилагается сокращённый словарь: для ускорения переводчик выбирает слова только из него. Он рассчитан на целую страницу,
  // а на одиночных фразах нужного слова там часто нет («почтальон» → «почтому-меновал»). Без него раза в полтора медленнее, зато без выдуманных слов.
  const shortlist = new Module.AlignedMemory(0, 64);
  const vocabs = new Module.AlignedMemoryList();
  vocabs.push_back(await put(files.vocab, 64));
  model = new Module.TranslationModel(CONFIG, weights, shortlist, vocabs, null);
  service = new Module.BlockingService({ cacheSize: 0 });
}

function translate({ texts, html }) {
  const input = new Module.VectorString(), options = new Module.VectorResponseOptions();
  for (const t of texts) { input.push_back(t); options.push_back({ alignment: false, html: !!html, qualityScores: false }); }
  const r = service.translate(model, input, options);
  const out = [];
  for (let i = 0; i < r.size(); i++) out.push(r.get(i).getTranslatedText());
  input.delete(); options.delete(); r.delete();
  return out;
}

self.onmessage = async ({ data: { id, cmd, args } }) => {
  try { self.postMessage({ id, result: cmd === 'load' ? await load(args) : translate(args) }); }
  catch (e) { self.postMessage({ id, error: String(e?.message || e) }); }
};

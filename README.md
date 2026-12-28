<a href="https://khodzhaevn.github.io/EchoReaderTAT-Web/"><img src="docs/img/banner.png" width="100%" alt="EchoReader — английские книги вслух на iPhone, с переводом каждого слова"></a>

<div align="center">

[![Открыть EchoReader](https://img.shields.io/badge/Открыть_EchoReader-2F6FB5?style=for-the-badge&logo=safari&logoColor=white)](https://khodzhaevn.github.io/EchoReaderTAT-Web/)

[![Публикация](https://github.com/KhodzhaevN/EchoReaderTAT-Web/actions/workflows/pages.yml/badge.svg)](https://github.com/KhodzhaevN/EchoReaderTAT-Web/actions/workflows/pages.yml)
![PWA](https://img.shields.io/badge/PWA-без_App_Store-1D2530?style=flat-square&logo=pwa&logoColor=white)
![Без регистрации](https://img.shields.io/badge/регистрация-не_нужна-1D2530?style=flat-square)
[![MIT](https://img.shields.io/badge/лицензия-MIT-1D2530?style=flat-square)](LICENSE)

**[Как начать](#как-начать)** · **[Возможности](#возможности)** · **[Разбор падения на iPhone](#кейс-белый-экран-на-iphone)** · **[Как устроено](#как-устроено)**

</div>

Откройте свою книгу, нажмите «играть» и слушайте. Нажмите на любое слово — появится перевод. Книги и словарь хранятся только на вашем телефоне.

<table>
<tr>
<td width="33%"><img src="docs/img/read-dark.png" alt="Читалка: звучащая фраза подсвечена, внизу её перевод"></td>
<td width="33%"><img src="docs/img/word-dark.png" alt="Карточка слова storm: перевод, транскрипция, определение, фраза из книги"></td>
<td width="33%"><img src="docs/img/read-light.png" alt="Светлая тема"></td>
</tr>
<tr>
<td align="center"><b>Слушайте</b><br><sub>фраза подсвечена, перевод внизу</sub></td>
<td align="center"><b>Переводите</b><br><sub>слово и вся фраза — одним нажатием</sub></td>
<td align="center"><b>Читайте как удобно</b><br><sub>тёмная, сепия и светлая темы</sub></td>
</tr>
</table>

## Как начать

1. Откройте на iPhone в Safari **[khodzhaevn.github.io/EchoReaderTAT-Web](https://khodzhaevn.github.io/EchoReaderTAT-Web/)**.
2. Нажмите «Поделиться» → **«На экран „Домой“»** → «Добавить».
3. Запустите EchoReader с домашнего экрана и добавьте книгу. Или начните с примера рассказа.

## Возможности

| | |
|:--|:--|
| 📚 **Книги** | EPUB, FB2 (и `.fb2.zip`), TXT, PDF — из «Файлов», iCloud Drive или загрузок |
| 🔊 **Чтение вслух** | по предложениям, с подсветкой; вперёд и назад на фразу, повтор, скорость 0,7–1,5× |
| 🗣️ **Голоса** | встроенные голоса iPhone или нейросетевой **Supertonic 3** прямо в браузере |
| 👆 **Перевод** | варианты по частям речи, транскрипция, определение на английском, пример |
| 🎯 **Тренировка** | перевод фразы размыт, пока вы его не коснётесь |
| ⭐ **Словарь** | слово сохраняется вместе с предложением из книги; поиск, озвучка, экспорт TSV для Anki |
| ✈️ **Офлайн** | читалка и голос работают без сети, переведённое раньше открывается из кэша |

<details>
<summary><b>Что важно знать об iPhone</b></summary>
<br>

- **Экран должен быть включён.** iOS останавливает звук веб-приложения, когда телефон блокируется. Поэтому во время чтения EchoReader не даёт экрану погаснуть, а после возврата продолжает с той же фразы.
- **Для нового перевода нужен интернет:** Google Translate, запасной — MyMemory, определения — dictionaryapi.dev.
- **Supertonic** скачивается один раз (~190 МБ) и готовит фразу за 2–5 секунд. После каждого запуска модель загружается из памяти телефона 10–20 секунд.
- **Голоса получше** («Улучшенный», Siri) скачиваются в Настройках iOS → Универсальный доступ → Устное содержимое → Голоса.

</details>

## Кейс: белый экран на iPhone

Нейросетевой голос ронял страницу через несколько фраз, а посмотреть журнал Safari без Mac нельзя. Поэтому журнал и тесты встроены в само приложение.
Пять гипотез про нехватку памяти падение не убрали. Причину нашёл тест, в котором менялось **одно условие**:

| Где считается голос | Звук | Результат |
|:--|:--|:--|
| видеокарта (WebGPU) | выключен | ✅ 10 фраз из 10 |
| видеокарта (WebGPU) | включён | ❌ падение на 1–4-й фразе |
| процессор (WebAssembly) | включён | ✅ 8 фраз из 8 |

Виновата связка «WebGPU + воспроизведение звука» в Safari, поэтому на iPhone голос считается на процессоре.
**[Читать разбор целиком →](docs/case-iphone-crash.md)**

## Как устроено

Статический сайт без сервера и без сборки: HTML, CSS и ES-модули.

```mermaid
flowchart LR
    F[Файл книги] --> P[parsers.js<br>абзацы]
    P --> T[text.js<br>предложения]
    T --> V{tts.js}
    V --> I[Голоса iPhone]
    V --> S[Supertonic<br>onnxruntime-web]
    T -->|нажатие| R[translate.js]
    R --> D[(IndexedDB<br>книги · словарь · кэш)]
    SW[sw.js<br>Service Worker] -.->|офлайн| V
```

| Файл | За что отвечает |
|:--|:--|
| `js/app.js` | экраны: библиотека, читалка, карточка слова, словарь, настройки |
| `js/parsers.js` | EPUB, FB2, TXT и PDF → абзацы |
| `js/text.js` | деление на предложения с учётом `Mr.`, `e.g.` и инициалов |
| `js/tts.js` | голоса iPhone и Supertonic |
| `js/translate.js` | перевод с кэшем и запасным сервисом |
| `sw.js` | офлайн-режим и заголовки COOP/COEP для многопоточности на компьютере |
| `tools/build_models.py` | подготовка модели к публикации |

Каждый `push` в `main` запускает сквозной тест в Chrome с экраном iPhone, собирает модель и публикует сайт на GitHub Pages.

<details>
<summary><b>Запустить у себя</b></summary>

```bash
npm pack onnxruntime-web@1.31.1 && tar xzf onnxruntime-web-1.31.1.tgz && mkdir -p vendor/ort \
  && cp package/dist/ort.webgpu.min.mjs package/dist/ort-wasm-simd-threaded.asyncify.* vendor/ort/   # движок для Supertonic
python -m http.server 8000          # открыть http://localhost:8000

pip install playwright && python -m playwright install chromium
python tests/e2e.py                 # сквозной тест
```

</details>

## Другие версии и проекты

- **[EchoReaderTAT](https://github.com/KhodzhaevN/EchoReaderTAT)** — версия для Android с чтением по ролям
- **[EchoReaderTAT для iPhone](https://github.com/KhodzhaevN/EchoReaderTAT-iOS)** — родное приложение на Swift
- **[ContexTAT](https://github.com/KhodzhaevN/ContexTAT)** — перевод слов с экрана в играх и программах для Windows

Словарь переносится между ними таблицей TSV.

## Лицензия

[MIT](LICENSE). Код загрузки Supertonic и JSZip — MIT, pdf.js — Apache-2.0, веса модели Supertonic — OpenRAIL-M.

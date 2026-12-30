<a href="https://khodzhaevn.github.io/EchoReaderTAT-Web/"><img src="docs/img/banner.png" width="100%" alt="EchoReader — английские книги вслух на iPhone, с переводом каждого слова"></a>

<div align="center">

[![Открыть EchoReader](https://img.shields.io/badge/Открыть_EchoReader-2F6FB5?style=for-the-badge&logo=safari&logoColor=white)](https://khodzhaevn.github.io/EchoReaderTAT-Web/)

[![Публикация](https://github.com/KhodzhaevN/EchoReaderTAT-Web/actions/workflows/pages.yml/badge.svg)](https://github.com/KhodzhaevN/EchoReaderTAT-Web/actions/workflows/pages.yml)
![PWA](https://img.shields.io/badge/PWA-без_App_Store-1D2530?style=flat-square&logo=pwa&logoColor=white)
![Без интернета](https://img.shields.io/badge/интернет-не_обязателен-1D2530?style=flat-square)
[![MIT](https://img.shields.io/badge/лицензия-MIT-1D2530?style=flat-square)](LICENSE)

**[Как начать](#как-начать)** · **[Возможности](#возможности)** · **[Документы аналитика](#документы-аналитика)** · **[Как устроено](#как-устроено)**

</div>

Читалка для тех, кто учит английский по книгам. Слушайте книгу, нажимайте на незнакомые слова, повторяйте их потом. Перевод работает и без интернета, книги и слова остаются на телефоне.

<table>
<tr>
<td width="33%"><img src="docs/img/read-dark.png" alt="Читалка: звучащая фраза подсвечена, внизу её перевод"></td>
<td width="33%"><img src="docs/img/word-dark.png" alt="Карточка: фразовый глагол, его значение в этой фразе, перевод предложения"></td>
<td width="33%"><img src="docs/img/chapter-light.png" alt="Слова главы, которые труднее уровня читателя"></td>
</tr>
<tr>
<td align="center"><b>Слушайте</b><br><sub>фраза подсвечена, перевод внизу</sub></td>
<td align="center"><b>Понимайте</b><br><sub>что слово значит именно здесь</sub></td>
<td align="center"><b>Готовьтесь</b><br><sub>трудные слова главы — заранее</sub></td>
</tr>
</table>

## Как начать

1. Откройте на iPhone в Safari **[khodzhaevn.github.io/EchoReaderTAT-Web](https://khodzhaevn.github.io/EchoReaderTAT-Web/)**.
2. Нажмите «Поделиться», затем **«На экран „Домой“»** и «Добавить».
3. Запустите EchoReader с домашнего экрана и добавьте книгу. Или откройте пример рассказа.
4. В «Настройках» скачайте переводчик в телефон (25 МБ), и перевод перестанет зависеть от сети.

## Возможности

| | |
|:--|:--|
| 📚 **Книги** | EPUB, FB2, Word (DOCX), PDF, TXT и текст из буфера. Содержание, поиск, закладки. Место запоминается, даже если читать глазами |
| 🔊 **Чтение вслух** | голос iPhone, нейросетевой Supertonic 3 или готовая озвучка книги, которая звучит и с погашенным экраном |
| 🎙️ **«Эхо»** | после каждой фразы пауза, чтобы повторить её вслух; ещё есть повтор одной фразы и скорость 0,7–1,5 |
| 👆 **Карточка слова** | значение в этой фразе, фразовый глагол целиком, все значения с примерами из словаря Мюллера, транскрипция, уровень |
| ✈️ **Без интернета** | словарь на 45 тысяч слов и переводчик Firefox внутри телефона |
| 🎯 **Слова главы** | что в главе труднее вашего уровня; у каждой книги видно, какая доля слов уже знакома |
| 🔁 **Повторение** | слова возвращаются по интервалам вместе с фразой из книги; в тексте они подчёркнуты |
| 🔄 **Обмен** | общий словарь с [ContexTAT](https://github.com/KhodzhaevN/ContexTAT), TSV для Anki и Otterly, копия всех данных |

<details>
<summary><b>Что важно знать об iPhone</b></summary>
<br>

- **Голос телефона молчит при погашенном экране.** Это правило iOS для веб-приложений. EchoReader не даёт экрану погаснуть, пока читает. Книги с готовой озвучкой играют и с выключенным экраном.
- **Скачанные «улучшенные» голоса и Siri веб-приложениям недоступны** ([WebKit 290497](https://bugs.webkit.org/show_bug.cgi?id=290497)). Живее всего звучат озвученные книги и Supertonic.
- **Supertonic** скачивается один раз (190 МБ), готовит фразу 2–5 секунд и после запуска приложения грузится в память 10–20 секунд.
- **Ставьте на экран «Домой».** Данные обычной вкладки Safari удаляет через неделю без визитов.

</details>

<details>
<summary><b>Озвучить свою книгу</b></summary>
<br>

Скрипт превращает DOCX, EPUB или TXT в EPUB со звуком. Нужен компьютер; времени уходит примерно столько же, сколько книга звучит.

```bash
pip install kokoro-onnx soundfile lxml          # и ffmpeg
python tools/make_talking_book.py "книга.docx" --model папка_с_моделью --out готовые
```

Модель Kokoro (Apache-2.0) скачивается со страницы [kokoro-onnx](https://github.com/thewh1teagle/kokoro-onnx/releases). Такой EPUB открывается и в других читалках с поддержкой Media Overlays.

</details>

## Документы аналитика

| Документ | О чём |
|:--|:--|
| **[Требования](docs/requirements.md)** | истории с критериями приёмки, FR и NFR, ограничения iPhone, матрица «требование ↔ проверка» |
| **[Решения](docs/decisions.md)** | восемь развилок: варианты, выбор и его цена |
| **[Интеграции](docs/integrations.md)** | сервисы перевода и что делать при отказе, форматы обмена, диаграммы |
| **[Разбор падения на iPhone](docs/case-iphone-crash.md)** | как без Mac и отладчика найти, почему страница превращалась в белый экран |

Коротко о разборе: нейросетевой голос ронял страницу через несколько фраз. Пять догадок про нехватку памяти не подтвердились. Причину нашёл тест, где менялось одно условие: без звука видеокарта выдержала 10 фраз из 10, со звуком упала на первых четырёх. На процессоре всё работает.

## Как устроено

Статический сайт без сервера, ключей и сборки: HTML, CSS и ES-модули.

```mermaid
flowchart LR
    F[Файл книги] --> P[parsers.js<br>text.js]
    P --> DB[(IndexedDB)]
    DB --> R[reader.js]
    R --> V[voice.js, tts.js<br>голос и озвучка]
    R -->|нажатие| C[card.js]
    C --> L[dict.js<br>Мюллер]
    C --> T[translate.js]
    T --> G[Google]
    T --> B[mt.js<br>переводчик в телефоне]
    C --> X[lexicon.js<br>словарик]
    X --> Q[review.js, srs.js]
    X <--> S[sync.js<br>ContexTAT]
```

| Файлы | За что отвечают |
|:--|:--|
| `parsers.js`, `text.js` | книги всех форматов → абзацы, фразы, содержание |
| `reader.js`, `reader-sheets.js` | текст, место в книге, чтение вслух, содержание, поиск, слова главы |
| `card.js`, `dict.js`, `lemma.js`, `phrasal.js` | карточка слова, словарь, начальная форма, фразовые глаголы |
| `translate.js`, `mt.js`, `mt-worker.js` | цепочка переводчиков и модель внутри телефона |
| `tts.js`, `voice.js` | голос телефона, Supertonic, озвучка книги |
| `lexicon.js`, `review.js`, `srs.js`, `sync.js`, `backup.js` | слова, повторение, обмен, копия данных |
| `sw.js` | работа без сети и обновление целиком |

Логика без экрана проверяется в Node, в том числе на 796 общих примерах с ContexTAT. Сквозной сценарий проходит на экране iPhone в Chrome: каждый `push` в `main` запускает проверки, собирает голос и переводчик и публикует сайт.

<details>
<summary><b>Запустить у себя</b></summary>

```bash
python tools/build_translator.py    # переводчик в телефоне: 30 МБ, по желанию
npm pack onnxruntime-web@1.31.1 && tar xzf onnxruntime-web-1.31.1.tgz && mkdir -p vendor/ort \
  && cp package/dist/ort.webgpu.min.mjs package/dist/ort-wasm-simd-threaded.asyncify.* vendor/ort/   # движок Supertonic, по желанию
python -m http.server 8000          # открыть http://localhost:8000

node tests/unit.mjs                 # логика
pip install playwright && python -m playwright install chromium
python tests/e2e.py                 # сквозной сценарий
```

</details>

## Другие версии и проекты

- **[EchoReaderTAT](https://github.com/KhodzhaevN/EchoReaderTAT)** — версия для Android с чтением по ролям
- **[EchoReaderTAT для iPhone](https://github.com/KhodzhaevN/EchoReaderTAT-iOS)** — родное приложение на Swift
- **[ContexTAT](https://github.com/KhodzhaevN/ContexTAT)** — перевод слов с экрана в играх и программах для Windows

## Лицензии

Код — [MIT](LICENSE). Словарь Мюллера — GPL-2.0-or-later, отдельным файлом ([подробнее](dict/LICENSE.txt)). Переводчик: модель Firefox Translations и движок Bergamot — MPL-2.0, в репозитории их нет, сборка берёт их из npm и сверяет контрольные суммы. Supertonic: код — MIT, веса — OpenRAIL-M. JSZip — MIT, pdf.js — Apache-2.0.

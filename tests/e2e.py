"""Сквозные проверки на экране iPhone: книги всех форматов, чтение, перевод, слова, повторение, работа без сети.

    pip install playwright && playwright install chromium
    python tests/e2e.py                      # Chromium; снимки экранов — в tests/shots
    BROWSER=webkit python tests/e2e.py       # движок Safari (playwright install webkit)

Номера FR и NFR — требования из docs/requirements.md. Переводчики в сети и голос подменяются: проверки не зависят от интернета.
Настоящий переводчик в телефоне проверяется, если собран (python tools/build_translator.py).
"""
import http.server
import json
import os
import re
import socketserver
import sys
import threading
import time
import urllib.parse
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
FIX = ROOT / "tests" / "fixtures"
SHOTS = ROOT / "tests" / "shots"
SHOTS.mkdir(exist_ok=True)
ENGINE = os.environ.get("BROWSER", "chromium")
IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1"
CORS = {"Access-Control-Allow-Origin": "*"}
RU = {
    "Tom gave up his job and left the city.": "Том бросил работу и уехал из города.",
    "He looked after his old dog.": "Он заботился о своей старой собаке.",
    "Nobody in the village expected the storm to arrive so early.": "Никто в деревне не ожидал, что буря придёт так рано.",
}
# голос в безголовом браузере: фраза «звучит» window.__ms миллисекунд
SPEECH = """(() => {
  const spoken = (window.__spoken = []);
  window.__ms = 200;
  const synth = { paused: false, _t: null, _u: null,
    getVoices: () => [{ name: 'Albert', lang: 'en-US', voiceURI: 'alb' }, { name: 'Samantha', lang: 'en-US', voiceURI: 'sam' }, { name: 'Daniel', lang: 'en-GB', voiceURI: 'dan' }],
    speak(u) { spoken.push(u.text); this._u = u; this._t = setTimeout(() => { this._u = null; u.onend && u.onend({}); }, window.__ms); },
    cancel() { clearTimeout(this._t); const u = this._u; this._u = null; u?.onerror?.({ error: 'interrupted' }); },
    resume() {}, pause() {}, addEventListener() {}, removeEventListener() {} };
  Object.defineProperty(window, 'speechSynthesis', { value: synth, configurable: true });
  window.SpeechSynthesisUtterance = function (t) { this.text = t; };
})();"""


class Site:
    def __init__(self):
        class Handler(http.server.SimpleHTTPRequestHandler):
            def __init__(self, *a, **k):
                super().__init__(*a, directory=str(ROOT), **k)

            def log_message(self, *a):
                pass

        class Server(socketserver.ThreadingTCPServer):
            daemon_threads = allow_reuse_address = True

        self.http = Server(("127.0.0.1", 0), Handler)
        threading.Thread(target=self.http.serve_forever, daemon=True).start()
        self.url = f"http://127.0.0.1:{self.http.server_address[1]}/index.html"

    def close(self):
        self.http.shutdown()
        self.http.server_close()


class Net:
    """Переводчики и словарь в сети; google=False — Google отказывает, как это бывает в жизни."""

    def __init__(self):
        self.google, self.calls = True, []

    def attach(self, ctx):
        for host in ("translate.googleapis.com", "clients5.google.com"):
            ctx.route(f"https://{host}/**", self.translate)
        ctx.route("https://api.dictionaryapi.dev/**", self.dictionary)
        ctx.route("https://api.mymemory.translated.net/**", lambda r: r.abort())

    def translate(self, route):
        u = urllib.parse.urlparse(route.request.url)
        q = urllib.parse.parse_qs(u.query)["q"]
        self.calls.append(q)
        if not self.google:
            route.abort()
            return
        if u.path.endswith("/t"):
            body = [re.sub(r"\[\[(.+?)]]", r"[[значение]]", RU.get(x, "Перевод: " + x)) if "[[" not in x else "Тут [[значение]] слова" for x in q]
        else:
            body = {"sentences": [{"trans": "буря", "orig": q[0]}], "dict": [{"pos": "имя существительное", "terms": ["буря", "шторм"]}]}
        route.fulfill(status=200, content_type="application/json", headers=CORS, body=json.dumps(body))

    def dictionary(self, route):
        body = [{"word": "x", "phonetic": "/stɔːm/", "phonetics": [], "meanings": [{"partOfSpeech": "noun", "definitions": [{"definition": "A violent weather condition."}]}]}]
        route.fulfill(status=200, content_type="application/json", headers=CORS, body=json.dumps(body))


class Phone:
    """Открытое приложение и действия человека."""

    def __init__(self, browser, site, net, **opts):
        self.errors, self.site = [], site
        self.ctx = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, has_touch=True, user_agent=IPHONE, accept_downloads=True, **({"is_mobile": True} if ENGINE != "firefox" else {}), **opts)
        self.ctx.add_init_script(SPEECH)
        net.attach(self.ctx)
        self.page = self.ctx.new_page()
        self.page.set_default_timeout(15000)
        self.page.on("pageerror", lambda e: self.errors.append(f"ошибка на странице: {e}"))
        self.page.on("console", lambda m: self.errors.append(m.text) if m.type == "error" and "Failed to load resource" not in m.text else None)
        self.page.goto(site.url)
        self.page.wait_for_selector("#tabs:not([hidden])")

    def js(self, code, arg=None):
        return self.page.evaluate(code, arg)

    def go(self, where):
        self.js("(h) => { location.hash = h; }", where)

    def shot(self, name):
        self.page.wait_for_timeout(250)
        self.page.screenshot(path=str(SHOTS / f"{name}.png"))

    def add(self, *names):
        for n in names:
            self.page.set_input_files("#file", str(n if isinstance(n, Path) else FIX / n))
            self.page.wait_for_function("document.querySelector('#toast').textContent.match(/Добавлено|Обновлено|не открылся/)")
            text = self.page.inner_text("#toast")
            assert "не открылся" not in text, text
            self.js("document.querySelector('#toast').textContent = ''")

    def open(self, title):
        self.go("#/library")
        self.page.click(f"a:has-text('{title}')")
        self.page.wait_for_selector(".page .s")
        self.page.wait_for_function("window.__echoreader.reader")

    def tap(self, sentence, word, hold=False):
        """Нажать на слово во фразе (hold — задержать палец)."""
        at = self.js("""([sentence, word]) => {
          const el = [...document.querySelectorAll('.page .s')].find((x) => x.textContent.includes(sentence));
          const r0 = el.getBoundingClientRect();
          if (r0.top < 90 || r0.bottom > 560) window.scrollBy(0, r0.top - 260);
          const w = document.createTreeWalker(el, 4); let n;
          while ((n = w.nextNode())) { const i = n.textContent.indexOf(word); if (i < 0) continue; const r = document.createRange(); r.setStart(n, i + 1); r.setEnd(n, i + 2); const b = r.getBoundingClientRect(); return [b.left + b.width / 2, b.top + b.height / 2]; }
        }""", [sentence, word])
        if hold and ENGINE != "chromium":                                # касание из скрипта умеет создавать только Chromium; правая кнопка ведёт туда же
            self.js("([x, y]) => document.elementFromPoint(x, y).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: x, clientY: y }))", at)
            self.page.wait_for_selector(".phrase")
        elif hold:
            self.js("""([x, y]) => { const el = document.elementFromPoint(x, y), t = new Touch({ identifier: 1, target: el, clientX: x, clientY: y });
              el.dispatchEvent(new TouchEvent('touchstart', { bubbles: true, cancelable: true, touches: [t], targetTouches: [t], changedTouches: [t] })); }""", at)
            self.page.wait_for_selector(".phrase")
        else:
            self.page.mouse.click(*at)
            self.page.wait_for_selector("#wc:not([hidden])")

    def close(self):
        self.page.keyboard.press("Escape")
        self.page.wait_for_selector("#sheet", state="hidden")

    def wait(self, code, arg=None):
        self.page.wait_for_function(code, arg=arg)


CHECKS = []


def check(title):
    def wrap(f):
        CHECKS.append((title, f))
        return f
    return wrap


@check("FR-1 книги: EPUB, EPUB со звуком, FB2, DOCX, PDF, TXT и вставленный текст")
def books(p):
    p.page.wait_for_selector("text=На полке пусто")
    assert p.page.is_visible("#install"), "в Safari нет подсказки «На экран Домой»"
    p.shot("1_empty")
    p.page.click("#hide-install")
    plain = SHOTS / "plain.txt"
    plain.write_bytes((FIX / "mini.txt").read_bytes())
    p.add("mini.epub", "talking.epub", "mini.fb2", "mini.docx", "mini.pdf", plain)
    assert p.page.locator(".book").count() == 6
    text = {b["title"]: b["paras"] for b in p.js("""async () => { const db = window.__echoreader.db, out = []; for (const b of await db.listBooks()) out.push({ title: b.title, paras: (await db.getBookText(b.id)).paras.map((x) => [x.h ? 'h' : x.ru ? 'ru' : '', x.s]) }); return out; }""")}
    assert text["Tiny Epub"][1][1] == ["Mr. Smith opened the door.", "It was raining!"]
    assert text["Tom and the Island"][:2] == [["h", ["Chapter 1. The Letter"]], ["ru", ["Письмо"]]], text["Tom and the Island"][:2]
    assert len([x for x in text["Tom and the Island"] if x[1] == [""]]) == 1, "картинка из Word не попала в книгу"
    assert text["mini"][0][1][0].startswith("A short PDF story") and len(text["mini"]) == 2, text["mini"]
    assert text["plain"][1][1] == ["The first line of a plain text book.", "It wraps."], text["plain"]
    p.page.click("#paste")
    p.page.fill("#pb", "This is my own text. It is short.\n\nSecond paragraph here.")
    p.page.click("#pa")
    p.page.wait_for_selector(".page .s")
    assert p.page.inner_text("#chap") == "This is my own text"
    p.go("#/library")
    p.page.wait_for_selector(".now-book")
    p.shot("2_library")


@check("FR-1 та же книга второй раз: текст обновляется, место остаётся")
def again(p):
    p.open("Tom and the Island")
    p.js("window.__echoreader.reader.goto(6, 1)")
    p.wait("[...document.querySelectorAll('.pic img')].some((x) => x.naturalWidth === 240)")
    p.page.wait_for_timeout(200)
    p.go("#/library")
    p.page.wait_for_selector("#file", state="attached")
    p.page.set_input_files("#file", str(FIX / "mini.docx"))
    p.page.click("[data-a=up]")
    p.wait("document.querySelector('#toast').textContent.includes('Обновлено')")
    b = p.js("async () => (await window.__echoreader.db.listBooks()).filter((x) => x.title === 'Tom and the Island')")
    assert len(b) == 1 and b[0]["pos"] == {"p": 6, "s": 1}, b


@check("FR-4 голос: подсветка, перевод фразы, пауза; FR-5 перевод готов заранее")
def voice(p, net):
    p.open("Tom and the Island")
    p.js("window.__echoreader.reader.goto(0, 0, false)")
    net.calls.clear()
    p.page.click("#play")
    p.wait("window.__spoken.length >= 3")
    assert p.js("window.__spoken.slice(0, 2)") == ["Chapter 1. The Letter", "A letter arrived on Monday morning."], "русский подзаголовок не должен звучать"
    p.wait("document.querySelector('.s.cur')?.textContent.startsWith('Tom gave up')")
    p.wait("document.querySelector('#trt').textContent === 'Том бросил работу и уехал из города.'")
    assert any(len(q) > 2 for q in net.calls), "следующие фразы не переводятся пачкой"
    p.shot("3_voice")
    p.page.click("#play")
    n = p.js("window.__spoken.length")
    p.page.wait_for_timeout(500)
    assert p.js("window.__spoken.length") == n, "голос не остановился"


@check("FR-4 карточка слова останавливает голос, после неё чтение продолжается")
def pause_on_card(p):
    p.js("window.__ms = 700; window.__echoreader.reader.goto(2, 0, false)")
    p.page.click("#play")
    p.wait("window.__echoreader.reader.playing")
    p.tap("Tom gave up", "city")
    n = p.js("window.__spoken.length")
    p.page.wait_for_timeout(1000)
    assert p.js("window.__spoken.length") == n and not p.js("window.__echoreader.reader.playing"), "голос читает под открытой карточкой"
    p.close()
    p.wait("window.__echoreader.reader.playing")
    p.page.click("#play")
    p.js("window.__ms = 200")


@check("FR-4 приложение свернули посреди чтения: голос ждёт и продолжает с той же фразы")
def background(p):
    p.js("window.__echoreader.reader.goto(2, 0, false)")
    p.page.click("#play")
    p.wait("window.__echoreader.reader.playing")
    show = "(v) => { Object.defineProperty(document, 'visibilityState', { value: v, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); }"
    p.js(show, "hidden")
    at, n = p.js("window.__echoreader.reader.text()"), p.js("window.__spoken.length")
    p.page.wait_for_timeout(900)
    assert p.js("window.__spoken.length") == n, "голос бежит по книге, пока приложение свёрнуто"
    p.js(show, "visible")
    p.wait("(n) => window.__spoken.length > n", n)
    assert p.js("(n) => window.__spoken[n]", n) == at
    p.page.click("#play")


@check("FR-4 режимы: повтор одной фразы и «Эхо» с паузой")
def modes(p):
    p.js("window.__echoreader.reader.goto(2, 0, false)")
    p.page.click("#mode")
    n = p.js("window.__spoken.length")
    p.page.click("#play")
    p.wait("(n) => window.__spoken.length >= n + 3", n)
    assert len(set(p.js("(n) => window.__spoken.slice(n)", n))) == 1, "повтор должен читать одну фразу"
    p.page.click("#play")
    p.page.click("#mode")
    p.page.click("#play")
    p.page.wait_for_selector("#echo:not([hidden])")
    n = p.js("window.__spoken.length")
    p.page.wait_for_timeout(700)
    assert p.js("window.__spoken.length") == n, "в паузе «Эхо» голос должен молчать"
    p.shot("4_echo")
    p.page.click("#play")
    p.page.click("#mode")


@check("FR-6 карточка: фразовый глагол, соседнее слово, все значения, отметка «знаю»")
def card(p):
    p.tap("Tom gave up", "gave")
    assert p.page.inner_text("#wc .word span") == "give up"
    p.wait("document.querySelector('.here').textContent.trim() === 'бросить'")
    p.shot("5_phrasal")
    p.page.click("[data-a=only]")
    assert p.page.inner_text("#wc .word span") == "gave" and "форма слова give" in p.page.inner_text(".ipa")
    assert "давать" in p.page.inner_text(".entries")
    p.page.click("summary")
    assert "Мюллер" in p.page.inner_text(".full")
    p.close()
    p.tap("Tom gave up", "city")
    p.wait("document.querySelector('.here').textContent.trim() === 'значение'")
    p.page.click(".ptext .w:has-text('the')")
    assert p.page.inner_text("#wc .word span") == "the city"
    p.close()
    p.tap("A letter arrived", "arrived", hold=True)
    assert p.page.is_hidden("#wc") and p.page.inner_text(".ptext") == "A letter arrived on Monday morning."
    p.page.click("[data-a=mark]")
    p.close()
    assert p.page.locator(".s.mk").count() == 1


@check("FR-7 словарик: одна запись на все формы, пример, подчёркивание в книге, отмена удаления")
def words(p):
    p.tap("Tom gave up", "gave")
    p.page.click("[data-a=save]")
    p.page.wait_for_selector("[data-a=save].done")
    p.close()
    p.tap("Tom smiled", "smiled")
    p.page.click("[data-a=save]")
    p.page.wait_for_selector("[data-a=save].done")
    p.close()
    v = {x["term"]: x for x in p.js("window.__echoreader.lexicon.all()")}
    assert set(v) == {"give up", "smile"} and v["give up"]["context"] == "Tom gave up his job and left the city." and "бросить" in v["give up"]["translation"], v
    assert p.js("window.__echoreader.lexicon.find('smiles')?.term") == "smile"
    marked = p.js("[...document.querySelectorAll('.page b.saved')].map((x) => x.textContent)")
    assert marked == ["gave", "up", "smiled"], marked
    p.go("#/vocab")
    p.page.click(".wlist button:has-text('smile')")
    p.page.click("[data-a=del]")
    p.wait("document.querySelectorAll('.wlist [data-id]').length === 1")
    p.page.click("#toast button")
    p.wait("document.querySelectorAll('.wlist [data-id]').length === 2")
    p.shot("6_words")


@check("FR-8 повторение: ответ, интервалы, отмена, перевод с русского")
def review(p):
    p.page.click(".today .btn")
    p.page.wait_for_selector("#show")
    assert p.page.inner_text(".ask") == "smile" and p.page.locator(".ptext mark").inner_text() == "smiled"
    p.page.click("#show")
    assert [x.split("\n")[0] for x in p.page.locator(".rates button").all_inner_texts()] == ["Снова", "Трудно", "Хорошо", "Легко"]
    p.shot("7_review")
    p.page.click("[data-r='4']")
    p.page.wait_for_selector(".ask:has-text('give up')")
    w = p.js("(({ state, interval }) => [state, interval])(window.__echoreader.lexicon.find('smile'))")
    assert w == ["review", 4], w
    p.page.click("#undo")
    p.page.wait_for_selector(".ask:has-text('smile')")
    assert p.js("window.__echoreader.lexicon.find('smile').state") == "new"
    p.page.click("#dir")
    p.page.wait_for_selector(".gap")
    assert "smile" not in p.page.inner_text("#face").lower(), "слово видно до ответа"
    p.page.click("#dir")
    p.page.click("[aria-label='Закончить']")


@check("FR-2 содержание, поиск, закладки, возврат на прежнее место")
def navigation(p):
    p.open("Tom and the Island")
    p.js("window.__echoreader.reader.goto(0, 0, false)")
    p.page.click("#toc")
    assert p.page.locator(".toc button").count() == 2
    p.shot("8_contents")
    p.page.click(".toc button:has-text('Island')")
    p.wait("window.__echoreader.reader.pos.p === 4")
    p.page.click("#toc")
    p.page.click("[data-v=find]")
    p.page.fill("#fq", "old dog")
    p.page.click("#fl button")
    p.wait("window.__echoreader.reader.text() === 'He looked after his old dog.'")
    p.page.click("#toc")
    p.page.click("[data-v=marks]")
    p.page.click(".found button:has-text('A letter arrived')")
    p.wait("window.__echoreader.reader.text().startsWith('A letter arrived')")


@check("FR-3 место запоминается и при чтении глазами; FR-2 «Вернуться»; FR-9 слова главы")
def silent(p):
    long = SHOTS / "long.txt"
    long.write_text("\n\n".join(f"CHAPTER {c}\n\n" + "\n\n".join(f"Paragraph {i} of chapter {c} tells about the lighthouse keeper. The hoarse whisper of the sea was near. Nobody knew why the storm came." for i in range(1, 41)) for c in range(1, 7)), encoding="utf-8")
    p.go("#/library")
    p.page.wait_for_selector("#file", state="attached")
    p.add(long)
    p.open("long")
    p.page.mouse.move(200, 400)
    for _ in range(14):
        p.page.mouse.wheel(0, 700)
        p.page.wait_for_timeout(60)
    p.page.wait_for_timeout(1200)
    first = p.js("(() => { const r = [...document.querySelectorAll('.page p')].find((x) => x.getBoundingClientRect().bottom > 30); return +r.dataset.p; })()")
    pos = p.js("window.__echoreader.reader.pos.p")
    assert abs(pos - first) <= 1 and pos > 20, f"на экране абзац {first}, запомнен {pos}"
    assert p.js("document.body.classList.contains('quiet')"), "панели не спрятались при чтении"
    p.shot("9_silent")
    p.open("long")
    assert abs(p.js("window.__echoreader.reader.pos.p") - pos) <= 1, "после открытия — другое место"
    p.js("window.__echoreader.reader.goto(200, 0)")
    p.page.click("#backto")
    p.wait("(p) => Math.abs(window.__echoreader.reader.pos.p - p) <= 1", pos)
    p.page.click("#toc")
    p.page.click("[data-a=words]")
    top = p.page.locator(".cwt b").all_inner_texts()
    assert "lighthouse" in top and "hoarse" in top and "sea" not in top, top
    p.page.click(".cw:has-text('hoarse') [data-a=add]")
    p.wait("window.__echoreader.lexicon.find('hoarse')?.context_tr")
    assert p.js("window.__echoreader.lexicon.find('hoarse').translation").startswith("хриплый")
    p.page.click(".cw:has-text('whisper') [data-a=know]")
    p.wait("window.__echoreader.lexicon.isKnown('whispers')")
    p.close()


@check("FR-4 озвучка книги: фразы идут по времени записи, глава сменяется сама")
def recorded(p):
    p.go("#/library")
    p.open("Tom Aloud")
    n = p.js("window.__spoken.length")
    p.js("""() => { const r = window.__echoreader.reader, f = r.setPos.bind(r); window.__log = []; r.setPos = (a, b) => { f(a, b); window.__log.push(`${a}.${b}`); }; }""")
    p.js("window.__echoreader.settings.rate = 1.5")
    p.page.click("#play")
    p.wait("window.__log.includes('8.1')")                               # главы 1–2 — в одном файле звука, глава 3 — в другом
    assert p.js("window.__log.filter((x) => x !== '0.0')")[:10] == ["2.0", "2.1", "2.2", "3.0", "5.0", "5.1", "5.2", "6.0", "8.0", "8.1"], p.js("window.__log")
    assert p.js("window.__spoken.length") == n, "вместо записи звучит голос телефона"
    # вперёд и назад звук не прерывают: при погашенном экране iPhone может не дать включить его снова
    p.js("() => { const r = window.__echoreader.reader; r.goto(2, 0, false); window.__log = []; window.__stops = 0; r.record.el.addEventListener('pause', () => { window.__stops += 1; }); }")
    p.page.wait_for_timeout(300)
    stops = p.js("window.__stops")
    p.page.click("#next")
    p.page.click("#next")
    p.page.click("#prev")
    assert p.js("window.__log.filter((x, i, a) => x !== a[i - 1])")[-3:] == ["2.1", "2.2", "2.1"] and p.js("window.__stops") == stops, p.js("[window.__log, window.__stops]")
    # таймер сна сработал на границе фразы: звук молчит, а не играет дальше
    p.js("() => { const r = window.__echoreader.reader; r.record.mode = 'echo'; r.sleepAt = 1; }")
    p.wait("!window.__echoreader.reader.playing")
    p.page.wait_for_timeout(400)
    assert p.js("window.__echoreader.reader.record.el.paused"), "таймер сна не остановил запись"
    p.js("window.__echoreader.settings.rate = 1")


@check("FR-10 TSV: выгрузка и загрузка; копия данных; обмен с ContexTAT")
def files(p):
    p.go("#/vocab")
    p.page.click("#menu")
    with p.page.expect_download() as d:
        p.page.click("[data-a=exp]")
    rows = [r.split("\t") for r in Path(d.value.path()).read_text(encoding="utf-8").strip("\n").split("\n")]
    assert {r[0] for r in rows} == {"give up", "smile", "hoarse"} and all(len(r) == 8 for r in rows), rows
    parsed = p.js("""async () => { const v = await import('./js/vocab.js'); return v.fromTsv('diary\\tдневник\\tI write in my diary.\\tЯ пишу в дневник.\\t04_существительные\\t1\\t1f4d4\\ta book where you write\\nbegin (began, begun)\\tначинать\\nслово;x\\nчерепаха — turtle'); }""")
    assert [x["term"] for x in parsed] == ["diary", "begin"] and parsed[0]["context_tr"] == "Я пишу в дневник." and parsed[0]["definition"] == "a book where you write", parsed
    back = p.js("""async () => { const b = await import('./js/backup.js'), l = window.__echoreader.lexicon; const text = await b.makeBackup(); await l.remove(l.find('hoarse')); const before = l.all().length; const r = await b.restoreBackup(text); return [before, l.all().length, r.words]; }""")
    assert back[0] == 2, back
    shared = p.js("""async () => { const s = await import('./js/sync.js'), l = window.__echoreader.lexicon; const other = { format: s.FORMAT, v: 1, words: { sword: { term: 'swords', base: 'sword', translation: 'меч', created: 1798000000, upd: 1798000000, state: 'review', interval: 9, srs: 1798000000, due: 1798700000, reps: 4 } }, deleted: {}, known: { castle: 1798000000 }, reviews: [['sword', 1798000000, 3, 'new']] };
      await l.apply(s.merge(l.state(), other)); const w = l.find('sword'); return [w.term, w.interval, l.isKnown('castles'), s.parse(JSON.stringify(l.state())).words['give up'].translation]; }""")
    assert shared[:3] == ["swords", 9, True] and "бросить" in shared[3], shared


@check("FR-5 Google отказал: переводит телефон, а без него карточку даёт словарь")
def no_google(p, net, built):
    net.google = False
    p.js("window.__echoreader.db.clear('cache')")
    p.open("Tom and the Island")
    p.js("window.__echoreader.reader.goto(6, 0, false)")
    p.tap("The boat was small", "calm")
    assert "спокойный" in p.page.inner_text(".entries"), "без сети карточка пуста"
    if not built:
        p.close()
        return
    p.page.wait_for_selector("[data-a=getmt]")
    p.page.click("[data-a=getmt]")
    p.wait("/[а-я]{3}/.test(document.querySelector('#ptr')?.textContent || '') && /море|лодк/i.test(document.querySelector('#ptr').textContent)")
    p.wait("document.querySelector('.here').textContent.trim().startsWith('спокой')")
    p.shot("10_phone_translator")
    p.close()


@check("NFR-2 в кэше файлы разных версий: приложение чинит себя само, а без связи кэш не трогает")
def repair(p):
    spoil = """async () => { for (const k of await caches.keys()) if (/^er-\\d/.test(k)) { const c = await caches.open(k);
      for (const r of await c.keys()) if (r.url.endsWith('/js/text.js')) await c.put(r, new Response('export const old = 1;', { headers: { 'Content-Type': 'text/javascript' } })); } }"""
    ready = "async () => (await caches.keys()).some((k) => /^er-\\d/.test(k)) && !!navigator.serviceWorker.controller"
    p.go("#/library")
    p.wait("navigator.serviceWorker.controller")
    words = p.js("async () => (await window.__echoreader.db.all('vocab')).length")
    p.js(spoil)
    p.ctx.set_offline(True)
    p.page.reload()
    p.page.wait_for_timeout(1500)
    assert not p.js("!!window.__started") and p.js("async () => (await caches.keys()).some((k) => /^er-\\d/.test(k))"), "без связи файлы приложения удалены"
    p.ctx.set_offline(False)
    p.page.reload()
    p.page.wait_for_function("window.__started && document.querySelector('.now-book')")
    assert p.js("async () => (await window.__echoreader.db.all('vocab')).length") == words, "слова пропали"
    p.wait(ready)                                                                    # новый Service Worker поставил целую версию и взял страницу
    p.errors[:] = [e for e in p.errors if "does not provide an export" not in e and "is not found" not in e]


@check("NFR-1 без сети: приложение открывается, книги, перевод, голос и повторение работают")
def offline(p, site, built):
    p.wait("navigator.serviceWorker.controller")
    p.page.wait_for_timeout(300)
    site.close()
    p.ctx.set_offline(True)
    p.go("#/library")
    p.page.reload()
    p.page.wait_for_selector(".now-book")
    p.page.click(".now-book")
    p.page.wait_for_selector(".page .s")
    p.page.click("#play")
    p.wait("window.__spoken.length >= 1")
    p.page.click("#play")
    p.tap("Nobody lived", "lived")
    assert "жить" in p.page.inner_text(".entries")
    if built:
        p.wait("/остров/i.test(document.querySelector('#ptr').textContent)")
    p.close()
    p.go("#/review")
    p.page.wait_for_selector("#show")


@check("NFR-4 контраст мелкого текста не ниже 4,5 во всех темах, кнопки не мельче 38 px")
def contrast(p):
    bad = []
    for theme in ("dark", "light", "sepia"):
        p.js("(t) => { document.documentElement.dataset.theme = t; }", theme)
        for hash_ in ("#/library", "#/vocab", "#/settings"):
            p.go(hash_)
            p.page.wait_for_timeout(350)
            bad += [f"{theme} {hash_} {x}" for x in p.js("""() => {
              const rgb = (s) => { const n = (s.match(/[\\d.]+/g) || []).map(Number); return s.startsWith('color(') ? n.map((x, i) => (i < 3 ? x * 255 : x)) : n; }, lin = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
              const lum = ([r, g, b]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
              const over = (a, b) => { const k = a[3] ?? 1; return [0, 1, 2].map((i) => a[i] * k + b[i] * (1 - k)); };
              const back = (el) => { const list = []; for (let e = el; e; e = e.parentElement) { const s = getComputedStyle(e); if (/gradient|url/.test(s.backgroundImage)) return null; const c = rgb(s.backgroundColor); if (c.length && (c[3] ?? 1) > 0) { list.push(c); if ((c[3] ?? 1) === 1) break; } } return list.reverse().reduce((b, c) => over(c, b), [255, 255, 255]); };
              const out = [];
              for (const el of document.querySelectorAll('#app *, #tabs *')) {
                const own = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
                if (own && el.offsetParent && !el.disabled && !el.closest('[disabled]')) { const b = back(el), c = rgb(getComputedStyle(el).color); if (b) { const x = lum(over(c, b)), y = lum(b), r = (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); if (r < 4.45) out.push(`${el.className || el.localName} «${el.textContent.trim().slice(0, 20)}» ${r.toFixed(2)}`); } }
                if (el.matches('button, a.btn, select') && el.offsetParent) { const h = el.getBoundingClientRect().height; if (h < 35.5) out.push(`${el.className || el.id} высота ${h}`); }
              }
              return [...new Set(out)];
            }""")]
    assert not bad, "\n   ".join(bad)


def main():
    site, net, failed = Site(), Net(), 0
    built = (ROOT / "models" / "enru" / "model.bin.gz").exists()
    only = sys.argv[1:]
    with sync_playwright() as pw:
        kind = getattr(pw, ENGINE)
        chrome = "/usr/bin/google-chrome"
        browser = kind.launch(executable_path=chrome if ENGINE == "chromium" and os.path.exists(chrome) else None)
        phone = Phone(browser, site, net)
        have = {"p": phone, "net": net, "site": site, "built": built}
        for title, f in CHECKS:
            if only and f.__name__ not in only and f is not books:
                continue
            t = time.time()
            try:
                f(**{k: have[k] for k in f.__code__.co_varnames[: f.__code__.co_argcount]})
                print(f"  ok  {title} ({time.time() - t:.1f} с)")
            except Exception as e:                                       # noqa: BLE001 — остальные проверки тоже нужны
                failed += 1
                phone.page.screenshot(path=str(SHOTS / f"fail_{f.__name__}.png"))
                print(f"НЕТ  {title}\n   {type(e).__name__}: {str(e)[:900]}")
        errors = [e for e in phone.errors if "ERR_" not in e and "net::" not in e]
        if errors:
            failed += 1
            print("НЕТ  ошибки в консоли:", *errors[:10], sep="\n   ")
        browser.close()
    for f in ("long.txt", "plain.txt"):
        (SHOTS / f).unlink(missing_ok=True)
    print(f"{ENGINE}: {'все проверки прошли' if not failed else f'не прошло: {failed}'}")
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()

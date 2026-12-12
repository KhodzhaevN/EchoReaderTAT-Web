"""Сквозная проверка в Chrome с размером экрана iPhone: книги всех форматов, чтение вслух, перевод, словарь.

Запуск: python tests/e2e.py   (нужен Playwright: pip install playwright && playwright install chromium)
Переводчики и словарь подменяются: тест не ходит в интернет.
"""
import http.server
import json
import os
import socketserver
import sys
import threading
import urllib.parse

from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FIX = os.path.join(ROOT, "tests", "fixtures")
SHOTS = os.path.join(ROOT, "tests", "shots")
os.makedirs(SHOTS, exist_ok=True)

TR = {
    "Nobody in the village expected the storm to arrive so early.": "Никто в деревне не ожидал, что буря придёт так рано.",
}

# речь в безголовом браузере: подменяем speechSynthesis — фраза «звучит» 150 мс
FAKE_SPEECH = """
(() => {
  const spoken = [];
  window.__spoken = spoken;
  const synth = {
    paused: false, speaking: false, _t: null, _u: null,
    getVoices: () => [{ name: 'Samantha (Enhanced)', lang: 'en-US', voiceURI: 'sam' }, { name: 'Daniel', lang: 'en-GB', voiceURI: 'dan' }],
    speak(u) { spoken.push(u.text); this._u = u; this._t = setTimeout(() => { this._u = null; u.onend && u.onend({}); }, 150); },
    cancel() { clearTimeout(this._t); const u = this._u; this._u = null; if (u && u.onerror) u.onerror({ error: 'interrupted' }); },
    resume() {}, pause() {}, addEventListener() {}, removeEventListener() {},
  };
  Object.defineProperty(window, 'speechSynthesis', { value: synth, configurable: true });
  window.SpeechSynthesisUtterance = function (t) { this.text = t; };
})();
"""


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


def serve():
    handler = lambda *a, **k: Quiet(*a, directory=ROOT, **k)
    httpd = socketserver.TCPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd


def route_translate(route):
    url = urllib.parse.urlparse(route.request.url)
    q = urllib.parse.parse_qs(url.query).get("q", [""])[0]
    body = {"sentences": [{"trans": TR.get(q, "ПЕРЕВОД: " + q), "orig": q}]}
    if "dt=bd" in route.request.url:
        body["dict"] = [{"pos": "noun", "terms": ["буря", "шторм", "гроза"]}]
    route.fulfill(status=200, content_type="application/json", headers={"Access-Control-Allow-Origin": "*"}, body=json.dumps(body))


def route_dict(route):
    word = route.request.url.rsplit("/", 1)[-1]
    body = [{"word": word, "phonetic": "/stɔːm/", "phonetics": [], "meanings": [
        {"partOfSpeech": "noun", "definitions": [{"definition": "A violent weather condition.", "example": "The storm passed."}]}]}]
    route.fulfill(status=200, content_type="application/json", headers={"Access-Control-Allow-Origin": "*"}, body=json.dumps(body))


def main():
    httpd = serve()
    base = f"http://127.0.0.1:{httpd.server_address[1]}/index.html"
    errors = []
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path="/usr/bin/google-chrome" if os.path.exists("/usr/bin/google-chrome") else None)
        ctx = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True,
                                  user_agent="Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1",
                                  accept_downloads=True)
        ctx.add_init_script(FAKE_SPEECH)
        ctx.route("https://translate.googleapis.com/**", route_translate)
        ctx.route("https://api.dictionaryapi.dev/**", route_dict)
        ctx.route("https://api.mymemory.translated.net/**", lambda r: r.abort())
        page = ctx.new_page()
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)

        # 1) пустая библиотека: подсказка про установку и пример
        page.goto(base)
        page.wait_for_selector("text=Установите на экран «Домой»")
        page.screenshot(path=os.path.join(SHOTS, "1_library_empty.png"))
        page.click("#sample")
        page.wait_for_selector(".page .s")
        print(" - пример открылся:", page.locator(".page p").count(), "абзацев")

        # 2) чтение вслух: фразы идут подряд, подсвечивается текущая, внизу перевод
        page.click("#play")
        page.wait_for_function("window.__spoken.length >= 3")
        cur = page.locator(".s.cur").inner_text()
        assert page.evaluate("window.__spoken[0]") == "Chapter 1. The Storm", page.evaluate("window.__spoken")
        page.wait_for_function("document.querySelector('#tr').textContent.length > 0")
        page.screenshot(path=os.path.join(SHOTS, "2_reader_playing.png"))
        page.click("#play")   # пауза
        print(" - читает вслух, текущая фраза:", cur[:50], "| перевод:", page.inner_text("#tr")[:50])

        # 3) повтор фразы
        n = page.evaluate("window.__spoken.length")
        page.click("#rep")
        page.click("#play")
        page.wait_for_function(f"window.__spoken.length >= {n + 3}")
        page.click("#play")
        last3 = page.evaluate("window.__spoken.slice(-3)")
        assert len(set(last3)) == 1, last3
        page.click("#rep")
        print(" - повтор фразы:", last3[0][:40])

        # 4) слово по нажатию: карточка, перевод фразы, сохранение в словарь
        page.wait_for_timeout(300)
        word = page.locator('.s[data-p="1"][data-s="0"]')
        word.scroll_into_view_if_needed()
        box = page.evaluate("""() => {
          const el = document.querySelector('.s[data-p="1"][data-s="0"]');
          const t = el.firstChild; const i = t.textContent.indexOf('storm');
          const r = document.createRange(); r.setStart(t, i + 1); r.setEnd(t, i + 3);
          const b = r.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
        }""")
        page.mouse.click(box["x"], box["y"])
        page.wait_for_selector("#sheet .main-tr")
        assert page.inner_text("#sheet .word").strip().startswith("storm"), page.inner_text("#sheet .word")
        page.click("[data-a=ctx]")
        page.wait_for_function("document.querySelector('#ctx-tr').textContent.includes('Никто')")
        page.screenshot(path=os.path.join(SHOTS, "3_word_card.png"))
        page.click("[data-a=save]")
        page.wait_for_selector("text=В словаре")
        page.click("#sheet-backdrop", position={"x": 20, "y": 20})
        print(" - карточка слова: storm → ", page.evaluate("1") and "сохранено")

        # 5) позиция запоминается
        page.locator('.s[data-p="3"][data-s="0"]').scroll_into_view_if_needed()
        b = page.evaluate("""() => { const el = document.querySelector('.s[data-p="3"][data-s="0"]');
          const t = el.firstChild; const i = t.textContent.indexOf('If');
          const r = document.createRange(); r.setStart(t, i); r.setEnd(t, i + 2);
          const q = r.getBoundingClientRect(); return { x: q.left + q.width / 2, y: q.top + q.height / 2 }; }""")
        page.mouse.click(b["x"], b["y"])
        page.wait_for_selector("[data-a=from]")
        page.click("[data-a=from]")
        page.wait_for_function("window.__spoken.at(-1).startsWith('\"If you')")
        page.click("#play")
        page.wait_for_timeout(1200)
        page.goto(base + "#/library")
        page.wait_for_selector(".book")
        page.click(".book")
        page.wait_for_selector(".s.cur")
        assert page.get_attribute(".s.cur", "data-p") == "3", page.get_attribute(".s.cur", "data-p")
        print(" - позиция чтения сохраняется")

        # 6) книги всех форматов
        page.goto(base + "#/library")
        page.wait_for_selector("#file", state="attached")
        for name in ("mini.epub", "mini.fb2", "mini.txt", "mini.pdf"):
            page.set_input_files("#file", os.path.join(FIX, name))
            page.wait_for_selector(f"text=Добавлено", timeout=15000)
            page.wait_for_timeout(400)
        page.wait_for_function("document.querySelectorAll('.book').length >= 5")
        titles = page.locator(".book .title").all_inner_texts()
        page.screenshot(path=os.path.join(SHOTS, "4_library_books.png"))
        print(" - книги:", titles)
        texts = page.evaluate("""async () => {
          const { db } = window.__echoreader; const out = {};
          for (const b of await db.listBooks()) out[b.format + ':' + b.title] = { author: b.author, paras: (await db.getBookText(b.id)).paras };
          return out; }""")
        ep = texts["EPUB:Tiny Epub"]
        assert ep["author"] == "Jane Doe" and ep["paras"][0] == {"s": ["Chapter One"], "h": 1}, ep
        assert ep["paras"][1]["s"] == ["Mr. Smith opened the door.", "It was raining!"], ep["paras"][1]
        assert ep["paras"][2]["s"] == ['She said, "Wait for me."', "Then she left."], ep["paras"][2]
        fb = texts["FB2:Fb Book"]
        assert fb["author"] == "Ivan Petrov" and fb["paras"][0]["h"] == 1 and "Note text" not in json.dumps(fb), fb
        assert any("Привет" in s for p in fb["paras"] for s in p["s"]), fb
        tx = texts["TXT:mini"]
        assert tx["paras"][1]["s"][0] == "The first line of a plain text book.", tx["paras"]
        pdf = texts["PDF:mini"]
        assert len(pdf["paras"]) == 2 and pdf["paras"][0]["s"][-1] == "The paragraph ends now.", pdf["paras"]
        print(" - EPUB, FB2 (cp1251), TXT, PDF разобраны правильно")

        # 7) словарь и экспорт TSV
        page.click("a[data-tab=vocab]")
        page.wait_for_selector(".vitem")
        assert "storm" in page.inner_text(".vitem .term")
        assert "Nobody in the village" in page.inner_text(".vitem .vctx")
        page.screenshot(path=os.path.join(SHOTS, "5_vocab.png"))
        with page.expect_download() as dl:
            page.click("#export")
        tsv = open(dl.value.path(), encoding="utf-8").read()
        cols = tsv.strip().split("\t")
        assert cols[0] == "storm" and cols[1].startswith("буря") and cols[3].startswith("Никто"), cols
        print(" - словарь и экспорт TSV:", cols[:2])

        # 8) настройки: тема и размер шрифта применяются
        page.click("a[data-tab=settings]")
        page.wait_for_selector("text=Озвучка")
        page.click("[data-seg=theme] button[data-v=sepia]")
        assert page.evaluate("document.documentElement.dataset.theme") == "sepia"
        page.screenshot(path=os.path.join(SHOTS, "6_settings.png"), full_page=True)
        page.click("[data-seg=theme] button[data-v=dark]")
        print(" - настройки работают")

        # 8б) Supertonic уронил вкладку (нехватка памяти на iPhone) → при следующем запуске голоса iPhone, без белого экрана
        page.evaluate("""() => { const s = JSON.parse(localStorage.getItem('er.settings') || '{}'); s.engine = 'supertonic';
          localStorage.setItem('er.settings', JSON.stringify(s)); localStorage.setItem('er.stLoading', String(Date.now())); }""")
        page.reload()
        page.wait_for_selector("text=не поместился в память")
        assert page.evaluate("JSON.parse(localStorage.getItem('er.settings')).engine") == "system"
        assert page.evaluate("localStorage.getItem('er.stLoading')") is None
        page.click("[data-seg=engine] button[data-v=supertonic]")
        page.wait_for_selector("text=Прошлая загрузка не поместилась")
        page.click("[data-seg=engine] button[data-v=system]")
        print(" - после падения Supertonic: голоса iPhone и понятная подсказка")

        # 8б2) упало в многопоточном режиме → дальше один поток, Supertonic не блокируется
        page.evaluate("() => { localStorage.removeItem('er.stCrashed'); localStorage.removeItem('er.noThreads'); localStorage.setItem('er.stLoading', Date.now() + ':4'); }")
        page.goto(base + "#/library")
        page.reload()
        page.wait_for_selector("a[data-tab=settings]")
        assert page.evaluate("localStorage.getItem('er.noThreads')") == "1"
        assert page.evaluate("localStorage.getItem('er.stCrashed')") is None
        assert page.evaluate("localStorage.getItem('er.stLoading')") is None

        # 8б3) отладочные настройки спрятаны в свёрнутый раздел «Для отладки»
        page.click("a[data-tab=settings]")
        page.wait_for_selector("#debug-box", state="attached")
        assert page.evaluate("document.querySelector('#debug-box').open") is False
        assert page.is_visible("#mt-run") is False
        assert page.evaluate("!!document.querySelector('#debug-box #st-log-box') && !!document.querySelector('#debug-box [data-seg=stDevice]')")
        page.click("#debug-box summary")
        page.wait_for_selector("text=многопоточность отключена после сбоя")
        page.screenshot(path=os.path.join(SHOTS, "6b_debug.png"), full_page=True)
        page.click("#threads-reset")
        page.wait_for_timeout(1000)
        assert page.evaluate("localStorage.getItem('er.noThreads')") is None
        page.evaluate("localStorage.removeItem('er.debugOpen')")
        print(" - сбой в многопоточном режиме: дальше один поток; отладка спрятана")

        # 8в) удаление скачанного голоса: только кэш модели, книги остаются
        page.evaluate("""async () => { const c = await caches.open('er-models');
          await c.put('https://huggingface.co/x/vector_estimator.onnx', new Response(new Uint8Array(3 * 1048576), { headers: { 'content-length': String(3 * 1048576) } })); }""")
        page.reload()
        page.wait_for_selector("#st-cache-row:not([hidden])")
        assert "3 МБ" in page.inner_text("#st-cache"), page.inner_text("#st-cache")
        n_books_before = page.evaluate("async () => (await window.__echoreader.db.listBooks()).length")
        page.click("#st-del")
        page.click("[data-a=del]")
        page.wait_for_selector("text=Голос Supertonic удалён")
        assert page.evaluate("caches.has('er-models')") is False
        assert page.evaluate("async () => (await window.__echoreader.db.listBooks()).length") == n_books_before
        print(" - удаление голоса Supertonic: место освобождено, книги на месте")

        # 9) удаление книги
        page.click("a[data-tab=library]")
        page.wait_for_selector(".book")
        n_books = page.locator(".book").count()
        page.locator("[data-del]").first.click()
        page.click("[data-a=del]")
        page.wait_for_function(f"document.querySelectorAll('.book').length === {n_books - 1}")
        print(" - удаление книги")

        bad = [e for e in errors if "favicon" not in e and "sw.js" not in e]
        assert not bad, bad
        browser.close()
    httpd.shutdown()
    print("E2E OK")


if __name__ == "__main__":
    main()

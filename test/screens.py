"""Use the app in a headless browser, at phone and computer sizes, and check what each tap does. Usage: screens.py [case ...]"""
import functools
import http.server
import json
import re
import sys
import threading
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).parent.parent
FIT = """() => [...document.querySelectorAll("body *")].filter(e => { const r = e.getBoundingClientRect();
  return r.width && !e.closest(".hidden, svg") && (r.right > innerWidth + 1 || r.left < -1) }).map(e => e.className || e.tagName)"""
# The shared type file has a class that turns text into capitals, and a class here once had the same name.
SHOUTED = """() => [...document.querySelectorAll("body *")].filter(e => getComputedStyle(e).textTransform !== "none").map(e => e.className || e.tagName)"""
COVERED = """() => { scrollTo(0, 1e6); const last = [...document.querySelectorAll("#page > *:not(form), #page form > *:not(.foot)")].filter(e => !e.matches(".foot")).at(-1);
  const under = [...document.querySelectorAll("#bar, .foot")].filter(e => getComputedStyle(e).position === "fixed").map(e => e.getBoundingClientRect()).filter(r => r.width).map(r => r.top);
  return last.getBoundingClientRect().bottom <= Math.min(innerHeight, ...under) }"""


# A row's last part touches the right edge; the room of an absent button is kept only beside rows that have one.
LOOSE = """() => { const seen = e => e.getBoundingClientRect().width > 0, blank = e => !e.innerText?.trim() && !e.matches("svg, input, button") && !e.querySelector("svg, input, button");
  return [...document.querySelectorAll("#page :is(.card, .panel)")].flatMap(box => { const rows = [...box.querySelectorAll(".row")].filter(seen).map(row => [row, [...row.children].filter(seen).at(-1)]);
    const short = ([row, last]) => row.getBoundingClientRect().right - parseFloat(getComputedStyle(row).paddingRight) - last.getBoundingClientRect().right > 1;
    return rows.filter(([row, last]) => short([row, last]) || rows.every(([, end]) => blank(end))).map(([row]) => row.innerText); }) }"""


LETTERS = """() => [...document.querySelectorAll("#page svg text")].filter(e => e.getBoundingClientRect().width).map(e => parseFloat(getComputedStyle(e).fontSize) * e.getScreenCTM().a)
  .filter(size => Math.abs(size - 12) > .3)"""


def make_key(number):
    base = f"35260100000000000191650010000000{number:011d}"
    total = sum(int(digit) * (2 + i % 8) for i, digit in enumerate(reversed(base)))
    return base + str(0 if total % 11 < 2 else 11 - total % 11)


# What the fake camera shows, and what "Foto ou arquivo" picks: the QR Code of KEY, tilted, on a table.
# A single JPEG, named .mjpeg because the browser opens no other name as a camera.
PICTURE = ROOT / "test" / "receipt.mjpeg"
KEY, OTHER_KEY = make_key(1100000001), make_key(2200000002)
NO_CAMERA = "navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('', 'NotAllowedError'); }"
SLOW_CAMERA = "navigator.mediaDevices.getUserMedia = () => new Promise(() => {})"
WORKER = "https://worker.test/receipt"


class Quiet(http.server.SimpleHTTPRequestHandler):
    def translate_path(self, path):
        """The tests never reach the real house: firebase.js is always a stand-in."""
        return str(ROOT / "scripts" / "no-firebase.js") if path.split("?")[0] == "/src/firebase.js" else super().translate_path(path)

    def log_message(self, *args):
        pass


def month_total(page):
    return int(re.sub(r"\D", "", page.locator(".big").inner_text()))


def tab(page, name):
    page.locator("#bar").get_by_role("link", name=name).click()


def add(page, name):
    page.get_by_role("button", name="Adicionar").click()
    page.locator("#add").get_by_role("button", name=name).click()


def section(page, title):
    return page.locator("section", has=page.get_by_role("heading", name=title, exact=True))


def choose_category(page, name):
    page.get_by_label("Categoria", exact=True).filter(visible=True).click()
    page.get_by_role("option", name=name).click()


def inside(page, locator):
    box, size = locator.bounding_box(), page.viewport_size
    return box["x"] >= 0 and box["y"] >= 0 and box["x"] + box["width"] <= size["width"] and box["y"] + box["height"] <= size["height"]


def check_fit(width, height, page, url):
    page.set_viewport_size({"width": width, "height": height})
    page.add_init_script(SLOW_CAMERA)
    page.goto(f"{url}#chave")
    page.keyboard.type(KEY)
    page.get_by_role("button", name="Ler nota").click()
    expect(page.get_by_role("button", name="Salvar R$")).to_be_visible()
    page.evaluate("""key => { const notes = JSON.parse(localStorage.getItem("moonlight-financas:notes"));
      localStorage.setItem("moonlight-financas:notes", JSON.stringify([...notes, { key, readAt: "2026-01-15T21:42:00Z", status: "refused", error: "rejected", detail: "QR Code inválido ou nota inexistente na base de dados" }])); }""", OTHER_KEY)
    for name in ("inicio", "compras", "estoque", "ler", f"ler/{OTHER_KEY}", "chave", f"nota/{KEY}", "gasto", "tetos", "ajustes", "lista", "contas", "saldo", "cartoes", "caixinhas", "relatorios", "conta", "conta/rent", "entrada", "meta/trip", "compra/visit-9", "item/coffee", "item/rice"):
        page.goto(f"{url}#{name}")
        page.reload()
        assert page.evaluate(FIT) == [], (width, name, page.evaluate(FIT))
        assert page.evaluate(SHOUTED) == [], (width, name, page.evaluate(SHOUTED))
        assert page.evaluate(COVERED), (width, name, "content ends under the bottom bar")
        assert page.evaluate(LOOSE) == [], (width, name, "ends before the right edge", page.evaluate(LOOSE))
        assert page.evaluate(LETTERS) == [], (width, name, "a chart's letters are not 12 px", page.evaluate(LETTERS))
        if name.startswith("ler"):
            for control in shown(page.locator("#page").get_by_role("button")).all():
                assert inside(page, control), (width, name, control.inner_text(), "is cut")


def shown(locator):
    return locator.filter(visible=True)


def case_home(page, url):
    expect(shown(page.locator(".limits .cap"))).to_have_count(3)
    expect(shown(section(page, "Últimas compras").locator(".row"))).to_have_count(3)
    expect(shown(page.get_by_role("img", name="Gasto acumulado"))).to_have_count(1)
    expect(page.get_by_role("heading", name="Para comprar")).to_be_hidden()
    expect(page.locator("#side")).to_be_hidden()
    assert page.locator("#bar > *").all_inner_texts() == ["Início", "Gastos", "Adicionar", "Dinheiro", "Casa"]
    expect(page.locator("#bar .go")).to_have_css("color", "rgb(13, 14, 23)")
    page.locator("a.limits").click()
    expect(page.locator("h1")).to_have_text("Tetos")


def case_tabs(page, url):
    tab(page, "Casa")
    tabs = page.locator(".tabs")
    expect(tabs.locator("[aria-current=page]")).to_have_text("Estoque")
    tabs.get_by_role("link", name="Lista").click()
    expect(page.locator("#list-total")).to_be_visible()
    expect(tabs.locator("[aria-current=page]")).to_have_text("Lista")
    expect(page.locator("#bar [aria-current=page]")).to_have_text("Casa")
    for width in (320, 360, 389, 390):
        page.set_viewport_size({"width": width, "height": 640})
        for name in ("Gastos", "Dinheiro", "Casa"):
            tab(page, name)
            expect(tabs.locator("a > svg")).to_have_count(tabs.locator("a").count())
            assert tabs.evaluate("e => e.scrollWidth <= e.clientWidth"), (width, name, "a tab is cut")
            assert tabs.locator("[aria-current]").evaluate("e => getComputedStyle(e).backgroundColor") == "rgb(37, 42, 66)"
    page.set_viewport_size({"width": 1280, "height": 800})
    expect(tabs).to_be_hidden()


def case_slide(page, url):
    """A finger sliding sideways changes the tab, and one that scrolls, starts at the edge or moves a little does not."""
    phone = page.context.new_cdp_session(page)
    phone.send("Emulation.setTouchEmulationEnabled", {"enabled": True})
    now = page.locator(".tabs [aria-current=page]")

    def drag(x, across, y=600, down=0):
        phone.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [{"x": x, "y": y}]})
        for step in range(1, 9):
            phone.send("Input.dispatchTouchEvent", {"type": "touchMove", "touchPoints": [{"x": x + across * step / 8, "y": y + down * step / 8}]})

    def release():
        phone.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
        expect(page.locator(".beside")).to_have_count(0)

    def slide(x, across, y=600, down=0):
        drag(x, across, y, down)
        release()

    def left(selector):
        return page.locator(selector).evaluate("e => e.getBoundingClientRect().left")

    tab(page, "Casa")
    content = "#page > :not(.tabs, h1) >> nth=0"
    before = left(content)
    drag(300, -120)
    beside = page.locator(".beside")
    expect(beside.locator(".tabs [aria-current]")).to_have_text("Lista")
    moved = left(content)
    assert abs(moved - before + 120) < 2 and abs(left(".beside") - 270) < 2, "the page and the one beside it must follow the finger"
    page.wait_for_timeout(150)
    release()
    expect(now).to_have_text("Estoque")
    assert left(content) == before, "a short drag goes back"
    slide(300, -200)
    expect(now).to_have_text("Lista")
    slide(300, -200)
    expect(now).to_have_text("Lista")
    slide(80, 200)
    expect(now).to_have_text("Estoque")
    for x, across, down in ((300, -40, 0), (300, -90, -200), (385, -200, 0)):
        slide(x, across, down=down)
        page.wait_for_timeout(100)
        expect(now).to_have_text("Estoque")
    tab(page, "Dinheiro")
    expect(now).to_have_text("Saldo")
    for name in ("Contas", "Cartões", "Guardado"):
        slide(300, -200)
        expect(now).to_have_text(name)
    tab(page, "Gastos")
    for name in ("Tetos", "Relatórios"):
        slide(300, -200)
        expect(now).to_have_text(name)
    tab(page, "Início")
    slide(300, -200)
    expect(page.locator("#bar [aria-current=page]")).to_have_text("Início")


def case_desktop(page, url):
    page.set_viewport_size({"width": 1440, "height": 900})
    expect(page.locator("#bar")).to_be_hidden()
    expect(shown(page.locator(".limits .cap"))).to_have_count(4)
    expect(shown(section(page, "Últimas compras").locator(".row"))).to_have_count(6)
    shopping = section(page, "Para comprar")
    chart, side, listed = (box.bounding_box() for box in (shown(page.locator(".chart")), page.locator("#side"), shopping))
    assert side["x"] + side["width"] <= chart["x"] and chart["x"] + chart["width"] <= listed["x"], "menu, chart and lists must sit side by side"
    shopping.get_by_role("button", name="Comprei: Sabão em pó").click()
    expect(shopping).not_to_contain_text("Sabão em pó")
    menu = page.locator("#side")
    for name in ("Compras", "Tetos", "Relatórios", "Saldo", "Contas", "Cartões", "Guardado", "Estoque", "Lista de compras", "Ajustes"):
        menu.get_by_role("link", name=name, exact=True).click()
        expect(page.locator("h1")).to_have_text(name)
        expect(menu.locator("[aria-current=page]")).to_have_text(name)
    menu.get_by_role("button", name="Adicionar").click()
    page.locator("#add").get_by_role("button", name="Lançar gasto").click()
    expect(page.get_by_label("Valor em reais")).to_be_focused()


def case_tablet(page, url):
    page.set_viewport_size({"width": 820, "height": 1180})
    box = lambda locator: locator.bounding_box()
    chart, limits, due, buy, latest = (box(shown(page.locator(name))) for name in (".overview", ".limits", ".due", ".panel.wide", ".latest"))
    assert (chart["x"], chart["width"]) == (48, 724), chart
    assert due["x"] == limits["x"] == 48 and buy["x"] == latest["x"] == 422, "two columns under the chart"
    assert due["y"] == buy["y"] >= chart["y"] + chart["height"] and limits["y"] == latest["y"], "the panels share their rows"
    expect(shown(page.locator(".limits .cap"))).to_have_count(4)
    expect(shown(page.get_by_role("img", name="Gasto acumulado"))).to_have_count(1)
    expect(page.locator("#side")).to_be_hidden()
    assert box(page.locator("#bar"))["width"] == 432
    page.goto(f"{url}#gasto")
    expect(page.locator(".foot")).to_have_css("position", "static")
    page.goto(f"{url}#ajustes")
    page.get_by_role("switch").check()
    page.goto(f"{url}#inicio")
    assert box(page.locator(".sky"))["width"] == 724
    page.set_viewport_size({"width": 640, "height": 960})
    assert box(page.locator(".due"))["width"] == 544, "too narrow for two columns"


def case_more(page, url):
    for month in ("08", "06", "04", "02"):
        page.goto(f"{url}#gasto")
        page.get_by_label("Valor em reais").fill("10,00")
        page.get_by_label("Onde").fill(f"Loja {month}")
        page.locator("[data-typed=date]").fill(f"03/{month}/2025")
        page.keyboard.press("Tab")
        page.get_by_role("button", name="Salvar gasto").click()
        expect(page.locator("h1")).to_have_text("Início")
    tab(page, "Gastos")
    months, more = page.locator(".timeline"), page.get_by_role("button", name="Mostrar mais")
    expect(months).to_have_count(3)
    expect(page.locator("#toast")).to_be_empty(timeout=7000)
    more.click()
    expect(months).to_have_count(6)
    assert page.evaluate("document.activeElement === document.querySelectorAll('.timeline')[3].querySelector('a')"), "the focus goes to the first month that came"
    page.locator("#purchases a").last.click()
    page.get_by_role("button", name="Voltar").click()
    expect(months).to_have_count(6)
    while more.count():
        more.click()
    expect(page.locator("#purchases")).to_contain_text("Loja 02")


def set_cap(page, name, value):
    page.locator(f'[data-cap="{name}"]').click()
    expect(page.locator("#cap h2")).to_have_text(f"Teto de {name}")
    page.get_by_label("Teto do mês em reais").fill(value)
    page.get_by_role("button", name="Salvar teto").click()
    expect(page.locator("#cap")).to_be_hidden()


def case_moon(page, url):
    expect(page.locator(".sky")).to_have_count(0)
    page.get_by_role("link", name="Ajustes").click()
    page.get_by_role("switch", name="Lua no Início").check()
    page.goto(url)
    page.reload()
    expect(page.locator(".sky .moon")).to_be_visible()
    page.get_by_role("link", name="Ajustes").click()
    page.get_by_role("button", name="Voltar").click()
    expect(page.locator(".sky")).to_contain_text("ainda cabem no teto")
    expect(page.locator(".chart")).to_have_count(0)
    expect(shown(page.locator(".limits .cap"))).to_have_count(4)
    page.goto(f"{url}#tetos")
    names = ("Mercado", "Comidas e lanches", "Limpeza", "Higiene")
    for name in names:
        set_cap(page, name, "1")
    page.goto(f"{url}#inicio")
    expect(page.locator(".sky")).to_contain_text("acima do teto")
    page.goto(f"{url}#tetos")
    for name in names:
        set_cap(page, name, "")
    expect(page.locator(".usage")).to_have_count(0)
    page.goto(f"{url}#inicio")
    expect(page.locator(".limits")).to_contain_text("Definir tetos")
    expect(page.locator(".sky .moon")).to_be_visible()
    expect(page.locator(".sky")).to_contain_text("Gasto em")
    assert page.locator(".sky .moon path").get_attribute("d") == page.locator(".top .moon path").get_attribute("d")
    check_sizes(page)
    page.goto(f"{url}#ajustes")
    page.get_by_role("switch", name="Lua no Início").uncheck()
    page.goto(f"{url}#inicio")
    expect(shown(page.locator(".chart"))).to_have_count(1)


def case_receipt(page, url):
    before = month_total(page)
    add(page, "Ler nota")
    fresh = section(page, "Nomes novos nesta loja")
    expect(fresh.locator(".row")).to_have_count(2)
    fresh.get_by_role("button", name="Trocar: Salgadinho").click()
    page.locator("#product").get_by_label("Produto", exact=True).fill("Pão")
    choose_category(page, "Mercado")
    page.get_by_role("button", name="Trocar produto").click()
    expect(fresh).to_contain_text("SALG ASSADO, Mercado")
    page.get_by_role("button", name="Salvar R$ 180,00").click()
    expect(page.locator("#toast")).to_contain_text("Compra salva")
    assert abs(month_total(page) - before - 180) <= 1
    tab(page, "Casa")
    expect(section(page, "Tem em casa")).to_contain_text("Pão")
    expect(page.locator("main")).not_to_contain_text("Lâmpada")
    add(page, "Ler nota")
    expect(page.locator("#toast")).to_contain_text("já estava salva")
    assert abs(month_total(page) - before - 180) <= 1, "the same receipt counted twice"
    page.goto(f"{url}#chave")
    page.keyboard.type(OTHER_KEY)
    page.get_by_role("button", name="Ler nota").click()
    expect(page.get_by_role("button", name="Salvar R$")).to_be_visible()
    expect(section(page, "Nomes novos nesta loja")).to_have_count(0)
    page.get_by_role("button", name="Pão").click()
    expect(page.locator("#product").get_by_label("Produto", exact=True)).to_have_value("Pão")


def case_installments(page, url):
    """A note paid by credit card in three times takes one part from this month's balance and one from the next."""
    page.goto(f"{url}#saldo")
    before = reais(page.locator(".closing b"))
    expect(page.get_by_role("link", name="Parcelas")).to_have_count(0)
    add(page, "Ler nota")
    risen = page.locator("#page .row", has=page.locator(".up"))
    expect(risen).to_have_count(2)
    expect(risen.first).to_contain_text("Subiu, era R$")
    count = page.locator("#installments")
    expect(count).to_have_value("1 vez")
    payment = section(page, "Pagamento")
    expect(payment.get_by_role("button", name="Diminuir")).to_be_disabled()
    payment.get_by_role("button", name="Aumentar").click()
    expect(count).to_have_value("2 vezes")
    count.click()
    page.keyboard.type("48")
    page.keyboard.press("Tab")
    expect(count).to_have_value("48 vezes")
    assert count.evaluate("input => input.scrollWidth <= input.clientWidth"), "the longest count is cut"
    count.fill("3")
    count.blur()
    page.locator("#page .row", has_text="Café").click()
    choose_category(page, "Comidas e lanches")
    page.get_by_role("button", name="Trocar produto").click()
    expect(count).to_have_value("3 vezes")
    page.get_by_role("button", name="Salvar R$ 180,00").click()
    page.goto(f"{url}#saldo")
    parts = page.get_by_role("link", name="Parcelas")
    expect(parts).to_contain_text("− 60,00")
    expect(parts).to_contain_text("R$ 60 também em")
    assert abs(before - 60 - reais(page.locator(".closing b"))) <= 1


def enter(page, url):
    with_login(page, url)
    sign_in(page, "ana")
    page.get_by_label("Senha da casa").fill(HOUSE)
    page.get_by_role("button", name="Criar senha").click()


def sefaz_page(key=KEY):
    item = {"name": "CAFE 500G", "code": "101", "quantity": 2, "unit": "UN", "unitPrice": 18.9, "totalCents": 3780}
    return {"key": key, "store": {"name": "Bom Preço", "cnpj": "00.000.000/0001-91"}, "issuedAt": "2026-01-15T21:30:28-03:00", "canceled": False,
            "items": [item], "totalCents": 3780, "discountCents": 0, "payments": []}


def answer(page, body):
    def fulfill(route):
        headers = {"Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "Authorization"}
        route.fulfill(headers=headers) if route.request.method == "OPTIONS" else route.fulfill(json=body, headers=headers)
    page.route(WORKER, fulfill)


def case_note_waits(page, url):
    page.route(WORKER, lambda route: route.abort("aborted"))
    enter(page, url)
    add(page, "Ler nota")
    expect(page.locator("#toast")).to_contain_text("Nota guardada até a internet voltar")
    notes = section(page, "Notas para conferir")
    expect(notes.locator(".row")).to_contain_text("Nota de hoje")
    expect(notes.locator(".row")).to_contain_text("Esperando internet")
    # Opening asks again by itself, and a note is never asked twice at once.
    with page.expect_event("requestfailed"):
        page.reload()
    expect(notes.locator(".row")).to_contain_text("Esperando internet")
    answer(page, sefaz_page())
    with page.expect_request(lambda request: request.url == WORKER and request.method == "POST") as asked:
        page.evaluate("dispatchEvent(new Event('online'))")
    assert asked.value.headers["authorization"] == "Bearer token-ana"
    notes.get_by_role("button", name="Conferir: Bom Preço").click()
    page.get_by_role("button", name="Salvar R$ 37,80").click()
    expect(page.locator("#toast")).to_contain_text("Compra salva")
    expect(notes).to_have_count(0)


def case_note_asking(page, url):
    held = []
    page.route(WORKER, lambda route: held.append(route))
    enter(page, url)
    add(page, "Ler nota")
    expect(page.get_by_role("status").filter(has_text="Buscando os itens na Sefaz").filter(visible=True)).to_be_visible()
    expect(page.locator(".scan canvas")).to_be_visible()
    expect(page.locator(".finder .dots")).to_be_visible()
    expect(page.locator(".ways")).to_have_count(0)
    assert page.locator(".scan canvas").evaluate("e => e.width") > 0
    page.get_by_role("button", name="Fechar").click()
    expect(section(page, "Notas para conferir")).to_contain_text("Buscando os itens")
    for route in held:
        route.abort("aborted")


def case_note_refused(page, url):
    answer(page, {**sefaz_page(), "canceled": True})
    enter(page, url)
    add(page, "Ler nota")
    said = shown(page.get_by_text("Esta nota foi cancelada"))
    expect(said).to_be_visible()
    expect(page.locator(".scan canvas")).to_have_count(0)
    expect(shown(page.get_by_role("button", name="Tentar de novo"))).to_have_count(0)
    page.get_by_role("button", name="Fechar").click()
    notes = section(page, "Notas para conferir")
    expect(notes).to_have_count(0)
    page.get_by_role("button", name="Desfazer").click()
    expect(notes).to_contain_text("Esta nota foi cancelada")


def case_note_asked_again(page, url):
    """The refusal answers with an error status, which the page's error list would count."""
    page.add_init_script("""const send = fetch; window.fetch = (at, wish) => String(at).startsWith("https://worker.test")
      ? Promise.resolve(new Response(JSON.stringify(window.sefaz ?? { error: "rejected" }), { status: window.sefaz ? 200 : 422 })) : send(at, wish);""")
    enter(page, url)
    add(page, "Ler nota")
    expect(shown(page.get_by_text("A Sefaz recusou a nota"))).to_be_visible()
    page.evaluate("note => { window.sefaz = note; }", sefaz_page())
    shown(page.get_by_role("button", name="Tentar de novo")).click()
    expect(page.get_by_role("button", name="Salvar R$ 37,80")).to_be_visible()


def case_no_camera(page, url):
    page.add_init_script(NO_CAMERA)
    page.reload()
    add(page, "Ler nota")
    expect(shown(page.get_by_text("Câmera bloqueada"))).to_be_visible()
    page.evaluate(f"void ({SLOW_CAMERA})")
    shown(page.get_by_role("button", name="Tentar de novo")).click()
    expect(shown(page.get_by_text("Nota, boleto ou Pix"))).to_be_visible()
    page.get_by_role("button", name="Digitar chave").click()
    groups, read = page.locator(".groups .field"), page.get_by_role("button", name="Ler nota", exact=True)
    expect(groups.first).to_be_focused()
    wrong = KEY[:-1] + str((int(KEY[-1]) + 1) % 10)
    page.keyboard.type(wrong)
    assert groups.evaluate_all("all => all.map(e => e.value).join('')") == wrong
    read.click()
    expect(page.get_by_role("alert")).to_have_text("Algum número não confere")
    groups.last.fill("")
    expect(page.get_by_role("alert")).to_have_count(0)
    expect(read).to_be_disabled()
    groups.last.press("Backspace")
    expect(groups.nth(9)).to_be_focused()
    page.evaluate("""text => { const clipboardData = new DataTransfer(); clipboardData.setData("text", text);
      document.activeElement.dispatchEvent(new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true })); }""", f"https://www.nfce.fazenda.sp.gov.br/qrcode?p={KEY}|2|1|1|ABC")
    read.click()
    expect(page.get_by_role("button", name="Salvar R$")).to_be_visible()


def case_photo(page, url):
    page.add_init_script(SLOW_CAMERA)
    page.reload()
    add(page, "Ler nota")
    with page.expect_file_chooser() as chooser:
        shown(page.get_by_role("button", name="Foto ou arquivo")).click()
    chooser.value.set_files({"name": "x.jpg", "mimeType": "image/jpeg", "buffer": b"not an image"})
    expect(page.locator("#toast")).to_contain_text("Não deu para abrir a imagem")
    with page.expect_file_chooser() as chooser:
        shown(page.get_by_role("button", name="Foto ou arquivo")).click()
    chooser.value.set_files({"name": "nota.jpg", "mimeType": "image/jpeg", "buffer": PICTURE.read_bytes()})
    expect(page.get_by_role("button", name="Salvar R$")).to_be_visible(timeout=10000)
    page.get_by_role("button", name="Voltar").click()
    page.goto(f"{url}#inicio")
    expect(section(page, "Notas para conferir")).to_contain_text("Conferir")


ONLINE_KEY = "42261200000000000191550010000012341000056782"


def case_photo_of_invoice(page, url):
    """The same invented invoice large enough for its barcode, and so small that only the printed digits can be read."""
    page.add_init_script(SLOW_CAMERA)
    page.reload()
    add(page, "Ler nota")
    read = """async at => { const { readPicture } = await import("/src/key-photo.js"); const { findCode } = await import("/src/scan.js");
      const blob = await (await fetch(at)).blob(); return [await findCode(await createImageBitmap(blob)), await readPicture(blob)].map(code => code?.key ?? null); }"""
    assert page.evaluate(read, f"{url}test/invoice-barcode.png") == [ONLINE_KEY, ONLINE_KEY]
    assert page.evaluate(read, f"{url}test/invoice-digits.png") == [None, ONLINE_KEY]
    for name in ("invoice-barcode.png", "invoice-digits.png"):
        page.goto(f"{url}#ler")
        send(page, name, (ROOT / "test" / name).read_bytes(), "image/png")
        expect(page.get_by_role("heading", name="Compra online")).to_be_visible(timeout=20000)
        assert ONLINE_KEY in page.url


def case_note_without_items(page, url):
    """The camera reads the barcode of an online purchase: its value is saved now, and the file brings the items later."""
    page.add_init_script(show_code(ONLINE_KEY))
    page.reload()
    before = month_total(page)
    add(page, "Ler nota")
    expect(page.get_by_role("heading", name="Compra online")).to_be_visible()
    expect(page.locator("#page .row").first).to_contain_text("Tem o PDF ou o XML?")
    for width, height in SIZES:
        page.set_viewport_size({"width": width, "height": height})
        assert page.evaluate(FIT) == [] and page.evaluate(LOOSE) == [], (width, page.evaluate(FIT), page.evaluate(LOOSE))
    page.set_viewport_size({"width": 390, "height": 844})
    page.get_by_label("Onde").fill("Minha loja")
    page.locator("#category-choice").click()
    page.get_by_role("option", name="Eletrônicos").click()
    page.get_by_label("Valor em reais").fill("1.700,00")
    page.get_by_role("button", name="Salvar gasto").click()
    expect(page.locator("#toast")).to_contain_text("Gasto salvo")
    add(page, "Ler nota")
    missing = page.locator("#page .row", has_text="Faltam os itens")
    expect(missing).to_be_visible()
    expect(page.get_by_role("heading", name="Minha loja")).to_be_visible()
    with page.expect_file_chooser() as chooser:
        missing.get_by_role("button").click()
    today = page.evaluate("new Date().toLocaleDateString('sv')")
    chooser.value.set_files({"name": "nota.xml", "mimeType": "text/xml", "buffer": INVOICE.read_bytes().replace(b"2026-12-10T", f"{today}T".encode())})
    page.get_by_role("button", name="Salvar R$ 1.704,89").click()
    expect(page.locator("#toast")).to_contain_text("Compra salva")
    assert abs(month_total(page) - before - 1705) <= 1, "the note was counted twice"
    section(page, "Últimas compras").get_by_role("link", name="LOJA EXEMPLO").click()
    expect(page.locator("#page")).to_contain_text("Memória RAM")
    expect(missing).to_have_count(0)


def show_code(text):
    """A code reader that sees this text in every picture."""
    return f"""globalThis.BarcodeDetector = class {{ static getSupportedFormats = async () => ["qr_code", "code_128", "itf", "ean_13", "ean_8"]; detect = async () => (globalThis.isGone ? [] : [{{ rawValue: "{text}" }}]); }};"""


POWER_BARS = "83670000001874500000000000000000000000000001"
BANK_LINE = "00190.00009 00000.000000 00000.123455 9 16920000015990"
PIX_CODE = "00020126580014br.gov.bcb.pix0136123e4567-e89b-12d3-a456-426614174000520400005303986540542.505802BR5912LOJA EXEMPLO6009SAO PAULO62140510PEDIDO0001630417A0"


def check_sizes(page):
    for width, height in SIZES:
        page.set_viewport_size({"width": width, "height": height})
        assert page.evaluate(FIT) == [] and page.evaluate(LOOSE) == [] and page.evaluate(COVERED), (width, page.evaluate(FIT), page.evaluate(LOOSE))
    page.set_viewport_size({"width": 390, "height": 844})


def case_boleto(page, url):
    """The camera reads a bank slip, and it becomes a known bill's value, a new bill or an expense."""
    page.add_init_script(show_code(POWER_BARS))
    page.reload()
    before = month_total(page)
    add(page, "Ler nota")
    title = page.get_by_role("heading", name="Boleto de R$ 187,45")
    expect(title).to_be_visible()
    bills = section(page, "É uma conta que você já tem?")
    expect(bills.locator(".row")).to_have_count(5)
    check_sizes(page)
    bills.get_by_role("button", name="Energia").click()
    expect(page.locator("#toast")).to_contain_text("Energia agora é R$ 187,45")
    power = page.locator("#page .row", has_text="Energia")
    expect(power).to_contain_text("187,45")
    page.get_by_role("button", name="Desfazer").click()
    expect(power).to_contain_text("187,40")
    page.goto(f"{url}#inicio")
    add(page, "Ler nota")
    page.get_by_role("button", name="Conta nova").click()
    expect(page.get_by_label("Valor em reais")).to_have_value("187,45")
    expect(page.get_by_label("Nome")).to_be_focused()
    page.keyboard.type("Luz da praia")
    page.get_by_role("button", name="Salvar").click()
    expect(page.locator("h1")).to_have_text("Contas")
    expect(page.locator("#page .row", has_text="Luz da praia")).to_contain_text("187,45")
    page.goto(f"{url}#inicio")
    add(page, "Ler nota")
    page.get_by_role("button", name="Já paguei, é um gasto").click()
    expect(page.get_by_text("Lido do boleto")).to_be_visible()
    expect(page.get_by_label("Onde")).to_have_value("")
    page.get_by_role("button", name="Salvar gasto").click()
    expect(page.locator("#toast")).to_contain_text("Gasto salvo: R$ 187,45")
    assert abs(month_total(page) - before - 187) <= 1
    page.goto(f"{url}#boleto")
    expect(page.locator("#bar")).to_be_visible()


def case_boleto_bars(page, url):
    """The real code reader, on the bars of a slip drawn as printers do, straight and tilted."""
    read = """async text => { const { findCode } = await import("/src/scan.js");
      const wide = ["00110", "10001", "01001", "11000", "00101", "10100", "01100", "00011", "10010", "01010"];
      const pairs = text.match(/../g).flatMap(([bar, gap]) => [...wide[bar]].flatMap((size, i) => [size, wide[gap][i]]));
      const sizes = [..."0000", ...pairs, ..."100"].map(size => size === "1" ? 9 : 3);
      const draw = angle => { const canvas = Object.assign(document.createElement("canvas"), { width: 1900, height: 700 }), pen = canvas.getContext("2d");
        pen.fillStyle = "#fff"; pen.fillRect(0, 0, 1900, 700); pen.translate(950, 350); pen.rotate(angle); pen.fillStyle = "#000";
        let x = -sizes.reduce((sum, size) => sum + size) / 2; sizes.forEach((size, i) => { if (i % 2 === 0) pen.fillRect(x, -90, size, 180); x += size; }); return canvas; };
      return [(await findCode(draw(0)))?.boleto?.cents, (await findCode(draw(.05)))?.boleto?.cents]; }"""
    for bars, cents in ((POWER_BARS, 18745), ("00199169200000159900000000000000000000012345", 15990)):
        assert page.evaluate(read, bars) == [cents, cents], bars


def case_boleto_typed(page, url):
    """A slip's typed line, pasted over the note's boxes on the phone and in the field on the computer."""
    page.add_init_script(SLOW_CAMERA)
    page.goto(f"{url}#chave")
    page.reload()
    page.evaluate("""text => { const clipboardData = new DataTransfer(); clipboardData.setData("text", text);
      document.activeElement.dispatchEvent(new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true })); }""", BANK_LINE)
    expect(page.get_by_role("heading", name="Boleto de R$ 159,90")).to_be_visible()
    page.set_viewport_size({"width": 1280, "height": 800})
    page.goto(f"{url}#ler")
    page.get_by_label("Código da nota, do boleto ou do Pix").fill(BANK_LINE)
    page.get_by_role("button", name="Ler código").click()
    expect(page.get_by_role("heading", name="Boleto de R$ 159,90")).to_be_visible()


def case_pix_code(page, url):
    page.add_init_script(show_code(PIX_CODE))
    page.reload()
    add(page, "Ler nota")
    expect(page.get_by_role("heading", name="Novo gasto")).to_be_visible()
    expect(page.get_by_label("Valor em reais")).to_have_value("42,50")
    expect(page.get_by_label("Onde")).to_have_value("LOJA EXEMPLO")
    expect(page.get_by_text("Lido do código do Pix")).to_be_visible()
    check_sizes(page)


def case_average(page, url):
    """Three past months of small expenses and a big one today bring the notice, whose lines never break."""
    for back, value in ((3, "10,00"), (2, "10,00"), (1, "10,00"), (0, "250,00")):
        page.goto(f"{url}#gasto")
        date = page.evaluate("back => { const day = new Date(); return new Date(day.getFullYear(), day.getMonth() - back, 1).toLocaleDateString('pt-BR'); }", back)
        page.evaluate("""async ([date, value]) => { const day = date.split("/").reverse().join("-"); const form = document.querySelector("#expense");
          form.elements.date.value = day; form.elements.category.value = "Lazer"; form.elements.store.value = "Cinema"; form.elements.value.value = value; }""", [date, value])
        page.locator("#expense .go").evaluate("button => { button.disabled = false; button.click(); }")
        expect(page.locator("#toast")).to_contain_text("Gasto salvo")
        if back == 3:
            expect(section(page, "Acima da média")).to_have_count(0)
    notice = section(page, "Acima da média").locator(".row", has_text="Lazer")
    expect(notice).to_contain_text("R$ 250 até hoje")
    expect(notice.locator(".badge")).to_have_text("R$ 240 a mais")
    for width, height in SIZES:
        page.set_viewport_size({"width": width, "height": height})
        assert page.evaluate(FIT) == [] and page.evaluate(LOOSE) == [], width
        lines = notice.locator("small").evaluate("e => Math.round(e.getBoundingClientRect().height / parseFloat(getComputedStyle(e).lineHeight))")
        assert lines == 2, (width, lines, "a line of the notice breaks")
    page.set_viewport_size({"width": 390, "height": 844})
    notice.click()
    expect(page.get_by_role("heading", name="Lazer")).to_be_visible()
    expect(page.locator("#page")).to_contain_text("R$ 240 acima da média de R$ 10")
    expect(section(page, "O que você gastou").locator(".row")).to_contain_text("Cinema")
    check_sizes(page)


OLD_NOTES = """Descrição,Qtd. Comercial,Unid. Comercial,Valor Unit.,Valor do Desconto,Valor Líquido do Item,NomeEmitente,DataEmissao
VELA 1UN,2.0,UN,3.0,0.0,6.0,LOJA EXEMPLO,2025-0{month}-12 19:55:24
"""


def case_old_notes(page, url):
    """Several files of the old extractor dropped at once on the computer."""
    page.set_viewport_size({"width": 1280, "height": 800})
    drop = """texts => { const data = new DataTransfer(); texts.forEach((text, i) => data.items.add(new File([text], `${i}.csv`, { type: "text/csv" })));
      document.querySelector(".drop").dispatchEvent(new DragEvent("drop", { dataTransfer: data, bubbles: true, cancelable: true })); }"""
    for said in ("2 compras antigas salvas", "Estas compras já estavam salvas"):
        page.goto(f"{url}#ler")
        page.evaluate(drop, [OLD_NOTES.format(month=2), OLD_NOTES.format(month=3)])
        expect(page.locator("#toast")).to_contain_text(said)
    page.goto(f"{url}#compras")
    page.get_by_label("Pesquisar loja ou item").fill("loja exemplo")
    expect(page.locator("#purchases a.stop")).to_have_count(2)


COFFEE_EAN = "7891000100103"


def case_market(page, url):
    """A visit to the shop: items from the list, by name and by code, corrected, undone and kept after a reload."""
    page.add_init_script(show_code(COFFEE_EAN))
    page.goto(f"{url}#lista")
    page.reload()
    page.get_by_role("button", name="Começar compra").click()
    total, sheet = page.locator("#page .hero .big"), page.locator("#take")
    expect(total).to_have_text("R$ 0,00")
    check_sizes(page)
    left = section(page, "Falta pegar").locator(".row")
    waiting = left.count()
    page.get_by_role("button", name="Pegar: Sabão em pó").click()
    expect(sheet.locator("h2")).to_have_text("Sabão em pó, 1,6 kg")
    expect(sheet).to_contain_text("Último preço: R$ 24,90 em Mercado")
    for width, height in SIZES:
        page.set_viewport_size({"width": width, "height": height})
        assert page.evaluate(FIT) == [], (width, page.evaluate(FIT))
        fields = page.evaluate("[...document.querySelectorAll('#take .row > .well')].map(e => [e.offsetLeft, e.offsetWidth])")
        assert len(fields) == 2 and fields[0] == fields[1] and fields[0][1] == 152, (width, fields)
    expect(sheet.get_by_label("Preço")).to_have_css("text-align", "left")
    page.set_viewport_size({"width": 390, "height": 844})
    sheet.get_by_label("Preço").fill("26,90")
    sheet.get_by_role("button", name="Aumentar").click()
    sheet.get_by_role("button", name="Pôr no carrinho, R$ 53,80").click()
    expect(total).to_have_text("R$ 53,80")
    expect(left).to_have_count(waiting - 1)
    page.get_by_role("button", name="Desfazer").click()
    expect(total).to_have_text("R$ 0,00")
    expect(left).to_have_count(waiting)
    page.get_by_label("Adicionar item").fill("Banana")
    page.keyboard.press("Enter")
    put = sheet.get_by_role("button", name="Pôr no carrinho")
    expect(put).to_be_disabled()
    sheet.get_by_label("Preço").fill("8,74")
    put.click()
    expect(total).to_have_text("R$ 8,74")
    page.get_by_role("button", name="Ler código").click()
    expect(sheet.locator("h2")).to_have_text("Produto novo")
    sheet.get_by_label("Produto").fill("Café")
    sheet.get_by_label("Preço").fill("18,90")
    put.click()
    expect(total).to_have_text("R$ 27,64")
    page.get_by_role("button", name="Ler código").click()
    expect(sheet.locator("h2")).to_have_text("Café, 500 g")
    expect(sheet.get_by_label("Preço")).to_have_value("18,90")
    put.click()
    inside = section(page, "No carrinho").locator(".row")
    expect(inside.last).to_contain_text("2 de R$ 18,90")
    inside.first.click()
    sheet.get_by_role("button", name="Tirar do carrinho").click()
    expect(total).to_have_text("R$ 37,80")
    page.reload()
    expect(total).to_have_text("R$ 37,80")
    page.get_by_role("button", name="Voltar").click()
    expect(page.get_by_role("button", name="Continuar compra")).to_be_visible()


def case_wrong_code(page, url):
    """A code that is not a product's shows a warning, which leaves once the code is out of sight."""
    page.add_init_script(show_code("https://exemplo.com.br"))
    page.goto(f"{url}#lista")
    page.reload()
    page.get_by_role("button", name="Começar compra").click()
    page.get_by_role("button", name="Ler código").click()
    said = page.locator(".said")
    expect(said).to_contain_text("Aponte para o código de barras do produto")
    expect(said).to_contain_text("O leitor de etiquetas não carregou")
    expect(said.locator(".warned")).to_contain_text("Este código não é de produto")
    expect(said).to_contain_text("Use o código da embalagem, de 8 ou 13 números")
    check_sizes(page)
    page.evaluate("globalThis.isGone = true")
    expect(said).to_contain_text("Aponte para o código de barras do produto")


def case_shelf_label(page, url):
    """The label on the shelf fills in the product and its price, which can be corrected before it goes to the cart."""
    page.add_init_script(show_code(COFFEE_EAN))
    worker = """postMessage({ ready: true });
      onmessage = ({ data: { id, image } }) => { const at = (text, y, height) => ({ text, x: image.width / 2, y: image.height * y, height, width: image.width / 2 });
        postMessage({ id, items: [at("CORTADOR UNHA MODELO", .3, 20), at("9,98", .5, 60), at("R$ 8,50 cada", .7, 16)] }); };"""
    page.context.route("**/src/label-worker.js", lambda route: route.fulfill(body=worker, content_type="text/javascript"))
    page.goto(f"{url}#lista")
    page.reload()
    page.get_by_role("button", name="Começar compra").click()
    page.get_by_role("button", name="Ler código").click()
    sheet = page.locator("#take")
    expect(sheet.locator("h2")).to_have_text("Produto novo")
    expect(sheet.get_by_label("Produto")).to_have_value("Cortador unha modelo")
    expect(sheet.get_by_label("Preço")).to_have_value("9,98")
    expect(sheet).to_contain_text("A etiqueta também mostra R$ 8,50")
    put = sheet.get_by_role("button", name="Pôr no carrinho, R$ 9,98")
    expect(put).to_be_focused()
    check_sizes(page)
    sheet.get_by_label("Produto").fill("Cortador de unha")
    put.click()
    expect(page.locator("#page .hero .big")).to_have_text("R$ 9,98")
    page.get_by_role("button", name="Ler código").click()
    expect(sheet.locator("h2")).to_have_text("Cortador de unha")
    expect(sheet.get_by_label("Produto")).to_be_hidden()
    expect(sheet).to_contain_text("Último preço: R$ 9,98")


def case_shelf_label_read(page, url):
    """The real reader, on a drawn label: it downloads, opens and finds the price and the name."""
    label = page.evaluate("""async (url) => {
      const [{ openLabelReader }, { readLabel }] = await Promise.all([import(`${url}src/shelf.js`), import(`${url}src/label.js`)]);
      const reader = openLabelReader();
      for (let i = 0; i < 300 && reader.state === "opening"; i++) await new Promise((done) => setTimeout(done, 100));
      const image = await createImageBitmap(await (await fetch(`${url}test/label.jpg`)).blob());
      const size = { width: image.width, height: image.height };
      return [reader.state, readLabel(await reader.read(image, 640), size)]; }""", url)
    assert label == ["ready", {"cents": 469, "others": [], "text": "ACUCAR REFINADO DOCE LAR 1KG", "byWeight": False}], label


def case_market_check(page, url):
    """The receipt of the shop just visited is compared with the cart before it is saved."""
    page.add_init_script(SLOW_CAMERA)
    page.evaluate("""() => { const day = new Date(Date.now() - 864e5).toLocaleDateString("sv"), line = (id, name, quantity, unitCents) => ({ id, name, productId: null, ean: null, quantity, unit: "un", unitCents, promo: null, addedAt: 1 });
      localStorage.setItem("moonlight-financas:cart", JSON.stringify({ date: day, before: null, lines: [line("a", "Café", 1, 1890), line("b", "Arroz", 1, 2690), line("c", "Leite integral", 12, 499), line("d", "Vela", 1, 300)] })); }""")
    page.goto(f"{url}#chave")
    page.reload()
    page.keyboard.type(KEY)
    page.get_by_role("button", name="Ler nota").click()
    expect(page.get_by_role("heading", name="Conferir o caixa")).to_be_visible()
    expect(page.locator("#page .big")).to_have_text("R$ 18,90")
    check_sizes(page)
    expect(section(page, "Reclamar").locator(".row")).to_contain_text("Passou 2 vezes, você pegou 1")
    expect(section(page, "Não passou").locator(".row")).to_contain_text("Vela")
    page.locator("#page .row", has_text="Certos").click()
    expect(section(page, "Nomes novos nesta loja")).to_be_visible()
    page.get_by_role("button", name="Voltar").click()
    page.get_by_role("button", name="Salvar compra, R$ 180,00").click()
    expect(page.locator("#toast")).to_contain_text("Compra salva")
    assert page.evaluate("localStorage.getItem('moonlight-financas:cart')") is None


def draw_text(page, text):
    paper = page.context.new_page()
    paper.set_content(f"<pre>{text}</pre>")
    data = paper.pdf()
    paper.close()
    return data


def case_pix_receipt(page, url):
    """The receipt's PDF fills the expense, and the same Pix sent again adds nothing."""
    page.add_init_script(SLOW_CAMERA)
    page.reload()
    before = month_total(page)
    today = page.evaluate("new Date().toLocaleDateString('pt-BR')")
    receipt = f"Comprovante de Pix\nValor: R$ 42,50\nData/hora: {today} - 11:32:07\nID/Transação: E18236120202612151432AbCdEf12345\nDESTINATÁRIO\nNome: Loja Exemplo\nCPF/CNPJ: ***.777.888-**\nPAGADOR\nNome: Pessoa Exemplo"
    add(page, "Ler nota")
    send(page, "agendado.pdf", draw_text(page, receipt.replace("Comprovante", "Agendamento")), "application/pdf")
    expect(page.locator("#toast")).to_contain_text("Este Pix está agendado", timeout=15000)
    send(page, "pix.pdf", draw_text(page, receipt), "application/pdf")
    expect(page.get_by_text("Lido do comprovante do Pix")).to_be_visible(timeout=15000)
    expect(page.get_by_label("Onde")).to_have_value("Loja Exemplo")
    expect(page.get_by_label("Valor em reais")).to_have_value("42,50")
    check_sizes(page)
    page.get_by_role("button", name="Salvar gasto").click()
    expect(page.locator("#toast")).to_contain_text("Gasto salvo: R$ 42,50")
    after = month_total(page)
    assert 42 <= after - before <= 43
    add(page, "Ler nota")
    send(page, "pix.pdf", draw_text(page, receipt), "application/pdf")
    expect(page.locator("#toast")).to_contain_text("Este Pix já estava salvo", timeout=15000)
    assert month_total(page) == after
    add(page, "Ler nota")
    send(page, "boleto.pdf", draw_text(page, f"Banco Exemplo 001-9 {BANK_LINE}"), "application/pdf")
    expect(page.get_by_role("heading", name="Boleto de R$ 159,90")).to_be_visible(timeout=15000)


def case_same_purchase(page, url):
    """A note of the value a Pix already paid asks whether both are one purchase, which can be undone and separated."""
    page.add_init_script(SLOW_CAMERA)
    page.reload()
    before = month_total(page)
    today = page.evaluate("new Date().toLocaleDateString('pt-BR')")
    receipt = f"Comprovante de Pix\nValor: R$ 180,00\nData/hora: {today} - 11:32:07\nID/Transação: E18236120202612151432AbCdEf12345\nDESTINATÁRIO\nNome: Aurora Alimentos"
    add(page, "Ler nota")
    send(page, "pix.pdf", draw_text(page, receipt), "application/pdf")
    page.get_by_role("button", name="Salvar gasto").click(timeout=15000)
    expect(page.locator("#toast")).to_contain_text("Gasto salvo: R$ 180,00")
    page.goto(f"{url}#chave")
    page.keyboard.type(KEY)
    page.get_by_role("button", name="Ler nota").click()
    page.get_by_role("button", name="Salvar R$ 180,00").click()
    expect(page.get_by_role("heading", name="Compra salva")).to_be_visible()
    rows = section(page, "É a mesma compra?").locator(".row")
    expect(rows).to_have_count(2)
    expect(rows.first).to_contain_text("Nota, ontem")
    expect(rows.last).to_contain_text("Aurora Alimentos")
    expect(rows.last).to_contain_text("Pix, hoje")
    check_sizes(page)
    page.get_by_role("button", name="É a mesma").click()
    expect(page.locator("#toast")).to_contain_text("Os dois contam como um gasto só")
    assert month_total(page) == before + 180
    page.get_by_role("button", name="Desfazer").click()
    assert month_total(page) == before + 360
    waiting = section(page, "Para conferir").locator(".row")
    expect(waiting).to_contain_text("Pode ser igual a um Pix")
    check_two_lines(page, waiting)
    waiting.get_by_role("button", name="Conferir").click()
    expect(page.get_by_role("heading", name="Para decidir")).to_be_visible()
    page.get_by_role("button", name="Voltar").click()
    waiting.get_by_role("button", name="Conferir").click()
    page.get_by_role("button", name="É a mesma").click()
    expect(page.locator("#bar")).to_be_visible()
    expect(waiting).to_have_count(0)
    page.goto(f"{url}#compra/{KEY}")
    paid = page.locator("#page .row", has_text="Pago por Pix")
    expect(paid).to_contain_text("Hoje")
    check_sizes(page)
    paid.get_by_role("button", name="Separar").click()
    expect(page.locator("#toast")).to_contain_text("Agora são dois gastos")
    expect(paid).to_have_count(0)
    page.get_by_role("button", name="Desfazer").click()
    expect(paid).to_have_count(1)
    paid.get_by_role("button", name="Separar").click()
    expect(paid).to_have_count(0)
    page.goto(f"{url}#inicio")
    assert month_total(page) == before + 360


def check_two_lines(page, row):
    for width, height in SIZES:
        page.set_viewport_size({"width": width, "height": height})
        assert page.evaluate(FIT) == [] and page.evaluate(LOOSE) == [], width
        lines = row.locator("small").evaluate("e => Math.round(e.getBoundingClientRect().height / parseFloat(getComputedStyle(e).lineHeight))")
        assert lines == 1, (width, lines, "the explanation breaks")
    page.set_viewport_size({"width": 390, "height": 844})


def case_pix_for_bill(page, url):
    """A Pix of a bill already marked as paid counts only in the bill once the question is answered."""
    page.add_init_script(SLOW_CAMERA)
    page.reload()
    before = month_total(page)
    today = page.evaluate("new Date().toLocaleDateString('pt-BR')")
    page.goto(f"{url}#contas")
    page.locator("#page .row", has_text="Energia").get_by_role("button", name="Paguei").click()
    page.goto(f"{url}#inicio")
    receipt = f"Comprovante de Pix\nValor: R$ 187,40\nData/hora: {today} - 11:32:07\nID/Transação: E18236120202612151432AbCdEf12345\nDESTINATÁRIO\nNome: Companhia Exemplo"
    add(page, "Ler nota")
    send(page, "pix.pdf", draw_text(page, receipt), "application/pdf")
    page.get_by_role("button", name="Salvar gasto").click(timeout=15000)
    rows = section(page, "É o pagamento desta conta?").locator(".row")
    expect(rows.first).to_contain_text("Pix, hoje")
    expect(rows.last).to_contain_text("Energia")
    expect(rows.last).to_contain_text("Conta, hoje")
    check_sizes(page)
    page.goto(f"{url}#inicio")
    waiting = section(page, "Para conferir").locator(".row")
    expect(waiting).to_contain_text("Pode ter pago uma conta")
    check_two_lines(page, waiting)
    waiting.get_by_role("button", name="Conferir").click()
    page.get_by_role("button", name="É esta conta").click()
    expect(page.locator("#toast")).to_contain_text("Os dois contam como um gasto só")
    expect(waiting).to_have_count(0)
    assert month_total(page) == before


INVOICE = ROOT / "test" / "invoice.xml"


def draw_pdf(page, layout, changed=("", "")):
    """The invented invoice of danfe.json as a PDF, with one text changed."""
    pieces = json.loads((ROOT / "test" / "danfe.json").read_text(encoding="utf8"))[layout]
    paper = page.context.new_page()
    spans = "".join(f'<span style="left:{x}pt;top:{842 - y - 7}pt">{changed[1] if text == changed[0] else text.replace("&", "&amp;")}</span>' for y, x, _, text in pieces)
    paper.set_content(f"<style>@page {{ size: 595pt 842pt; margin: 0 }} body {{ margin: 0 }} span {{ position: absolute; font: 5pt/7pt Arial; white-space: nowrap }}</style>{spans}")
    data = paper.pdf(prefer_css_page_size=True)
    paper.close()
    return data


def send(page, name, data, kind=""):
    with page.expect_file_chooser() as chooser:
        shown(page.get_by_role("button", name=re.compile("Foto ou arquivo|Escolher arquivo"))).click()
    chooser.value.set_files({"name": name, "mimeType": kind, "buffer": data})


def case_invoice(page, url):
    page.add_init_script(SLOW_CAMERA)
    page.reload()
    before = month_total(page)
    add(page, "Ler nota")
    send(page, "boleto.pdf", b"%PDF-1.4 broken", "application/pdf")
    expect(page.locator("#toast")).to_contain_text("Nenhuma nota, boleto ou Pix neste arquivo", timeout=15000)
    send(page, "nota.pdf", draw_pdf(page, "code column", ("1.704,89", "1.719,89")), "application/pdf")
    expect(page.get_by_text("Faltam R$ 15,00 nos itens")).to_be_visible(timeout=15000)
    page.goto(f"{url}#ler")
    today = page.evaluate("new Date().toLocaleDateString('sv')")
    send(page, "nota.xml", INVOICE.read_bytes().replace(b"2026-12-10T", f"{today}T".encode()))
    save = page.get_by_role("button", name="Salvar R$ 1.704,89")
    expect(save).to_be_visible()
    expect(page.locator(".notice")).to_have_count(0)
    expect(section(page, "Frete e desconto").locator(".row")).to_have_text(["Frete25,40", "Desconto− 100,00"])
    fresh = section(page, "Nomes novos nesta loja")
    expect(fresh.locator(".row").first).to_contain_text("2 Memória RAM Exemplo Fúria")
    expect(fresh.locator(".row").first).to_contain_text("Eletrônicos")
    expect(fresh.locator(".row").last).to_contain_text("Outros")
    kept = page.evaluate("JSON.stringify(localStorage)")
    assert "Pessoa Inventada" not in kept and "Rua Que Nao Existe" not in kept, "the buyer's name or address was kept"
    save.click()
    assert abs(month_total(page) - before - 1705) <= 1
    section(page, "Últimas compras").get_by_role("link", name="LOJA EXEMPLO").click()
    expect(page.locator("main")).to_contain_text("Frete de R$ 25,40 e desconto de R$ 100,00 já divididos entre os itens")
    page.goto(f"{url}#ler")
    send(page, "nota.pdf", draw_pdf(page, "code inside the description"), "application/pdf")
    expect(page.locator("#toast")).to_contain_text("já estava salva", timeout=15000)


def case_pdf_without_items(page, url):
    """A scanned invoice, and one whose table cannot be read, both open the purchase by their key."""
    page.add_init_script(SLOW_CAMERA)
    page.reload()
    paper = page.context.new_page()
    paper.goto(f"{url}test/invoice-barcode.png")
    scanned = paper.pdf(print_background=True)
    paper.close()
    add(page, "Ler nota")
    send(page, "escaneada.pdf", scanned, "application/pdf")
    expect(page.get_by_role("heading", name="Compra online")).to_be_visible(timeout=25000)
    assert ONLINE_KEY in page.url
    page.goto(f"{url}#ler")
    send(page, "nota.pdf", draw_pdf(page, "code column", ("VALOR TOTAL DA NOTA", "OUTRA COISA")), "application/pdf")
    expect(page.get_by_role("heading", name="Compra online")).to_be_visible(timeout=15000)
    assert ONLINE_KEY in page.url
    expect(page.locator("#toast")).to_contain_text("Não deu para ler os itens deste PDF")


def draw_ofx(page, entries):
    """A bank's file with [days ago, value, text] lines."""
    days = [page.evaluate("ago => new Date(Date.now() - ago * 864e5).toLocaleDateString('sv').replaceAll('-', '')", ago) for ago, _, _ in entries]
    lines = "".join(f"<STMTTRN><TRNTYPE>OTHER<DTPOSTED>{day}<TRNAMT>{value}<FITID>{i}<MEMO>{text}</STMTTRN>" for i, (day, (_, value, text)) in enumerate(zip(days, entries)))
    return f"OFXHEADER:100\n<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><CURDEF>BRL<BANKACCTFROM><BANKID>260<ACCTID>1234<ACCTTYPE>CHECKING</BANKACCTFROM><BANKTRANLIST>{lines}</BANKTRANLIST></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>".encode()


def send_statement(page, data):
    page.get_by_role("button", name="Adicionar").click()
    with page.expect_file_chooser() as chooser:
        page.locator("#add").get_by_role("button", name="Enviar extrato").click()
    chooser.value.set_files({"name": "extrato.ofx", "mimeType": "", "buffer": data})


def case_statement(page, url):
    """A statement in numbers, one question answered now and one later, and nothing counted twice."""
    page.get_by_role("button", name="Adicionar").click()
    page.locator("#add").get_by_role("button", name="Lançar gasto").click()
    page.get_by_label("Onde").fill("Sapataria Lua")
    page.get_by_label("Valor em reais").fill("200,00")
    page.get_by_role("button", name="Salvar gasto").click()
    before = month_total(page)
    entries = [(3, "-62.00", "Compra no debito - FARMACIA"), (0, "-150.00", "Compra no debito - POSTO AVENIDA"), (0, "-200.00", "Compra no debito - OUTRA PESSOA"),
               (0, "320.00", "Pix recebido - ANA SOUZA"), (0, "-79.90", "Compra no debito - PET FELIZ")]
    data = draw_ofx(page, entries)
    send_statement(page, b"OFXHEADER:100\n<OFX><STMTTRN>")
    expect(page.locator("#toast")).to_contain_text("O extrato está incompleto")
    send_statement(page, data)
    expect(page.locator("h1")).to_contain_text("Extrato de")
    expect(page.locator("#page")).to_contain_text("de 5 lançamentos")
    numbers = page.locator("#page .card").first.locator(".row")
    expect(numbers).to_have_text([re.compile("Já estavam no app.*1"), re.compile(r"Gastos novos.*R\$ 229,90.*2"), re.compile(r"Entradas novas.*R\$ 320,00.*1")])
    for width, height in SIZES:
        page.set_viewport_size({"width": width, "height": height})
        assert page.evaluate(FIT) == [] and page.evaluate(LOOSE) == [], (width, page.evaluate(FIT), page.evaluate(LOOSE))
    page.set_viewport_size({"width": 390, "height": 844})
    numbers.nth(1).click()
    expect(page.locator("#page .card .row")).to_have_count(2)
    page.get_by_role("button", name="Voltar").click()
    page.get_by_role("button", name="Salvar 4 e decidir depois").click()
    expect(page.locator("#toast")).to_contain_text("Extrato salvo")
    assert month_total(page) - before == 230
    page.get_by_role("button", name="Conferir o extrato").click()
    section(page, "Para decidir").get_by_role("link").click()
    question = section(page, "É a mesma compra?")
    expect(question).to_contain_text("Outra Pessoa")
    expect(question).to_contain_text("Sapataria Lua")
    for width, height in SIZES:
        page.set_viewport_size({"width": width, "height": height})
        assert page.evaluate(FIT) == [] and page.evaluate(LOOSE) == [], (width, page.evaluate(FIT), page.evaluate(LOOSE))
    page.set_viewport_size({"width": 390, "height": 844})
    question.get_by_role("button", name="É a mesma").click()
    expect(page.locator("#toast")).to_contain_text("Respondido: Outra Pessoa")
    page.goto(f"{url}#inicio")
    expect(page.get_by_role("button", name="Conferir o extrato")).to_have_count(0)
    assert month_total(page) - before == 230, "the same purchase was counted twice"
    section(page, "Últimas compras").get_by_role("link", name="Posto Avenida").click()
    expect(page.locator("#owner-choice")).to_have_text("Da casa")
    page.locator("#page button.row").click()
    choose_category(page, "Lazer")
    page.get_by_role("button", name="Trocar categoria").click()
    expect(page.locator("#page button.row")).to_contain_text("Lazer")
    page.get_by_role("button", name="Apagar gasto").click()
    page.goto(f"{url}#inicio")
    assert month_total(page) - before == 80


def case_statement_months(page, url):
    """Several months sent at once are one statement, a repeated day counts once, and a broken file stops them all by name."""
    page.clock.set_fixed_time("2026-12-20T12:00:00")
    page.reload()
    month = lambda *entries: draw_ofx(page, entries)
    october, november = month((60, "-10.00", "Compra no debito - LOJA UM")), month((30, "-20.00", "Compra no debito - LOJA DOIS"), (25, "-30.00", "Compra no debito - LOJA TRES"))
    december = month((30, "-20.00", "Compra no debito - LOJA DOIS"), (1, "-40.00", "Compra no debito - LOJA QUATRO"))
    entries = lambda *files: [{"name": f"{name}.ofx", "mimeType": "", "buffer": data} for name, data in files]

    def send(files):
        page.get_by_role("button", name="Adicionar").click()
        with page.expect_file_chooser() as chooser:
            page.locator("#add").get_by_role("button", name="Enviar extrato").click()
        chooser.value.set_files(files)

    toast = page.locator("#toast")
    send(entries(("outubro", october), ("novembro", b"OFXHEADER:100\n<OFX><STMTTRN>")))
    expect(toast).to_contain_text("novembro.ofx: O extrato está incompleto")
    expect(page.locator("h1")).not_to_contain_text("Extrato")
    send(entries(("outubro", october), ("nota", b"<nfeProc></nfeProc>")))
    expect(toast).to_contain_text("Só extratos OFX entram juntos")
    send(entries(("dezembro", december), ("outubro", october), ("novembro", november)))
    expect(page.locator("h1")).to_have_text("Extrato de outubro a dezembro")
    expect(page.locator("#page")).to_contain_text("de 4 lançamentos")
    expect(page.locator("#page .row", has_text="Gastos novos")).to_contain_text("R$ 100,00")
    check_sizes(page)
    page.get_by_role("button", name="Salvar extrato").click()
    expect(toast).to_contain_text("Extrato salvo")
    page.get_by_role("button", name="Desfazer").click()

    page.set_viewport_size({"width": 1280, "height": 900})
    page.goto(f"{url}#ler")
    page.evaluate("""texts => { const data = new DataTransfer(); texts.forEach((text, i) => data.items.add(new File([text], `${i}.ofx`)));
      document.querySelector(".drop").dispatchEvent(new DragEvent("drop", { dataTransfer: data, bubbles: true, cancelable: true })); }""", [october.decode(), november.decode()])
    expect(page.locator("h1")).to_have_text("Extrato de outubro a novembro")
    expect(page.locator("#page")).to_contain_text("de 3 lançamentos")


def case_statement_boxes(page, url):
    """Money the statement says was put away asks for its box, one tap answers, and none keeps it out."""
    page.clock.set_fixed_time("2026-12-10T12:00:00")
    page.goto(f"{url}#caixinha")
    page.reload()
    for name in ("Viagem", "Presentes"):
        page.get_by_label("Nome").fill(name)
        page.get_by_role("button", name="Salvar").click()
        page.get_by_role("button", name="Nova caixinha").click()
    # The app is a sample house that a reload would start again.
    page.clock.set_fixed_time("2026-12-20T12:00:00")
    page.goto(f"{url}#saldo")
    before = reais(page.locator(".closing b"))
    send_statement(page, draw_ofx(page, [(3, "-300.00", "Aplicacao RDB"), (2, "150.00", "Resgate RDB")]))
    expect(page.locator(".big")).to_have_text("2")
    section(page, "Para decidir").get_by_role("link").first.click()
    question = section(page, "De qual caixinha é?").first
    expect(question.locator(".row")).to_have_count(3)
    check_sizes(page)
    question.locator(".row", has_text="Viagem").get_by_role("button", name="É esta").click()
    expect(section(page, "De qual caixinha é?")).to_have_count(1)
    page.get_by_role("button", name="Nenhuma").click()
    page.get_by_role("button", name="Salvar extrato").click()
    page.goto(f"{url}#saldo")
    expect(page.locator("#page .row", has_text="Guardou 300,00 e resgatou 150,00").locator(".put")).to_have_text("150,00guardado")
    assert reais(page.locator(".closing b")) == before - 150, "money taken back counts even out of the boxes"

    page.goto(f"{url}#caixinhas")
    expect(page.locator("a.row", has_text="Viagem")).to_contain_text("300,00")
    page.locator("a.row", has_text="Viagem").click()
    told, dialog = page.locator("#page .card .row"), page.locator("#which")
    expect(told).to_contain_text("do extrato")
    told.click()
    expect(page.locator("#which-title")).to_be_focused()
    expect(dialog.locator(".row", has_text="Viagem")).to_contain_text("Está nesta")
    for width, height in SIZES:
        page.set_viewport_size({"width": width, "height": height})
        assert inside(page, dialog) and inside(page, dialog.get_by_role("button", name="Nenhuma")), width
    page.set_viewport_size({"width": 390, "height": 844})
    dialog.get_by_role("button", name="Fechar").click()
    expect(told).to_have_count(1)
    told.click()
    dialog.locator(".row", has_text="Presentes").get_by_role("button", name="É esta").click()
    expect(page.locator("#toast")).to_contain_text("Agora em Presentes")
    expect(told).to_have_count(0)
    page.get_by_role("button", name="Desfazer").click()
    told.click()
    dialog.get_by_role("button", name="Nenhuma").click()
    expect(page.locator("#toast")).to_contain_text("Fora das caixinhas")
    expect(page.locator(".big")).to_have_text("R$ 0,00")
    page.goto(f"{url}#saldo")
    assert reais(page.locator(".closing b")) == before - 150, "in no box, but still set aside"


def case_cdi(page, url):
    """The Banco Central is asked only for dates, once a day, and its rates fill in what a box may have earned."""
    asked, days = [], [{"data": f"{day:02}/12/2026", "valor": "1.0"} for day in (1, 2, 3)]
    def answer_rates(route):
        asked.append(route.request.url)
        route.fulfill(json=days, headers={"access-control-allow-origin": "*"})
    page.route("https://api.bcb.gov.br/**", answer_rates)
    page.clock.set_fixed_time("2026-12-01T12:00:00")
    page.goto(f"{url}#caixinha")
    page.reload()
    page.get_by_label("Nome").fill("Viagem")
    page.get_by_label("Já guardado").fill("100000")
    page.get_by_label("% do CDI").fill("100")
    check_sizes(page)
    page.get_by_role("button", name="Salvar").click()
    assert asked == [], "nothing was earned on the first day"
    page.clock.set_fixed_time("2026-12-03T12:00:00")
    page.locator("a.row", has_text="Viagem").click()
    estimate = page.locator("#estimate")
    expect(estimate).to_contain_text("rendeu mais R$ 20,10 desde 1 de dezembro")
    assert asked == ["https://api.bcb.gov.br/dados/serie/bcdata.sgs.12/dados?formato=json&dataInicial=01/12/2026&dataFinal=03/12/2026"]
    check_sizes(page)
    page.locator("#page").get_by_role("button", name="Guardar").click()
    dialog, value = page.locator("#move"), page.get_by_label("Valor do movimento em reais")
    dialog.get_by_text("Rendeu", exact=True).click()
    expect(value).to_have_value("20,10")
    dialog.get_by_text("Resgatar", exact=True).click()
    expect(value).to_have_value("0,00")
    dialog.get_by_text("Rendeu", exact=True).click()
    page.locator("#move .go").click()
    expect(page.locator(".big")).to_have_text("R$ 1.020,10")
    expect(estimate).to_have_count(0)
    page.get_by_role("button", name="Voltar").click()
    page.locator("a.row", has_text="Viagem").click()
    assert len(asked) == 1


def case_arrival(page, url):
    """An online purchase waits on the home page, and its arrival offers the last day to return for the calendar."""
    page.add_init_script(SLOW_CAMERA)
    page.reload()
    today = page.evaluate("new Date().toLocaleDateString('sv')")
    add(page, "Ler nota")
    send(page, "nota.xml", INVOICE.read_bytes().replace(b"2026-12-10T", f"{today}T".encode()))
    page.get_by_role("button", name="Salvar R$ 1.704,89").click()
    coming = section(page, "A caminho")
    expect(coming.locator(".row")).to_contain_text("LOJA EXEMPLO")
    coming.get_by_role("button", name="Chegou").click()
    offer = page.locator("#return")
    expect(offer).to_contain_text("Prazo para devolver")
    expect(coming).to_have_count(0)
    with page.expect_download() as download:
        offer.get_by_role("button", name="Pôr no calendário do celular").click()
    assert download.value.suggested_filename == "prazo-para-devolver.ics"
    assert "BEGIN:VEVENT" in Path(download.value.path()).read_text(encoding="utf8")
    expect(offer).to_be_hidden()
    expect(page.locator("#toast")).to_contain_text("Chegou: LOJA EXEMPLO")
    page.get_by_role("button", name="Desfazer").click()
    expect(coming).to_have_count(1)
    section(page, "Últimas compras").get_by_role("link", name="LOJA EXEMPLO").click()
    memory = page.locator("#page .row", has_text="Memória RAM")
    memory.click()
    months = page.locator("#warranty")
    expect(months).to_have_value("0 meses")
    months.fill("12")
    page.get_by_role("button", name="Trocar produto").click()
    memory.click()
    expect(months).to_have_value("12 meses")
    months.fill("0")
    page.get_by_role("button", name="Trocar produto").click()
    memory.click()
    expect(months).to_have_value("0 meses")
    page.keyboard.press("Escape")
    page.locator("#page .row", has_text="Organizador").click()
    expect(page.locator("#product")).to_be_visible()
    expect(months).to_have_count(0)


def case_item_cost(page, url):
    page.goto(f"{url}#relatorios")
    heavy = section(page, "O que mais pesa no mês")
    rows = heavy.locator(".row")
    assert 1 <= rows.count() <= 5
    costs = [reais(num) for num in rows.locator(".num").all()]
    assert costs == sorted(costs, reverse=True), costs
    expect(rows.first).to_contain_text(re.compile(r"Dura \d+ dias?"))
    rows.first.click()
    numbers = page.locator(".twin .big")
    expect(numbers).to_have_count(2)
    assert reais(numbers.last) == costs[0]


def case_invoice_refused(page, url):
    """Each change to the invented XML and what the reader answers."""
    xml = INVOICE.read_text(encoding="utf8")
    changes = {
        "canceled": ("<cStat>100", "<cStat>101"), "returned": ("<finNFe>1", "<finNFe>4"), "not-purchase": ("<finNFe>1", "<finNFe>2"),
        "not-invoice": ("<emit>", "<other>"),
    }
    more = [("not-purchase", ("<tpNF>1", "<tpNF>0")), ("not-purchase", ("<tpAmb>1</tpAmb><finNFe>", "<tpAmb>2</tpAmb><finNFe>")), ("not-purchase", ("<indTot>1", "<indTot>0")),
            ("canceled", ("</nfeProc>", "<evento><tpEvento>110111</tpEvento></evento></nfeProc>"))]
    read = """async text => { const { parseXml } = await import("/src/invoice.js"); try { return parseXml(text); } catch (error) { return error.code ?? String(error); } }"""
    for wanted, (old, new) in [*changes.items(), *more]:
        assert old in xml, old
        changed = xml.replace(old, new).replace("</emit>", "</other>") if new == "<other>" else xml.replace(old, new)
        assert page.evaluate(read, changed) == wanted, (wanted, old, new)
    taxed = page.evaluate(read, xml.replace("<vNF>1704.89</vNF></ICMSTot>", "<vNF>1704.89</vNF></ICMSTot><vNFTot>1875.38</vNFTot>"))
    assert (taxed["totalCents"], taxed["taxCents"]) == (170489, 0), "the test taxes of 2026 were charged"
    relieved = page.evaluate(read, xml.replace("<vNF>1704.89", "<vNF>1654.89"))
    assert (relieved["totalCents"], relieved["discountCents"], relieved["taxCents"]) == (165489, 15000, 0)


def case_computer_invoice(page, url):
    page.set_viewport_size({"width": 1280, "height": 800})
    page.goto(f"{url}#ler")
    page.get_by_label("Código da nota, do boleto ou do Pix").fill("42261200000000000191550010000012341000056782")
    page.get_by_role("button", name="Ler código").click()
    expect(page.get_by_role("heading", name="Compra online")).to_be_visible()
    page.goto(f"{url}#ler")
    page.evaluate("""text => { const data = new DataTransfer(); data.items.add(new File([text], "nota.xml", { type: "text/xml" }));
      document.querySelector(".drop").dispatchEvent(new DragEvent("drop", { dataTransfer: data, bubbles: true, cancelable: true })); }""", INVOICE.read_text(encoding="utf8"))
    expect(page.get_by_role("button", name="Salvar R$ 1.704,89")).to_be_visible()


def case_camera_stops(page, url):
    page.add_init_script("""const open = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices); window.streams = [];
      navigator.mediaDevices.getUserMedia = async (wish) => { const stream = await open(wish); streams.push(stream); return stream; };
      globalThis.BarcodeDetector = class { static getSupportedFormats = async () => ["qr_code", "code_128", "itf", "ean_13", "ean_8"]; detect = async () => []; };""")
    page.reload()
    lights = "streams.flatMap(s => s.getTracks()).map(t => t.readyState).join()"
    add(page, "Ler nota")
    page.wait_for_function(f"{lights} === 'live' && document.querySelector('video').videoWidth > 0")
    page.get_by_role("button", name="Fechar").click()
    page.wait_for_function(f"{lights} === 'ended'")
    page.set_viewport_size({"width": 1280, "height": 800})
    page.locator("#side").get_by_role("button", name="Adicionar").click()
    page.locator("#add").get_by_role("button", name="Ler nota").click()
    expect(page.locator(".drop")).to_be_visible()
    assert page.evaluate("streams.length") == 1, "the computer opened the camera"


def case_camera_freed(page, url):
    """A reader that never answers, as with a weak signal, does not keep the camera: closing frees it at once, and it opens again."""
    page.add_init_script("""const open = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices); window.streams = []; window.clashes = 0;
      navigator.mediaDevices.getUserMedia = async (wish) => { if (streams.flatMap(s => s.getTracks()).some(t => t.readyState === "live")) { clashes++; throw new DOMException("in use", "NotReadableError"); }
        const stream = await open(wish); streams.push(stream); return stream; };
      globalThis.BarcodeDetector = class { static getSupportedFormats = async () => ["qr_code", "code_128", "itf", "ean_13", "ean_8"]; detect = () => new Promise(() => {}); };""")
    page.goto(f"{url}#lista")
    page.reload()
    page.get_by_role("button", name="Começar compra").click()
    lights = "streams.flatMap(s => s.getTracks()).map(t => t.readyState).join()"
    for opened in (1, 2, 3):
        page.get_by_role("button", name="Ler código").click()
        page.wait_for_function(f"streams.length === {opened} && {lights}.endsWith('live') && document.querySelector('video')?.videoWidth > 0", timeout=5000)
        page.get_by_role("button", name="Fechar").click()
        page.wait_for_function(f"!{lights}.includes('live')", timeout=1000)
    assert page.evaluate("clashes") == 0


def case_opens_offline(page, url):
    server = Server(("127.0.0.1", 0), functools.partial(Quiet, directory=ROOT))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    page.goto(f"http://127.0.0.1:{server.server_port}/")
    page.evaluate("async () => { await navigator.serviceWorker.register('sw.js'); await navigator.serviceWorker.ready; }")
    page.wait_for_function("navigator.serviceWorker.controller !== null")
    page.reload()
    add(page, "Ler nota")
    expect(page.get_by_role("button", name="Salvar R$")).to_be_visible(timeout=10000)
    page.goto(f"http://127.0.0.1:{server.server_port}/#inicio")
    page.evaluate("localStorage.clear()")
    server.shutdown()
    server.server_close()
    page.context.set_offline(True)
    page.reload()
    expect(page.locator("#bar")).to_be_visible()
    add(page, "Ler nota")
    expect(page.get_by_role("button", name="Salvar R$")).to_be_visible(timeout=10000)


def case_computer_note(page, url):
    page.set_viewport_size({"width": 1280, "height": 800})
    page.goto(f"{url}#ler")
    code = page.get_by_label("Código da nota, do boleto ou do Pix")
    expect(page.locator(".scan")).to_be_hidden()
    code.fill("https://example.com")
    page.get_by_role("button", name="Ler código").click()
    expect(page.get_by_role("alert")).to_have_text("Nenhuma nota, boleto ou Pix neste texto. Cole o código inteiro")
    expect(code).to_have_accessible_description("Nenhuma nota, boleto ou Pix neste texto. Cole o código inteiro")
    page.evaluate("""async (url) => { const data = new DataTransfer(); data.items.add(new File([await (await fetch(url)).blob()], "nota.jpg", { type: "image/jpeg" }));
      document.querySelector(".drop").dispatchEvent(new DragEvent("drop", { dataTransfer: data, bubbles: true, cancelable: true })); }""", f"{url}test/receipt.mjpeg")
    expect(page.get_by_role("button", name="Salvar R$")).to_be_visible(timeout=10000)
    assert KEY in page.url
    page.goto(f"{url}#ler")
    code.fill(OTHER_KEY)
    code.press("Enter")
    expect(page.get_by_role("button", name="Salvar R$")).to_be_visible()
    assert OTHER_KEY in page.url


def case_expense(page, url):
    before = month_total(page)
    add(page, "Lançar gasto")
    value = page.get_by_label("Valor em reais")
    expect(value).to_be_focused()
    save = page.get_by_role("button", name="Salvar gasto")
    expect(save).to_be_disabled()
    page.keyboard.type("4500")
    expect(value).to_have_value("45,00")
    page.keyboard.press("Backspace")
    expect(value).to_have_value("4,50")
    page.keyboard.type("0")
    page.get_by_label("Onde").fill("Padaria")
    expect(page.locator("#expense").get_by_label("Categoria")).to_have_text("Comidas e lanches")
    page.get_by_label("Onde").fill("<b>Bar</b>")
    save.click()
    assert month_total(page) - before == 45
    expect(section(page, "Últimas compras")).to_contain_text("<b>Bar</b>")


def case_purchases(page, url):
    tab(page, "Gastos")
    stops = page.locator("#purchases a.stop")
    everything = stops.count()
    check_sizes(page)
    for width in (320, 390, 1280):
        page.set_viewport_size({"width": width, "height": 800})
        assert page.evaluate("""() => [...document.querySelectorAll(".timeline")].every(month => {
          const middles = [...month.querySelectorAll(".dot, .node")].map(e => { const { x, width } = e.getBoundingClientRect(); return x + width / 2; });
          return middles.length > 1 && middles.every(x => Math.abs(x - middles[0]) < 1); })"""), f"the icons leave the line at {width}"
    page.set_viewport_size({"width": 390, "height": 844})
    page.get_by_role("searchbox").fill("cafe")
    expect(stops).to_have_count(2)
    expect(page.get_by_role("status").filter(has_text="2 compras encontradas")).to_have_count(1)
    item = section(page, "Item").locator(".row")
    expect(item).to_contain_text("Último preço 33,80 por quilo")
    item.click()
    expect(page.locator("h1")).to_have_text("Café")
    page.get_by_role("button", name="Voltar").click()
    expect(page.get_by_role("searchbox")).to_have_value("cafe")
    page.get_by_role("searchbox").fill("xyz")
    expect(page.locator("#purchases")).to_contain_text("Nada encontrado para “xyz”")
    page.get_by_role("button", name="Limpar pesquisa").click()
    expect(stops).to_have_count(everything)


def case_opened(page, url):
    add(page, "Ler nota")
    page.get_by_role("button", name="Salvar R$").click()
    before = month_total(page)
    section(page, "Últimas compras").get_by_role("link", name="Mercado").first.click()
    expect(page.locator("main")).to_contain_text("Desconto de R$ 7,75 já dividido entre os itens")
    expect(page.locator("#page button.row")).to_have_count(7)
    snack = page.locator("#page .row", has_text="1 × 9,50")
    snack.click()
    page.locator("#product").get_by_label("Produto", exact=True).fill("Pão")
    choose_category(page, "Mercado")
    page.get_by_role("button", name="Trocar produto").click()
    expect(snack).to_contain_text("Pão")
    page.get_by_role("button", name="Apagar compra").click()
    expect(page.locator("#toast")).to_contain_text("Compra apagada: Mercado, R$ 180,00")
    assert abs(before - month_total(page) - 180) <= 1
    page.get_by_role("button", name="Desfazer").click()
    assert month_total(page) == before
    tab(page, "Gastos")
    page.get_by_role("link", name="Feira").first.click()
    page.locator("#page button.row").click()
    expect(page.locator("#product").get_by_label("Produto", exact=True)).to_be_hidden()
    choose_category(page, "Casa")
    page.get_by_role("button", name="Trocar categoria").click()
    expect(page.locator("#page button.row")).to_contain_text("Casa")
    page.get_by_role("button", name="Apagar gasto").click()
    expect(page.locator("#toast")).to_contain_text("Gasto apagado: Feira")
    page.goto(f"{url}#compra/nothing")
    expect(page.get_by_role("heading", level=1)).to_have_text("Compras")


def case_price(page, url):
    page.goto(f"{url}#item/coffee")
    expect(page.locator("main")).to_contain_text("Último preço por quilo")
    expect(page.locator(".big").first).to_have_text("R$ 33,80")
    expect(page.get_by_role("img", name="Preço em cada compra")).to_be_visible()
    out = page.evaluate("""() => { const box = document.querySelector(".prices").getBoundingClientRect();
      return [...document.querySelectorAll(".prices text, .prices circle")].filter(e => { const r = e.getBoundingClientRect(); return r.left < box.left - 1 || r.right > box.right + 1 || r.top < box.top - 1 || r.bottom > box.bottom + 1 }).length }""")
    assert out == 0, "part of the price chart is cut"
    stores = section(page, "Onde você pagou menos").locator(".row")
    expect(stores).to_have_count(2)
    expect(stores.first).to_contain_text("Atacado")
    expect(page.locator("#bar [aria-current=page]")).to_have_text("Gastos")
    page.goto(f"{url}#item/rice")
    expect(page.locator(".prices")).to_have_count(0)


def case_list(page, url):
    page.goto(f"{url}#lista")
    total = page.locator("#list-total")
    expect(total).to_contain_text("0 de 5")
    for width in (390, 1440):
        page.set_viewport_size({"width": width, "height": 844})
        boxes = page.evaluate("[...document.querySelectorAll('.tick')].map(e => [e.offsetWidth, e.offsetHeight])")
        assert boxes == [[24, 24]] * 5, (width, boxes)
    page.set_viewport_size({"width": 390, "height": 844})
    page.get_by_role("checkbox", name="Café").check()
    expect(total).to_contain_text("1 de 5")
    field = page.get_by_label("Adicionar item")
    field.fill("<b>Vela</b>")
    field.press("Enter")
    expect(field).to_be_focused()
    expect(total).to_contain_text("1 de 6")
    expect(page.get_by_role("checkbox", name="<b>Vela</b>")).to_be_visible()
    expect(page.get_by_role("checkbox", name="Café")).to_be_checked()
    page.get_by_role("button", name="Desfazer").click()
    expect(total).to_contain_text("1 de 5")
    field.fill("café")
    field.press("Enter")
    expect(page.locator("#toast")).to_contain_text("já está na lista")


def case_suggestions_on_list(page, url):
    """The list says where an item costs less, in two unbroken lines, and a tap shows its prices."""
    page.goto(f"{url}#lista")
    tips = section(page, "Sugestões").locator(".row")
    expect(tips).to_have_count(2)
    coffee = tips.filter(has_text="Café")
    expect(coffee).to_contain_text("Mais barato em Atacado")
    expect(coffee).to_contain_text("R$ 1,00 a menos por 500 g")
    for width, height in SIZES:
        page.set_viewport_size({"width": width, "height": height})
        assert page.evaluate(FIT) == [] and page.evaluate(LOOSE) == [], (width, page.evaluate(FIT), page.evaluate(LOOSE))
        cut = tips.locator("small").evaluate_all("all => all.filter(e => e.scrollWidth > e.clientWidth || Math.round(e.getBoundingClientRect().height / parseFloat(getComputedStyle(e).lineHeight)) !== 2).map(e => e.innerText)")
        assert cut == [], (width, cut)
    page.set_viewport_size({"width": 390, "height": 844})
    coffee.click()
    expect(page.get_by_role("heading", name="Café")).to_be_visible()
    expect(section(page, "Onde você pagou menos").locator(".row").first).to_contain_text("Atacado")
    page.get_by_role("button", name="Voltar").click()
    expect(tips).to_have_count(2)


def case_stock(page, url):
    tab(page, "Casa")
    out = section(page, "Acabou")
    page.get_by_role("button", name="Acabou: Café").click()
    expect(out).to_contain_text("Café")
    page.get_by_role("button", name="Desfazer").click()
    expect(out).not_to_contain_text("Café")
    page.get_by_role("button", name="Comprei: Sabão em pó").click()
    expect(section(page, "Tem em casa")).to_contain_text("Sabão em pó")


def case_caps(page, url):
    page.goto(f"{url}#tetos")
    expect(page.locator("h1")).to_be_visible()
    expect(page.locator(".title")).to_contain_text(re.compile(r"\d+ dias? com hoje"))
    bars = page.locator(".usage")
    expect(bars).to_have_count(4)
    shares = []
    for bar in bars.all():
        spent, cap = (int(value.replace(".", "")) for value in bar.locator("small").inner_text().split(" de "))
        rest = bar.locator(".facts > :last-child")
        left = -reais(rest) if "Passou" in rest.inner_text() else reais(rest)
        assert spent + left == cap, "the numbers of a cap must add up"
        expect(bar.locator(".past")).to_have_count(1 if left < 0 else 0)
        shares.append(spent / cap)
    assert shares == sorted(shares, reverse=True), "the cap closest to its end comes first"
    for width in (320, 390, 820, 1280):
        page.set_viewport_size({"width": width, "height": 844})
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('.usage .facts')].every((e) => e.scrollWidth <= e.clientWidth)"), (width, "a cap is cut")
    first, second = (page.locator(f".split > :nth-child({place})").bounding_box() for place in (1, 2))
    assert first["x"] + first["width"] <= second["x"], "two columns on a computer"
    page.set_viewport_size({"width": 390, "height": 844})
    page.locator('[data-cap="Higiene"]').click()
    typed = page.get_by_label("Teto do mês em reais")
    expect(typed).to_be_focused()
    typed.fill("1000")
    expect(typed).to_have_value("1.000")
    page.get_by_role("button", name="Salvar teto").click()
    expect(page.locator('.usage[data-cap="Higiene"]')).to_contain_text("de 1.000")
    expect(page.locator('[data-cap="Higiene"]')).to_be_focused()
    page.locator('[data-cap="Higiene"]').click()
    typed.fill("5")
    page.locator("#cap").get_by_role("button", name="Fechar").click()
    expect(page.locator('.usage[data-cap="Higiene"]')).to_contain_text("de 1.000")
    set_cap(page, "Comidas e lanches", "")
    expect(page.locator('.row[data-cap="Comidas e lanches"]')).to_contain_text("sem teto")
    home = page.locator('[data-cap="Casa"]')
    if not home.is_visible():
        page.get_by_text("Mais categorias").click()
    set_cap(page, "Casa", "80")
    page.goto(f"{url}#inicio")
    caps = page.locator(".limits")
    expect(caps).to_contain_text("Casa")
    expect(caps).not_to_contain_text("Comidas e lanches")
    expect(caps).not_to_contain_text("Passou")


def reais(locator):
    return int(re.sub(r"\D", "", locator.inner_text().split(",")[0]))


def case_bills(page, url):
    tab(page, "Dinheiro")
    assert page.locator(".tabs a").all_inner_texts() == ["Saldo", "Contas", "Cartões", "Guardado"]
    page.locator(".tabs").get_by_role("link", name="Contas").click()
    expect(page.get_by_role("heading", name="Contas", exact=True)).to_have_css("clip-path", "none")
    due = page.locator(".progress .num")
    cents = lambda: int(re.sub(r"\D", "", due.inner_text())) if due.count() else 0
    before, marks = cents(), page.locator(".steps .on").count()
    add(page, "Nova conta")
    expect(page.get_by_label("Valor em reais")).to_be_focused()
    page.keyboard.type("10000")
    page.get_by_label("Nome").fill("<i>Gás</i>")
    page.get_by_role("button", name="Salvar").click()
    row = page.locator("#page .row", has_text="<i>Gás</i>")
    expect(row).to_contain_text("Hoje")
    assert cents() == before + 10000
    row.get_by_role("button", name="Paguei").click()
    paid = section(page, "Pagas").locator(".row", has_text="<i>Gás</i>")
    expect(paid).to_be_visible()
    assert cents() == before
    expect(page.locator(".steps .on")).to_have_count(marks + 1)
    page.get_by_role("button", name="Desfazer").click()
    expect(paid).to_have_count(0)
    assert cents() == before + 10000
    row.get_by_role("button", name="Paguei").click()
    row.get_by_role("link").click()
    page.get_by_role("button", name="Desmarcar pagamento").click()
    expect(row.get_by_role("button", name="Paguei")).to_be_visible()
    row.get_by_role("link").click()
    page.get_by_role("button", name="Apagar conta").click()
    expect(row).to_have_count(0)
    page.get_by_role("button", name="Desfazer").click()
    expect(row).to_have_count(1)


def choose(page, name, option):
    page.get_by_role("button", name=name, exact=True).click()
    page.locator("#popup").get_by_role("option", name=option, exact=True).click()


def case_yearly_bill(page, url):
    """A yearly bill for next month: half is set aside now and half is paid when it is due."""
    ahead = page.evaluate("(() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth() + 1, 1).toLocaleDateString('pt-BR', { month: 'long' }) })()").capitalize()
    page.goto(f"{url}#saldo")
    before = reais(page.locator(".closing b"))
    add(page, "Nova conta")
    page.keyboard.type("180000")
    page.get_by_label("Nome").fill("IPVA")
    expect(page.locator(".yearly")).to_be_hidden()
    expect(page.locator(".counted")).to_be_hidden()
    choose(page, "Repete", "Todo ano")
    expect(page.locator(".counted")).to_be_hidden()
    choose(page, "Mês", ahead)
    page.get_by_role("button", name="Salvar").click()
    expect(page.locator("#toast")).to_contain_text("Conta salva: vence em")
    page.goto(f"{url}#saldo")
    saving = page.get_by_role("link", name="Para guardar")
    expect(saving).to_contain_text(f"IPVA, em {ahead.lower()}")
    expect(saving).to_contain_text("900,00")
    assert abs(before - 900 - reais(page.locator(".closing b"))) <= 1
    saving.click()
    expect(page.locator("#yearMonth-choice")).to_have_text(ahead)
    choose(page, "Repete", "Em vezes")
    expect(page.locator(".yearly")).to_be_hidden()
    page.locator("#times").fill("5")
    page.get_by_label("Vence no dia").fill("31")
    page.get_by_role("button", name="Salvar").click()
    page.goto(f"{url}#contas")
    expect(page.locator("#page .row", has_text="IPVA")).to_contain_text("1 de 5")


def case_yearly_suggestions(page, url):
    """A new bill suggests the ones that come once a year, and one tap fills in its name, its repeat and its month."""
    page.goto(f"{url}#conta")
    known = page.get_by_role("group", name="Contas que vêm uma vez por ano")
    known.get_by_text("IPTU").click()
    expect(page.get_by_label("Nome")).to_have_value("IPTU")
    expect(page.locator("#repeat-choice")).to_have_text("Todo ano")
    expect(page.locator("#yearMonth-choice")).to_have_text("Fevereiro")
    known.get_by_text("Seguro do carro").click()
    expect(page.get_by_label("Nome")).to_have_value("Seguro do carro")
    expect(page.locator("#yearMonth-choice")).to_have_text("Fevereiro")
    known.get_by_text("IPVA").click()
    check_sizes(page)
    page.get_by_label("Valor em reais").fill("1.800,00")
    page.get_by_role("button", name="Salvar").click()
    expect(page.locator("#toast")).to_contain_text("Conta salva: vence em")
    page.goto(f"{url}#contas")
    page.locator("#page .row", has_text="IPVA").get_by_role("link").click()
    expect(page.locator("#yearMonth-choice")).to_have_text("Janeiro")
    expect(known).to_have_count(0)


def case_only_later_bill(page, url):
    """A house whose only bill is due next month: no row has a button, so no row keeps room for one."""
    ahead = page.evaluate("(() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth() + 1, 1).toLocaleDateString('pt-BR', { month: 'long' }) })()").capitalize()
    enter(page, url)
    add(page, "Nova conta")
    page.keyboard.type("26199")
    page.get_by_label("Nome").fill("Energia")
    choose(page, "Repete", "Todo ano")
    choose(page, "Mês", ahead)
    page.get_by_role("button", name="Salvar").click()
    for width, height in SIZES:
        page.set_viewport_size({"width": width, "height": height})
        for name in ("contas", "inicio", "compras", "estoque", "lista", "saldo", "tetos", "relatorios", "ajustes"):
            page.evaluate("name => { location.hash = name; }", name)
            page.wait_for_function("name => document.querySelector('#page').children.length && location.hash === '#' + name", arg=name)
            assert page.evaluate(LOOSE) == [], (width, name, "ends before the right edge", page.evaluate(LOOSE))
            assert page.evaluate(FIT) == [], (width, name, page.evaluate(FIT))
        page.evaluate("location.hash = 'contas'")
        expect(page.locator("#page .row")).to_contain_text("261,99")


def case_changing_bill(page, url):
    page.goto(f"{url}#contas")
    row = page.locator("#page .row", has_text="Energia")
    row.get_by_role("link").click()
    page.get_by_text("O valor muda todo mês").click()
    page.get_by_role("button", name="Salvar").click()
    row.get_by_role("button", name="Paguei").click()
    asked = page.locator("#paid")
    expect(asked).to_contain_text("Quanto veio a conta de energia?")
    value = asked.get_by_label("Valor da conta em reais")
    expect(value).to_be_focused()
    expect(value).to_have_value("187,40")
    page.keyboard.press("Escape")
    expect(row.get_by_role("button", name="Paguei")).to_be_visible()
    row.get_by_role("button", name="Paguei").click()
    value.fill("0")
    expect(asked.get_by_role("button", name="Paguei")).to_be_disabled()
    value.fill("214,30")
    page.keyboard.press("Enter")
    expect(section(page, "Pagas").locator(".row", has_text="Energia")).to_contain_text("214,30")
    page.get_by_role("button", name="Desfazer").click()
    expect(row).to_contain_text("187,40")


def case_due(page, url):
    boxes = [shown(page.locator(name)).first.bounding_box()["y"] for name in (".chart", ".due", ".limits", ".latest")]
    assert boxes == sorted(boxes), "the notice sits between the chart and the caps"
    row = page.locator(".due .row", has_text="Energia")
    row.get_by_role("button", name="Paguei").click()
    expect(row).to_have_count(0)
    page.get_by_role("button", name="Desfazer").click()
    expect(row).to_have_count(1)
    page.set_viewport_size({"width": 1440, "height": 900})
    due, shopping, caps = (page.locator(name).bounding_box() for name in (".due", ".panel.wide", ".limits"))
    assert due["x"] == shopping["x"] > caps["x"] and due["y"] < shopping["y"], "the notice opens the right column"


def case_balance(page, url):
    page.goto(f"{url}#saldo")
    left = page.locator(".closing b")
    before = reais(left)
    for size in ((320, 640), (390, 844), (1280, 800)):
        page.set_viewport_size({"width": size[0], "height": size[1]})
        assert page.evaluate(FIT) == [], (size, page.evaluate(FIT))
        assert page.locator(".equation").evaluate("e => e.scrollWidth <= e.clientWidth"), size
    page.set_viewport_size({"width": 390, "height": 844})
    expect(page.locator(".daily")).to_contain_text("Dá para gastar")
    expect(page.locator("#page .row", has_text="Comprometido em")).to_contain_text("Contas")
    spent = page.get_by_role("link", name="Contas").filter(has_text="saiu")
    expect(spent.locator(".out svg")).to_have_css("color", "rgb(254, 141, 158)")
    page.get_by_role("link", name="Entradas").click()
    page.get_by_label("Valor em reais").fill("7.000,00")
    page.get_by_role("button", name="Salvar").click()
    assert reais(left) == before + 500
    add(page, "Entrada ou vale")
    page.keyboard.type("10000")
    expect(page.get_by_label("Nome")).to_be_hidden()
    choose(page, "Tipo", "Outra")
    page.get_by_label("Nome").fill("Freela")
    page.get_by_role("button", name="Salvar").click()
    assert reais(left) == before + 600
    expect(page.get_by_role("link", name="Salário")).to_be_visible()
    page.goto(f"{url}#caixinhas")
    trip = page.locator("a.cap", has_text="Viagem")
    expect(trip).to_contain_text("Guardar R$ 515 por mês até")
    trip.click()
    page.get_by_label("Já guardado").fill("6.000,00")
    page.get_by_role("button", name="Salvar").click()
    expect(trip).to_contain_text("Meta alcançada")
    trip.click()
    page.get_by_role("button", name="Apagar meta").click()
    expect(trip).to_have_count(0)


def case_boxes(page, url):
    """A box starts with what it holds; putting and taking change the balance, earning does not; and a goal adds up its boxes."""
    page.goto(f"{url}#saldo")
    left, total = page.locator(".closing b"), page.locator(".big")
    before = reais(left)
    page.goto(f"{url}#caixinhas")
    for name, cents in (("Viagem", "240000"), ("Presentes", "0")):
        page.get_by_role("button", name="Nova caixinha").click()
        expect(page.get_by_label("Nome")).to_be_focused()
        page.keyboard.type(name)
        page.get_by_label("Já guardado").fill(cents)
        check_sizes(page)
        page.get_by_role("button", name="Salvar").click()
        expect(page.locator("h1")).to_have_text("Guardado")
    expect(page.locator("#page .between", has_text="Caixinhas")).to_contain_text("2.400,00")
    check_sizes(page)
    page.goto(f"{url}#saldo")
    assert reais(left) == before
    expect(page.locator("#page")).not_to_contain_text("Caixinhas")
    page.goto(f"{url}#caixinhas")

    trip = page.locator("a.row", has_text="Viagem")
    trip.click()
    expect(total).to_have_text("R$ 2.400,00")
    check_sizes(page)
    dialog, save = page.locator("#move"), page.locator("#move .go")
    value = dialog.get_by_label("Valor do movimento em reais")

    def move(button, kind, cents, label):
        page.locator("#page").get_by_role("button", name=button, exact=True).click()
        expect(dialog.get_by_role("radio", name=button)).to_be_checked()
        expect(value).to_be_focused()
        expect(save).to_be_disabled()
        dialog.get_by_text(kind, exact=True).first.click()
        value.fill(cents)
        expect(save).to_have_text(label)

    move("Guardar", "Guardar", "30000", "Guardar R$ 300,00")
    for width, height in SIZES:
        page.set_viewport_size({"width": width, "height": height})
        page.wait_for_timeout(50)
        assert inside(page, save) and inside(page, dialog.locator(".kinds")), width
        chosen, mark = page.evaluate("""() => { const box = document.querySelector("#move .kinds"), style = getComputedStyle(box, "::before");
          return [box.querySelector("label:has(:checked)").getBoundingClientRect().width, parseFloat(style.width)]; }""")
        assert abs(chosen - mark) < 1, (width, chosen, mark)
    page.set_viewport_size({"width": 390, "height": 844})
    dialog.get_by_role("button", name="Abrir calendário").click()
    page.locator("#popup").get_by_role("button", name="Hoje").click()
    save.click()
    expect(page.locator("#toast")).to_contain_text("Guardou R$ 300,00 em Viagem")
    move("Guardar", "Rendeu", "1820", "Rendeu R$ 18,20")
    save.click()
    expect(page.locator("#page")).to_contain_text("Rendeu R$ 18,20 até hoje")
    move("Resgatar", "Resgatar", "999999", "Resgatar R$ 9.999,99")
    expect(save).to_be_disabled()
    expect(page.locator("#move-limit")).to_have_text("Esta caixinha tem R$ 2.718,20")
    value.fill("15000")
    expect(page.locator("#move-limit")).to_be_hidden()
    page.keyboard.press("Enter")
    expect(total).to_have_text("R$ 2.568,20")
    moves = section(page, "Movimentos").locator(".row")
    expect(moves).to_have_count(4)
    check_sizes(page)

    remove = dialog.get_by_role("button", name="Apagar movimento")
    moves.filter(has_text="Resgatou").click()
    expect(page.locator("#move-title")).to_have_text("Mudar movimento")
    expect(dialog.get_by_role("radio", name="Resgatar")).to_be_checked()
    expect(value).to_have_value("150,00")
    expect(save).to_have_text("Salvar")
    for width, height in SIZES:
        page.set_viewport_size({"width": width, "height": height})
        page.wait_for_timeout(50)
        assert inside(page, save) and inside(page, remove) and inside(page, dialog.locator(".kinds")), width
    page.set_viewport_size({"width": 390, "height": 844})
    value.fill("271821")
    expect(page.locator("#move-limit")).to_have_text("Esta caixinha tem R$ 2.718,20")
    expect(save).to_be_disabled()
    value.fill("10000")
    save.click()
    expect(page.locator("#toast")).to_contain_text("Movimento salvo")
    expect(total).to_have_text("R$ 2.618,20")
    expect(moves).to_have_count(4)
    page.get_by_role("button", name="Desfazer").click()
    expect(total).to_have_text("R$ 2.568,20")
    moves.filter(has_text="Já estava guardado").click()
    expect(dialog.locator(".kinds")).to_be_hidden()
    value.fill("250000")
    page.keyboard.press("Enter")
    expect(total).to_have_text("R$ 2.668,20")
    expect(moves.filter(has_text="Já estava guardado")).to_contain_text("2.500,00")
    page.get_by_role("button", name="Desfazer").click()
    moves.filter(has_text="Guardou").click()
    remove.click()
    expect(page.locator("#toast")).to_contain_text("Movimento apagado")
    expect(moves).to_have_count(3)
    page.get_by_role("button", name="Desfazer").click()
    expect(total).to_have_text("R$ 2.568,20")
    page.locator("#page").get_by_role("button", name="Guardar", exact=True).click()
    expect(remove).to_be_hidden()
    dialog.get_by_role("button", name="Fechar").click()

    page.get_by_role("button", name="Mudar nome ou apagar").click()
    page.get_by_label("Nome").fill("Férias")
    page.get_by_role("button", name="Salvar").click()
    expect(page.locator("h1")).to_have_text("Férias")
    page.get_by_role("button", name="Voltar").click()
    expect(page.locator("h1")).to_have_text("Guardado")
    page.goto(f"{url}#saldo")
    assert reais(left) == before - 150
    expect(page.locator("#page .row", has_text="Guardou 300,00 e resgatou 150,00").locator(".put")).to_have_text("150,00guardado")
    page.goto(f"{url}#caixinhas")

    goal = page.locator("a.cap", has_text="Viagem")
    goal.click()
    expect(page.get_by_label("Já guardado")).to_be_visible()
    page.get_by_text("Férias", exact=True).click()
    expect(page.get_by_label("Já guardado")).to_be_hidden()
    assert page.locator(".tick").first.bounding_box()["width"] == 24
    expect(page.get_by_text("Férias", exact=True)).to_have_css("text-decoration-line", "none")
    check_sizes(page)
    page.get_by_role("button", name="Salvar").click()
    expect(goal).to_contain_text("R$ 2.568 de R$ 6.000")
    page.locator("a.cap", has_text="Reserva").click()
    expect(page.locator(".keep", has_text="Férias")).to_contain_text("Na meta Viagem")
    page.goto(f"{url}#caixinhas")
    page.locator("a.row", has_text="Férias").click()
    page.get_by_role("button", name="Mudar nome ou apagar").click()
    page.get_by_role("button", name="Apagar caixinha").click()
    expect(page.locator("#toast")).to_contain_text("Caixinha apagada: Férias")
    expect(page.locator("h1")).to_have_text("Guardado")
    page.goto(f"{url}#saldo")
    assert reais(left) == before - 150, "what was put away stays in the month"
    page.go_back()
    page.get_by_role("button", name="Desfazer").click()
    expect(page.locator("h1")).to_have_text("Férias")


def case_owners_and_vouchers(page, url):
    """Names written in the settings tell whose each item is, and a voucher keeps its own balance, out of the month's."""
    for name in ("cartao", "caixinha", "entrada", "conta", "gasto", "compra/visit-9"):
        page.goto(f"{url}#{name}")
        last = page.locator("#page .card .row").last
        expect(last).to_contain_text("De quem")
        expect(last).to_contain_text("Da casa")
        expect(last.locator(".sign .shadow")).to_be_visible()
    page.goto(f"{url}#ajustes")
    for name in ("Ana", "Davi"):
        page.get_by_role("button", name="Nova pessoa").click()
        expect(page.get_by_label("Nome")).to_be_focused()
        page.keyboard.type(name)
        expect(page.get_by_role("radio", name="Sol" if name == "Ana" else "Lua")).to_be_checked()
        check_sizes(page)
        page.keyboard.press("Enter")
        expect(section(page, "Pessoas da casa").get_by_role("link", name=name)).to_be_visible()
    check_sizes(page)
    for name, picture in (("Ana", "Lua"), ("Davi", "Sol")):
        page.get_by_role("link", name=name).click()
        page.locator(".signs label", has_text=picture).click()
        page.get_by_role("button", name="Salvar").click()
        page.get_by_role("link", name=name).click()
        expect(page.get_by_role("radio", name=picture)).to_be_checked()
        page.goto(f"{url}#ajustes")
    page.get_by_role("button", name="Nova pessoa").click()
    page.keyboard.type("Ana")
    page.keyboard.press("Enter")
    expect(page.locator("#toast")).to_contain_text("Já existe Ana")

    page.goto(f"{url}#saldo")
    left = page.locator(".closing b")
    before = reais(left)
    salary = page.locator("a.row", has_text="Salário")
    expect(salary).to_contain_text("Da casa, dia")
    expect(salary.locator("small .sign .shadow")).to_be_visible()
    salary.click()
    choose(page, "De quem", "Ana")
    page.get_by_role("button", name="Salvar").click()
    expect(salary).to_contain_text("Ana, dia")
    expect(salary.locator("small .sign .moonlit")).to_be_visible()

    held = page.get_by_label("Saldo hoje")
    for owner, cents in (("Ana", "41230"), ("Davi", "10000")):
        add(page, "Entrada ou vale")
        page.keyboard.type("60000")
        expect(held).to_be_hidden()
        choose(page, "Tipo", "Vale alimentação")
        held.fill(cents)
        choose(page, "De quem", owner)
        expect(page.get_by_role("radio", name="Todo mês")).to_be_checked()
        check_sizes(page)
        page.get_by_role("button", name="Salvar").click()
        expect(section(page, "Vales").locator(".row", has_text=owner)).to_be_visible()
    vales = section(page, "Vales")
    expect(vales.locator(".row", has_text="Ana")).to_contain_text("412,30")
    assert reais(left) == before
    check_sizes(page)
    add(page, "Entrada ou vale")
    page.keyboard.type("100")
    choose(page, "Tipo", "Vale alimentação")
    choose(page, "De quem", "Ana")
    page.get_by_role("button", name="Salvar").click()
    expect(page.locator("#toast")).to_contain_text("Já existe Vale alimentação, Ana")

    page.goto(f"{url}#saldo")
    add(page, "Entrada ou vale")
    page.keyboard.type("5000")
    choose(page, "Tipo", "Hora extra")
    page.locator(".kinds").first.get_by_text("Só uma vez").click()
    page.get_by_role("button", name="Salvar").click()
    assert reais(left) == before + 50
    page.locator("a.row", has_text="Hora extra").click()
    expect(page.get_by_role("radio", name="Só uma vez")).to_be_checked()
    expect(page.locator("#type-choice")).to_have_text("Hora extra")

    page.goto(f"{url}#saldo")
    add(page, "Lançar gasto")
    page.keyboard.type("1230")
    page.locator("#payment-choice").click()
    expect(page.locator("#popup .option")).to_have_text(["Pix ou débito", "Dinheiro", "Vale alimentação, Ana", "Vale alimentação, Davi"])
    page.get_by_role("option", name="Vale alimentação, Ana").click()
    check_sizes(page)
    box = page.locator("#payment-choice span")
    assert box.evaluate("e => e.scrollWidth <= e.parentElement.clientWidth && e.offsetHeight <= e.parentElement.offsetHeight"), "the name leaves its button"
    owner = page.locator("#owner-choice")
    expect(owner).to_have_text("Da casa")
    choose(page, "De quem", "Ana")
    page.get_by_role("button", name="Salvar gasto").click()
    page.goto(f"{url}#saldo")
    assert reais(left) == before + 50
    expect(vales.locator(".row", has_text="Ana")).to_contain_text("400,00")
    page.goto(f"{url}#inicio")
    latest = section(page, "Últimas compras").locator("small")
    expect(latest.first).to_have_text("Ana, hoje")
    page.goto(f"{url}#compras")
    expect(page.locator("#purchases small").first).to_have_text("Ana")
    expect(page.locator("#purchases small", has_text="Da casa").first).to_be_visible()
    check_sizes(page)
    page.locator("#purchases a").first.click()
    expect(page.locator("#payment-choice")).to_have_text("Vale alimentação, Ana")
    choose(page, "Pago com", "Vale alimentação, Davi")
    expect(page.locator("#payment-choice")).to_be_focused()
    expect(owner).to_have_text("Ana")
    choose(page, "De quem", "Davi")
    expect(owner).to_be_focused()
    expect(page.locator("#toast")).to_contain_text("Davi: ")
    check_sizes(page)
    page.goto(f"{url}#inicio")
    add(page, "Ler nota")
    choose(page, "De quem", "Ana")
    check_sizes(page)
    page.locator("[data-save-receipt]").click()
    page.goto(f"{url}#compras")
    page.locator("#purchases a", has_text="180,00").first.click()
    expect(owner).to_have_text("Ana")
    page.goto(f"{url}#saldo")
    expect(vales.locator(".row", has_text="Ana")).to_contain_text("412,30")
    expect(vales.locator(".row", has_text="Davi")).to_contain_text("87,70")

    page.goto(f"{url}#cartao")
    page.get_by_label("Nome").fill("Azul")
    choose(page, "De quem", "Davi")
    page.get_by_role("button", name="Salvar").click()
    expect(section(page, "Azul").locator(".bank-owner")).to_have_text("Davi")
    page.goto(f"{url}#caixinha")
    page.get_by_label("Nome").fill("Viagem")
    choose(page, "De quem", "Ana")
    page.get_by_role("button", name="Salvar").click()
    expect(page.locator("a.row", has_text="Viagem")).to_contain_text("Ana")
    page.goto(f"{url}#ajustes")
    page.get_by_role("link", name="Ana").click()
    page.get_by_role("button", name="Apagar pessoa").click()
    page.goto(f"{url}#caixinhas")
    expect(page.locator("a.row", has_text="Viagem")).to_contain_text("Da casa")


def case_new_person_from_form(page, url):
    """"De quem" writes a new person and comes back to the form as it was, with that person chosen, or as it was when nothing is saved."""
    owner = page.locator("#owner-choice")
    sign = page.locator("#page .row", has=owner).locator(".sign")

    def ask():
        owner.click()
        page.locator("#popup").get_by_role("option", name="Nova pessoa").click()
        expect(page.locator("h1")).to_have_text("Nova pessoa")
        expect(page.get_by_label("Nome")).to_be_focused()

    def write(name):
        ask()
        page.keyboard.type(name)
        page.get_by_role("button", name="Salvar").click()
        expect(owner).to_have_text(name)
        expect(owner).to_be_focused()

    add(page, "Lançar gasto")
    page.keyboard.type("4200")
    page.get_by_label("Onde").fill("Feira Exemplo")
    choose(page, "Categoria", "Casa")
    page.locator("[data-typed=date]").fill("03/11/2025")
    choose(page, "Pagamento", "Dinheiro")

    def check_typed():
        expect(page.get_by_label("Valor em reais")).to_have_value("42,00")
        expect(page.get_by_label("Onde")).to_have_value("Feira Exemplo")
        expect(page.locator("#category-choice")).to_have_text("Casa")
        expect(page.locator("[data-typed=date]")).to_have_value("03/11/2025")
        expect(page.locator("#payment-choice")).to_have_text("Dinheiro")
        expect(page.get_by_role("button", name="Salvar gasto")).to_be_enabled()

    owner.click()
    expect(page.locator("#popup .option")).to_have_text(["Da casa", "Nova pessoa"])
    page.keyboard.press("ArrowDown")
    page.keyboard.press("Enter")
    expect(page.locator("h1")).to_have_text("Nova pessoa")
    page.keyboard.type("Ana")
    page.get_by_role("button", name="Voltar para Novo gasto").click()
    check_typed()
    expect(owner).to_have_text("Da casa")
    expect(owner).to_be_focused()
    write("Ana")
    check_typed()
    expect(sign.locator(".sunlit")).to_be_visible()
    expect(sign.locator(".shadow")).to_have_count(0)
    choose(page, "De quem", "Da casa")
    expect(sign.locator(".shadow")).to_be_visible()
    choose(page, "De quem", "Ana")
    for width in (320, 390, 1280):
        expect(page.locator("#popup")).to_be_hidden()
        page.set_viewport_size({"width": width, "height": 844})
        assert page.evaluate(FIT) == [], (width, page.evaluate(FIT))
        assert page.evaluate(LOOSE) == [], (width, "ends before the right edge", page.evaluate(LOOSE))
        assert page.evaluate(COVERED), (width, "content ends under the bottom bar")
        owner.click()
        assert inside(page, page.locator("#popup")), (width, "the menu leaves the screen", page.locator("#popup").bounding_box())
        page.keyboard.press("Escape")
    expect(page.locator("#popup")).to_be_hidden()
    page.set_viewport_size({"width": 390, "height": 844})
    check_sizes(page)
    page.get_by_role("button", name="Salvar gasto").click()
    expect(page.locator("#toast")).to_contain_text("Gasto salvo: R$ 42,00")
    page.goto(f"{url}#gasto")
    expect(page.get_by_label("Valor em reais")).to_have_value("0,00")

    page.goto(f"{url}#compras")
    page.get_by_label("Pesquisar loja ou item").fill("Feira Exemplo")
    page.locator("#purchases a").first.click()
    expect(owner).to_have_text("Ana")
    ask()
    page.get_by_role("button", name="Voltar para Feira Exemplo").click()
    expect(owner).to_have_text("Ana")
    write("Davi")
    expect(page.locator("#toast")).to_contain_text("Davi: Feira Exemplo")
    expect(page.locator("#payment-choice")).to_have_text("Dinheiro")
    expect(sign.locator(".moonlit")).to_be_visible()
    page.get_by_role("button", name="Desfazer").click()
    expect(owner).to_have_text("Ana")

    page.goto(f"{url}#inicio")
    add(page, "Ler nota")
    expect(page.get_by_role("button", name="Salvar R$")).to_be_visible()
    write("Bia")
    page.locator("[data-save-receipt]").click()
    expect(page.locator("#toast")).to_contain_text("Compra salva")

    page.goto(f"{url}#contas")
    add(page, "Nova conta")
    page.keyboard.type("30000")
    page.get_by_text("IPVA", exact=True).click()
    page.get_by_label("Nome").fill("IPVA da moto")
    choose(page, "Repete", "Em vezes")
    page.locator("#times").fill("5")
    page.get_by_label("O valor muda todo mês").check()
    write("Caio")
    expect(page.get_by_label("Nome")).to_have_value("IPVA da moto")
    expect(page.locator("#repeat-choice")).to_have_text("Em vezes")
    expect(page.locator("#times")).to_have_value("5")
    expect(page.get_by_label("O valor muda todo mês")).to_be_checked()
    page.get_by_role("button", name="Salvar").click()
    page.locator("#page .row", has_text="IPVA da moto").get_by_role("link").click()
    expect(owner).to_have_text("Caio")

    page.goto(f"{url}#saldo")
    add(page, "Entrada ou vale")
    page.keyboard.type("60000")
    page.locator(".kinds").first.get_by_text("Só uma vez").click()
    choose(page, "Tipo", "Vale alimentação")
    page.get_by_label("Saldo hoje").fill("41230")
    write("Eva")
    expect(page.get_by_role("radio", name="Só uma vez")).to_be_checked()
    expect(page.get_by_label("Saldo hoje")).to_have_value("412,30")
    expect(page.locator("#type-choice")).to_have_text("Vale alimentação")


def case_credit_card(page, url):
    """A card's closing day decides which month's balance pays for an expense and for a note, and its invoice lists them."""
    page.clock.set_fixed_time("2026-12-17T12:00:00")
    page.goto(f"{url}#gasto")
    page.reload()
    page.locator("#payment-choice").click()
    expect(page.locator("#popup .option")).to_have_text(["Pix ou débito", "Dinheiro"])
    page.keyboard.press("Escape")
    page.goto(f"{url}#cartoes")
    page.get_by_role("button", name="Novo cartão").click()
    expect(page.get_by_label("Nome")).to_be_focused()
    page.keyboard.type("Dinheiro")
    page.get_by_role("button", name="Salvar").click()
    expect(page.locator("#toast")).to_contain_text("Já existe Dinheiro")
    page.get_by_label("Nome").fill("Azul")
    page.get_by_label("Fecha no dia").fill("25")
    page.get_by_label("Vence no dia").fill("2")
    page.get_by_label("Nome").focus()
    expect(page.locator("#card-today")).to_have_text("Compra de hoje entra na fatura de 2 de janeiro")
    check_sizes(page)
    page.get_by_role("button", name="Salvar").click()
    azul, verde = section(page, "Azul"), section(page, "Verde")
    row = azul.get_by_role("link", name="Azul", exact=True)
    expect(azul).to_contain_text("Fatura fechada de dezembro")
    expect(azul).to_contain_text("Fechou em 25/11 · venceu 02/12")
    expect(page.locator(".bank-all")).to_have_count(0)
    page.get_by_role("button", name="Novo cartão").click()
    page.keyboard.type("Azul")
    page.get_by_role("button", name="Salvar").click()
    expect(page.locator("#toast")).to_contain_text("Já existe Azul")
    page.get_by_label("Nome").fill("Verde")
    page.get_by_label("Fecha no dia").fill("19")
    page.get_by_label("Vence no dia").fill("26")
    page.get_by_role("button", name="Salvar").click()
    expect(page.locator(".bank")).to_have_count(2)
    expect(verde).to_contain_text("Fatura aberta de dezembro")
    expect(verde).to_contain_text("Fecha sábado, dia 19 · vence 26/12")
    expect(verde).to_contain_text("Depois, em janeiro")
    expect(page.locator(".bank-all")).to_have_text("As duas de dezembroR$ 0,00")
    check_sizes(page)
    for control in page.locator(".bank a").all():
        assert control.bounding_box()["height"] >= 40, control.inner_text()
    azul_id = row.get_attribute("href").split("/")[-1]

    page.goto(f"{url}#saldo")
    before = reais(page.locator(".closing b"))
    page.goto(f"{url}#inicio")
    spent = month_total(page)
    add(page, "Lançar gasto")
    page.keyboard.type("9000")
    pay = page.locator("#payment-choice")
    expect(pay).to_have_text("Pix ou débito")
    expect(page.locator("#falls")).to_have_text("")
    pay.click()
    expect(page.locator("#popup .option")).to_have_text(["Pix ou débito", "Dinheiro", "Azul", "Verde"])
    page.get_by_role("option", name="Dinheiro").click()
    expect(pay).to_have_text("Dinheiro")
    expect(page.locator("#falls")).to_have_text("")
    pay.click()
    page.get_by_role("option", name="Azul").click()
    expect(page.locator("#falls")).to_have_text("Conta em janeiro")
    check_sizes(page)
    page.get_by_role("button", name="Salvar gasto").click()
    assert month_total(page) == spent + 90, "the month's spending counts the day of the purchase"
    page.goto(f"{url}#saldo")
    assert reais(page.locator(".closing b")) == before, "the balance waits for the invoice"
    check_sizes(page)
    add(page, "Lançar gasto")
    expect(pay).to_have_text("Azul")

    page.goto(f"{url}#inicio")
    add(page, "Ler nota")
    paid = section(page, "Pagamento")
    expect(paid).to_contain_text("Conta em janeiro")
    expect(page.locator("#card-choice")).to_have_text("Azul")
    paid.get_by_role("button", name="Aumentar").click()
    check_sizes(page)
    page.get_by_role("button", name="Salvar R$ 180,00").click()
    page.goto(f"{url}#saldo")
    assert reais(page.locator(".closing b")) == before
    expect(page.get_by_role("link", name="Fatura do Azul")).to_have_count(0)
    page.goto(f"{url}#fatura/{azul_id}")
    expect(page.locator("#page")).to_contain_text("Nenhuma compra nesta fatura")
    page.get_by_role("button", name="Próxima fatura").click()
    expect(page.locator(".big")).to_have_text("R$ 180")
    expect(page.locator("#page .card .row")).to_have_count(2)
    expect(page.locator("#page .card")).to_contain_text("1 de 2")
    check_sizes(page)
    page.get_by_role("button", name="Próxima fatura").click()
    expect(page.locator(".big")).to_have_text("R$ 90")
    expect(page.get_by_role("button", name="Próxima fatura")).to_be_disabled()
    page.get_by_role("button", name="Voltar").click()
    expect(page.locator("h1")).to_have_text("Cartões")

    page.goto(f"{url}#cartoes")
    current,following = azul.get_by_role("link", name="Fatura fechada de dezembro do Azul"), azul.get_by_role("link", name="a de janeiro do Azul")
    expect(current).to_contain_text("R$ 0,00")
    expect(following).to_contain_text("Já aberta")
    expect(following).to_contain_text("R$ 180,00")
    check_sizes(page)
    for width, columns in ((320, 1), (390, 1), (1280, 2)):
        page.set_viewport_size({"width": width, "height": 844})
        assert page.evaluate(FIT) == [], (width, page.evaluate(FIT))
        assert page.locator(".bank-card").evaluate_all("cards => cards.every(card => card.scrollWidth <= card.clientWidth)"), width
        assert page.locator(".bank").evaluate_all("cards => new Set(cards.map(card => card.getBoundingClientRect().left)).size") == columns, width
    page.set_viewport_size({"width": 390, "height": 844})
    following.click()
    expect(page.locator(".big")).to_have_text("R$ 180")
    page.get_by_role("button", name="Voltar").click()
    current.click()
    expect(page.locator("#page")).to_contain_text("Nenhuma compra nesta fatura")

    page.goto(f"{url}#compra/expense-10")
    saved, falls, chosen = section(page, "Pagamento"), page.locator("#falls"), page.locator("#payment-choice")
    expect(chosen).to_have_text("Pix ou débito")
    expect(falls).to_have_text("Conta em dezembro")
    expect(page.locator("#installments")).to_have_count(0)
    chosen.click()
    expect(page.locator("#popup .option")).to_have_text(["Pix ou débito", "Dinheiro", "Azul", "Verde"])
    page.get_by_role("option", name="Azul").click()
    expect(falls).to_have_text("Conta em janeiro")
    expect(chosen).to_be_focused()
    expect(page.locator("#toast")).to_contain_text("Azul: ")
    check_sizes(page)
    page.get_by_role("button", name="Desfazer").click()
    expect(chosen).to_have_text("Pix ou débito")
    chosen.click()
    page.get_by_role("option", name="Azul").click()
    saved.get_by_role("button", name="Aumentar").click()
    page.goto(f"{url}#saldo")
    page.goto(f"{url}#compra/expense-10")
    expect(page.locator("#installments")).to_have_value("2 vezes")
    chosen.click()
    page.get_by_role("option", name="Dinheiro").click()
    expect(chosen).to_have_text("Dinheiro")
    expect(falls).to_have_text("")
    expect(page.locator("#installments")).to_have_count(0)
    check_sizes(page)
    page.goto(f"{url}#saldo")
    page.goto(f"{url}#compra/expense-10")
    expect(chosen).to_have_text("Dinheiro")

    page.goto(f"{url}#cartoes")
    row.click()
    page.get_by_role("button", name="Apagar cartão").click()
    expect(row).to_have_count(0)
    page.get_by_role("button", name="Desfazer").click()
    expect(row).to_be_visible()


def case_reports(page, url):
    page.goto(f"{url}#relatorios")
    bars = page.locator(".bars rect")
    assert 2 <= bars.count() <= 3
    before = page.locator(".bars").get_attribute("aria-label")
    add(page, "Lançar gasto")
    page.keyboard.type("50000")
    page.get_by_role("button", name="Salvar gasto").click()
    tab(page, "Gastos")
    page.locator(".tabs").get_by_role("link", name="Relatórios").click()
    assert page.locator(".bars").get_attribute("aria-label") != before
    blocks = page.locator(".blocks > a")
    expect(page.locator(".blocks em")).to_have_text(["Maior gasto"])
    expect(blocks.first.locator("em")).to_be_visible()
    expect(section(page, "Quem gastou")).to_have_count(0)

    page.goto(f"{url}#ajustes")
    page.get_by_role("button", name="Nova pessoa").click()
    page.keyboard.type("Ana")
    page.keyboard.press("Enter")
    page.goto(f"{url}#relatorios")
    who = section(page, "Quem gastou").locator(".spenders > div")
    expect(who).to_have_count(2)
    expect(who.last).to_contain_text("Da casa")
    expect(who.last.locator(".sign .shadow")).to_be_visible()

    draw = """async values => { const { spendingBlocks } = await import("/src/charts.js"); const { CATEGORIES } = await import("/src/categories.js");
      document.querySelector(".blocks").parentElement.innerHTML = spendingBlocks(values.map((cents, i) => ({ category: CATEGORIES[i], cents })), () => "categoria/mercado"); }"""
    cut = """() => { const frame = document.querySelector(".blocks").getBoundingClientRect();
      return [...document.querySelectorAll(".blocks > a")].filter(a => { const box = a.getBoundingClientRect(), inner = a.firstElementChild;
        const out = box.left < frame.left - 1 || box.top < frame.top - 1 || box.right > frame.right + 1 || box.bottom > frame.bottom + 1;
        const limit = inner.getBoundingClientRect(), range = document.createRange();
        const words = [...inner.querySelectorAll("span, b, em")].some(part => { range.selectNodeContents(part); const text = range.getBoundingClientRect();
          return text.left < limit.left - 1 || text.right > limit.right + 1 || text.top < limit.top - 1 || text.bottom > limit.bottom + 1; });
        return out || (words && !a.matches(".bare, .thin")); }).map(a => a.getAttribute("aria-label")); }"""
    months = [[75900], [120000, 90], [75900, 36000, 18400, 14200, 10800, 6400, 800], [100000] * 12, [350000, 90000, 45000, 30000, 21000, 13000, 8000, 5000, 3000, 1200, 500, 90], *([10000] * count for count in range(2, 12))]
    for width, height in ((320, 640), (390, 844), (1280, 800)):
        page.set_viewport_size({"width": width, "height": height})
        page.goto(f"{url}#inicio")
        page.goto(f"{url}#relatorios")
        assert page.evaluate(FIT) == [], (width, page.evaluate(FIT))
        assert page.evaluate(cut) == [], (width, page.evaluate(cut))
        for values in months:
            page.evaluate(draw, values)
            assert page.evaluate(cut) == [], (width, values, page.evaluate(cut))
            assert page.evaluate(FIT) == [], (width, values, page.evaluate(FIT))

    page.goto(f"{url}#inicio")
    page.goto(f"{url}#relatorios")
    name = blocks.first.get_attribute("aria-label").split(",")[0]
    blocks.first.click()
    expect(page.locator("h1")).to_have_text(name)


def case_menus(page, url):
    popup = page.locator("#popup")
    page.goto(f"{url}#compras")
    page.get_by_role("link", name="Feira").first.click()
    page.locator("#page button.row").click()
    trigger =page.locator("#product-category")
    trigger.click()
    expect(popup.get_by_role("option")).to_have_count(13)
    expect(popup.get_by_role("option", selected=True)).to_have_text("Mercado")
    expect(popup.get_by_role("option", selected=True)).to_be_focused()
    expect(popup).to_have_css("background-color", "rgb(28, 32, 51)")
    expect(popup).to_have_css("border-top-width", "1px")
    assert inside(page, popup), popup.bounding_box()
    middle = lambda box: box["y"] + box["height"] / 2
    page.set_viewport_size({"width": 1280, "height": 1200})
    page.wait_for_function("document.querySelector('#popup').getBoundingClientRect().left > 390")
    assert abs(middle(popup.get_by_role("option", selected=True).bounding_box()) - middle(trigger.bounding_box())) <= 1, "the chosen row opens over the button"
    page.set_viewport_size({"width": 390, "height": 844})
    expect(popup.get_by_role("option", selected=True)).to_have_css("background-color", "rgb(37, 42, 66)")
    page.keyboard.press("ArrowDown")
    active = popup.get_by_role("option", name="Comidas e lanches")
    expect(active).to_have_css("background-color", "rgb(47, 54, 84)")
    expect(active).to_have_css("outline-style", "none")
    page.keyboard.press("Escape")
    expect(popup).to_be_hidden()
    expect(page.locator("#product")).to_be_visible()
    expect(trigger).to_be_focused()
    expect(trigger).to_have_text("Mercado")
    trigger.press("Enter")
    page.keyboard.press("ArrowDown")
    page.keyboard.press("Enter")
    expect(trigger).to_have_text("Comidas e lanches")
    trigger.click()
    page.mouse.click(195, 40)
    expect(popup).to_be_hidden()
    expect(page.locator("#product")).to_be_visible()
    page.get_by_role("button", name="Trocar categoria").click()
    expect(page.locator("#page button.row")).to_contain_text("Comidas e lanches")


def case_suggestions(page, url):
    popup = page.locator("#popup")
    page.goto(f"{url}#lista")
    field = page.get_by_label("Adicionar item")
    field.press_sequentially("de")
    expect(popup.get_by_role("option")).to_have_text(["Detergente"])
    typed, menu = field.bounding_box(), popup.bounding_box()
    assert menu["y"] >= typed["y"] + typed["height"], "the suggestions hide what is typed"
    expect(field).to_be_focused()
    field.press("ArrowDown")
    page.keyboard.press("Enter")
    expect(field).to_have_value("Detergente")
    expect(field).to_be_focused()
    expect(popup).to_be_hidden()
    field.press("Enter")
    expect(page.locator("#toast")).to_contain_text("Detergente")
    page.goto(f"{url}#gasto")
    page.get_by_label("Onde").fill("pad")
    popup.get_by_role("option", name="Padaria").click()
    expect(page.locator("#expense").get_by_label("Categoria")).to_have_text("Comidas e lanches")


def case_dates(page, url):
    popup = page.locator("#popup")
    today = page.evaluate("import('/src/format.js').then(f => f.localToday())")
    written = "/".join(reversed(today.split("-")))
    page.goto(f"{url}#gasto")
    typed = page.get_by_label("Data")
    expect(typed).to_have_value(written)
    page.get_by_role("button", name="Abrir calendário").click()
    expect(popup.locator("[aria-pressed=true]")).to_be_focused()
    expect(popup.get_by_role("button", name="Próximo mês")).to_be_disabled()
    assert inside(page, popup), popup.bounding_box()
    page.keyboard.press("ArrowUp")
    page.keyboard.press("Enter")
    before = page.evaluate("day => import('/src/format.js').then(f => f.addDays(day, -7))", today)
    expect(typed).to_have_value("/".join(reversed(before.split("-"))))
    page.get_by_role("button", name="Abrir calendário").click()
    popup.get_by_role("button", name="Mês anterior").click()
    popup.get_by_role("button", name="Hoje").click()
    expect(typed).to_have_value(written)
    typed.fill("")
    typed.press_sequentially("05012026")
    expect(typed).to_have_value("05/01/2026")
    typed.blur()
    assert page.locator("[name=date]").input_value() == "2026-01-05"
    for wrong in ("31022026", "01012099", ""):
        typed.fill(wrong)
        typed.blur()
        expect(typed).to_have_value("05/01/2026")


def case_money_fields(page, url):
    popup = page.locator("#popup")
    page.goto(f"{url}#conta")
    day = page.get_by_label("Vence no dia")
    day.fill("40")
    day.blur()
    expect(day).to_have_value("31")
    expect(page.get_by_role("button", name="Aumentar")).to_be_disabled()
    page.get_by_role("button", name="Diminuir").click()
    expect(day).to_have_value("30")
    page.get_by_text("Vence no dia").click()
    expect(day).to_be_focused()
    expect(day).to_have_value("30")
    page.get_by_label("Valor em reais").fill("1.000,00")
    page.get_by_role("button", name="Salvar").click()
    name = page.get_by_label("Nome")
    expect(page.get_by_role("alert")).to_have_text("Preencha este campo")
    expect(name).to_be_focused()
    name.fill("Gás")
    expect(page.get_by_role("alert")).to_have_count(0)
    page.goto(f"{url}#meta/trip")
    until = page.get_by_label("Até")
    page.get_by_role("button", name="Escolher mês").click()
    expect(popup.locator("[aria-pressed=true]")).to_be_focused()
    assert inside(page, popup), popup.bounding_box()
    popup.get_by_role("button", name="Próximo ano").click()
    year = popup.locator(".turn b").inner_text()
    popup.get_by_role("button", name="Mar").click()
    expect(until).to_have_value(f"03/{year}")
    page.get_by_role("button", name="Salvar").click()
    expect(page.locator("a.cap", has_text="Viagem")).to_contain_text(f"março de {year}")


HOUSE = "lua cheia de abril"


def with_login(page, url):
    page.context.route("**/src/firebase.js", lambda route: route.fulfill(path=ROOT / "scripts" / "fake-firebase.js", content_type="text/javascript"))
    page.goto(url)
    page.reload()


def sign_in(page, name):
    page.get_by_label("Nome").fill(name)
    page.get_by_label("Senha", exact=True).fill(f"senha-da-{name}")
    page.get_by_role("button", name="Entrar").click()


def case_login(page, url):
    with_login(page, url)
    alert = page.get_by_role("alert")
    expect(page.locator("#bar")).to_be_hidden()
    page.get_by_label("Nome").fill("ana")
    typed = page.get_by_label("Senha", exact=True)
    typed.fill("errada")
    expect(typed).to_have_attribute("type", "password")
    page.get_by_role("button", name="Mostrar senha").click()
    expect(typed).to_have_attribute("type", "text")
    field, eye = typed.bounding_box(), page.get_by_role("button", name="Esconder senha").bounding_box()
    assert field["x"] < eye["x"] and eye["x"] + eye["width"] <= field["x"] + field["width"] and eye["y"] >= field["y"] and eye["y"] + eye["height"] <= field["y"] + field["height"], "the eye sits inside the field"
    page.get_by_role("button", name="Esconder senha").click()
    expect(typed).to_have_value("errada")
    page.get_by_role("button", name="Entrar").click()
    expect(alert).to_have_text("Nome ou senha errados")
    expect(page.get_by_label("Nome")).to_have_value("ana")
    sign_in(page, "ana")
    house = page.get_by_label("Senha da casa")
    expect(page.locator("h1")).to_have_text("Crie a senha da casa")
    expect(house).to_have_value("")
    expect(house).to_have_attribute("type", "text")
    page.get_by_role("button", name="Esconder senha").click()
    expect(house).to_have_attribute("type", "password")
    house.fill("curta")
    page.get_by_role("button", name="Criar senha").click()
    expect(alert).to_have_text("Use pelo menos 12 caracteres")
    house.fill(HOUSE)
    page.get_by_role("button", name="Criar senha").click()
    expect(page.locator("#bar")).to_be_visible()
    expect(page.locator(".big")).to_have_text("R$ 0")
    page.reload()
    expect(page.locator("#bar")).to_be_visible()
    page.goto(f"{url}#ajustes")
    page.get_by_role("button", name="Sair da conta").click()
    expect(page.get_by_role("button", name="Entrar")).to_be_visible()
    sign_in(page, "ana")
    expect(page.locator("h1")).to_have_text("Senha da casa")
    expect(house).to_have_attribute("type", "password")
    expect(page.get_by_role("button", name="Mostrar senha")).to_be_visible()
    house.fill("outra senha qualquer")
    page.get_by_role("button", name="Abrir").click()
    expect(alert).to_have_text("Senha errada")
    house.fill(HOUSE)
    page.get_by_role("button", name="Abrir").click()
    expect(page.locator("#bar")).to_be_visible()


def case_two_devices(page, url):
    with_login(page, url)
    sign_in(page, "ana")
    page.get_by_label("Senha da casa").fill(HOUSE)
    page.get_by_role("button", name="Criar senha").click()
    add(page, "Entrada ou vale")
    page.keyboard.type("500000")
    page.get_by_role("button", name="Salvar").click()
    other = page.context.new_page()
    other.set_default_timeout(4000)
    other.goto(url)
    sign_in(other, "bia")
    other.get_by_label("Senha da casa").fill(HOUSE)
    other.get_by_role("button", name="Abrir").click()
    other.goto(f"{url}#saldo")
    expect(other.locator("main")).to_contain_text("Salário")
    add(page, "Lançar gasto")
    page.keyboard.type("4500")
    page.get_by_label("Onde").fill("Feira")
    page.get_by_role("button", name="Salvar gasto").click()
    other.goto(f"{url}#compras")
    expect(other.locator("#purchases")).to_contain_text("Feira")
    page.goto(f"{url}#gasto")
    page.get_by_label("Onde").fill("Escrevendo")
    add(other, "Lançar gasto")
    other.keyboard.type("1000")
    other.get_by_role("button", name="Salvar gasto").click()
    expect(page.get_by_label("Onde")).to_have_value("Escrevendo")
    stored = page.evaluate("localStorage.getItem('cloud')")
    assert "Salário" not in stored and "500000" not in stored, "the cloud can read the income"
    assert "Feira" in stored


def case_offline(page, url):
    with_login(page, url)
    page.evaluate("localStorage.setItem('offline', '1')")
    sign_in(page, "ana")
    expect(page.get_by_role("alert")).to_have_text("Sem internet. Conecte e tente de novo")
    page.evaluate("sessionStorage.setItem('user', 'ana')")
    page.reload()
    expect(page.locator("h1")).to_have_text("Sem internet. Conecte e tente de novo")
    page.evaluate("localStorage.removeItem('offline')")
    page.get_by_role("button", name="Tentar de novo").click()
    expect(page.locator("h1")).to_have_text("Crie a senha da casa")


def check_gate_fit(width, height, page, url):
    page.set_viewport_size({"width": width, "height": height})
    with_login(page, url)
    assert page.evaluate(FIT) == [], page.evaluate(FIT)
    page.evaluate("sessionStorage.setItem('user', 'ana')")
    page.reload()
    expect(page.get_by_role("button", name="Criar senha")).to_be_visible()
    assert page.evaluate(FIT) == [], page.evaluate(FIT)
    assert page.evaluate("document.documentElement.scrollHeight <= innerHeight + 1"), "the screen scrolls"


def case_navigation(page, url):
    tab(page, "Gastos")
    add(page, "Lançar gasto")
    page.get_by_role("button", name="Voltar").click()
    expect(page.get_by_role("heading", name="Compras")).to_be_visible()
    page.get_by_role("button", name="Adicionar").click()
    page.mouse.click(195, 100)
    expect(page.locator("#add")).to_be_hidden()

    page.get_by_role("button", name="Adicionar").click()
    actions = page.locator("#add .btn")
    assert actions.all_inner_texts() == ["Ler nota", "Lançar gasto", "Enviar extrato", "Nova conta", "Novo cartão", "Entrada ou vale", "Nova caixinha", "Nova meta", "Nova pessoa"]
    expect(actions.first).to_be_focused()
    for width, height in ((320, 568), *SIZES):
        page.set_viewport_size({"width": width, "height": height})
        assert page.evaluate("[...document.querySelectorAll('#add .btn')].every(e => e.scrollWidth <= e.clientWidth && e.scrollHeight <= e.clientHeight)"), width
        assert all(inside(page, action) for action in actions.all()), width
    page.set_viewport_size({"width": 390, "height": 844})
    page.keyboard.press("Escape")
    for name, title in (("Nova conta", "Nova conta"), ("Novo cartão", "Novo cartão"), ("Entrada ou vale", "Nova entrada"), ("Nova caixinha", "Nova caixinha"), ("Nova meta", "Nova meta")):
        add(page, name)
        expect(page.locator("h1")).to_have_text(title)
        page.get_by_role("button", name="Voltar").click()

    add(page, "Nova pessoa")
    page.keyboard.type("Ana")
    page.get_by_role("button", name="Salvar").click()
    expect(page.locator("h1")).to_have_text("Compras")
    page.goto(f"{url}#gasto")
    page.locator("#owner-choice").click()
    page.get_by_role("option", name="Nova pessoa").click()
    page.get_by_role("button", name="Voltar").click()
    expect(page.locator("#owner-choice")).to_have_text("Da casa")


def case_back(page, url):
    title, back = page.locator("h1"), shown(page.get_by_role("button", name="Voltar"))
    page.goto(f"{url}#saldo")
    expect(back).to_have_count(0)
    page.locator("#page").get_by_role("link", name=re.compile(r"^Contas \d+ de \d+ paga")).click()
    expect(title).to_have_text("Contas")
    expect(back).to_have_accessible_name("Voltar para Saldo")
    page.get_by_role("link", name="Energia").click()
    expect(back).to_have_text("Contas")
    page.get_by_role("button", name="Salvar").click()
    expect(title).to_have_text("Contas")
    expect(back).to_have_text("Saldo")
    back.click()
    expect(title).to_have_text("Saldo")
    page.locator(".tabs").get_by_role("link", name="Contas").click()
    expect(title).to_have_text("Contas")
    expect(back).to_have_count(0)
    tab(page, "Início")
    section(page, "Últimas compras").get_by_role("link").first.click()
    expect(back).to_have_text("Início")
    back.click()
    expect(page.locator(".limits")).to_be_visible()
    page.goto(f"{url}#compra/visit-9")
    page.reload()
    expect(back).to_have_text("Compras")
    back.click()
    expect(title).to_have_text("Compras")
    last = page.locator("#purchases a.stop").last
    last.scroll_into_view_if_needed()
    left = page.evaluate("scrollY")
    assert left > 0
    last.click()
    assert page.evaluate("scrollY") == 0
    back.click()
    expect(last).to_be_focused()
    assert page.evaluate("scrollY") == left, "the list lost its place"


def case_back_on_computer(page, url):
    page.set_viewport_size({"width": 1280, "height": 800})
    page.goto(f"{url}#saldo")
    title, back = page.locator("h1"), shown(page.get_by_role("button", name="Voltar"))
    page.get_by_role("link", name="Entradas").click()
    expect(back).to_have_text("Saldo")
    trail, name = back.bounding_box(), title.bounding_box()
    assert trail["x"] + trail["width"] < name["x"] and abs(trail["y"] + trail["height"] / 2 - name["y"] - name["height"] / 2) <= 1, "the way back and the title share a line"
    back.click()
    page.locator("#page").get_by_role("link", name=re.compile(r"^Contas \d+ de \d+ paga")).click()
    assert back.bounding_box()["y"] < title.bounding_box()["y"]
    back.click()
    expect(title).to_have_text("Saldo")
    menu = page.locator("#side")
    assert menu.get_by_role("heading").all_inner_texts() == ["Gastos", "Dinheiro", "Casa"]
    menu.get_by_role("link", name="Moonlight Finanças").click()
    expect(page.locator(".limits")).to_be_visible()
    page.goto(f"{url}#item/coffee")
    page.reload()
    expect(back).to_have_text("Compras")


def case_keyboard(page, url):
    page.goto(f"{url}#estoque")
    page.get_by_role("button", name="Acabou: Café").press("Enter")
    expect(page.get_by_role("button", name="Comprei: Café")).to_be_focused()
    page.keyboard.press("Control+z")
    expect(page.get_by_role("button", name="Acabou: Café")).to_be_focused()
    page.goto(f"{url}#contas")
    assert page.title() == "Contas"
    page.get_by_role("button", name="Paguei: Energia").press("Enter")
    expect(page.get_by_role("link", name="Energia")).to_be_focused()
    page.goto(f"{url}#conta")
    day = page.get_by_label("Vence no dia")
    day.fill("30")
    day.blur()
    page.get_by_role("button", name="Aumentar").press("Enter")
    expect(day).to_be_focused()
    page.goto(f"{url}#gasto")
    expect(page.locator("#page .value")).to_have_css("outline-style", "solid")
    page.get_by_role("button", name="Abrir calendário").press("Enter")
    page.locator("#popup").get_by_role("button", name="Hoje").focus()
    page.keyboard.press("Tab")
    expect(page.locator("#popup")).to_be_hidden()
    assert page.evaluate("document.activeElement !== document.body"), "Tab left the form"
    expect(page.get_by_role("button", name="Categoria")).to_have_accessible_description("Mercado")


def case_discard_on_computer(page, url):
    page.set_viewport_size({"width": 1280, "height": 800})
    page.evaluate("""key => localStorage.setItem("moonlight-financas:notes", JSON.stringify([{ key, readAt: "2026-01-15T21:42:00Z", status: "refused", error: "canceled" }]))""", KEY)
    page.goto(f"{url}#inicio")
    page.reload()
    notes = section(page, "Notas para conferir")
    notes.get_by_role("button", name="Conferir").click()
    page.get_by_role("button", name="Descartar nota").click()
    expect(page.locator("#toast")).to_contain_text("Nota descartada")
    expect(notes).to_have_count(0)


def case_first_steps(page, url):
    expect(page.get_by_role("heading", name="Comece por aqui")).to_have_count(0)
    enter(page, url)
    steps = section(page, "Comece por aqui")
    expect(steps.locator(".row")).to_have_text(["Ler a primeira nota", "Cadastrar as contas do mês", "Cadastrar as entradas"])
    steps.get_by_role("link", name="Cadastrar as entradas").click()
    page.get_by_label("Valor em reais").fill("5.000,00")
    page.get_by_role("button", name="Salvar").click()
    tab(page, "Início")
    expect(steps.locator(".row")).to_have_count(2)
    add(page, "Lançar gasto")
    page.keyboard.type("1000")
    page.get_by_label("Onde").fill("Feira")
    page.get_by_role("button", name="Salvar gasto").click()
    expect(section(page, "Últimas compras")).to_be_visible()
    expect(steps).to_have_count(0)


def case_looks(page, url):
    """What was picked on the board: each mark that has to be seen, and how it looks."""
    page.clock.set_fixed_time("2026-12-17T12:00:00")
    page.goto(f"{url}#contas")
    page.reload()
    for column in (".bill > .btn", ".paid > .num:not(:first-child)"):
        ends = page.locator(column).evaluate_all("found => found.map(e => Math.round(e.getBoundingClientRect().right))")
        assert len(ends) >= 2 and len(set(ends)) == 1, (column, "does not line up", ends)
    expect(page.locator(".paid svg")).to_have_count(3)
    expect(page.locator(".badge")).to_have_count(0)
    page.get_by_role("link", name="Aluguel").click()
    expect(page.get_by_role("button", name="Apagar conta")).to_have_css("color", "rgb(254, 141, 158)")
    page.get_by_role("button", name="Desmarcar pagamento").click()
    expect(page.locator(".row", has_text="Aluguel").locator(".badge")).to_have_text("Venceu em 5 de dezembro")
    page.goto(f"{url}#lista")
    expect(page.locator(".tick").first).to_have_css("border-top-color", "rgb(126, 134, 164)")
    page.goto(f"{url}#gasto")
    page.get_by_role("button", name="Abrir calendário").press("Enter")
    page.keyboard.press("ArrowLeft")
    expect(page.locator("#popup :focus")).to_have_css("outline-style", "solid")
    page.keyboard.press("Escape")
    page.goto(f"{url}#compra/visit-9")
    for opened in (lambda: page.locator("#page .row").first.click(), lambda: (page.goto(f"{url}#inicio"), page.locator("#bar").get_by_role("button", name="Adicionar").click())):
        opened()
        expect(page.locator("dialog[open]")).to_be_visible()
        assert page.evaluate("!document.activeElement.matches('.cross')"), "the button that closes took the focus"
        page.locator("dialog[open]").get_by_role("button", name="Fechar").click()
        expect(page.locator("dialog[open]")).to_have_count(0)


def case_toast_waits(page, url):
    page.clock.install(time="2026-12-17T12:00:00")
    page.goto(f"{url}#contas")
    page.reload()
    page.get_by_role("button", name="Paguei: Energia").click()
    undo = page.get_by_role("button", name="Desfazer")
    undo.focus()
    page.clock.run_for(12000)
    expect(undo).to_be_focused()
    page.locator("#page").focus()
    page.clock.run_for(6000)
    expect(undo).to_have_count(0)


MOVES = """([selector, part]) => { document.querySelector(selector).click();
  return [...document.querySelectorAll(part)].flatMap(e => e.getAnimations()).map(a => [a.animationName ?? a.transitionProperty, a.effect.getTiming().duration, a.effect.getTiming().delay]) }"""


def case_motion(page, url):
    moves = lambda selector, part: [move for move in page.evaluate(MOVES, [selector, part]) if move[0] not in ("display", "overlay")]
    settle = lambda: page.wait_for_function("document.getAnimations().length === 0")

    def check(found, wanted):
        assert found == wanted, (found, wanted)

    page.goto(f"{url}#contas")
    page.reload()
    check(moves("[data-pay]", "#toast"), [["drop", 250, 0]])
    settle()
    check(moves("[data-undo]", "#toast"), [["opacity", 150, 0]])
    expect(page.locator("#toast")).to_be_empty()
    page.goto(f"{url}#gasto")
    choice = "#category-choice"
    check(moves(choice, "#popup"), [["opacity", 200, 0]])
    page.keyboard.press("Escape")
    expect(page.locator("#popup")).to_be_hidden()
    check(moves(choice, "#popup .option"), [["fade", 200, i * 20] for i in range(13)])
    settle()
    check(moves(choice, "#popup"), [["opacity", 150, 0]])
    expect(page.locator("#popup")).to_have_css("pointer-events", "none")
    page.get_by_label("Onde").press_sequentially("p")
    settle()
    page.get_by_label("Onde").press_sequentially("a")
    assert page.evaluate("document.querySelector('#popup .option').getAnimations().length") == 0, "the items arrive again at each letter"
    page.emulate_media(reduced_motion="reduce")
    page.keyboard.press("Escape")
    expect(page.locator("#popup")).to_be_hidden()
    check(moves(choice, "#popup .option"), [])
    page.goto(f"{url}#contas")
    page.reload()
    check(moves("[data-pay]", "#toast"), [["fade", 250, 0]])


def case_press(page, url):
    """A finger has no hover, so what is touched answers by itself."""
    def pressed(control, fill, painted=None):
        control.hover()
        page.mouse.down()
        expect(painted or control).to_have_css("background-color", fill)
        page.mouse.move(0, 0)
        page.mouse.up()

    two_up, over_menu = "rgb(37, 42, 66)", "rgb(47, 54, 84)"
    pressed(page.locator("a.panel").first, two_up)
    pressed(page.locator(".latest a.row").first, two_up)
    pressed(page.locator("#bar").get_by_role("link", name="Gastos"), over_menu)
    page.goto(f"{url}#contas")
    pressed(page.locator(".tabs a").nth(1), two_up)
    bill = page.locator(".row:has(> a)").first
    pressed(bill.locator("> a"), two_up, bill)
    page.goto(f"{url}#gasto")
    page.locator("#category-choice").click()
    pressed(page.get_by_role("option", name="Comidas e lanches"), over_menu)


def case_fields_alike(page, url):
    """In a form's card every field has one width and what is typed has the well's fill, and the big value shows a pencil."""
    read = """() => [...document.querySelectorAll("#page form .card .row > :is(input:not(.switch), .well, textarea), #page form .card .choice")].filter(e => e.getBoundingClientRect().width)
      .map(e => [e.getBoundingClientRect().width, e.matches(".choice") ? "menu" : getComputedStyle(e).backgroundColor])"""
    for name, count in (("gasto", 5), ("conta/rent", 4), ("entrada", 3), ("meta/trip", 3)):
        page.goto(f"{url}#{name}")
        expect(page.locator("#page .value svg")).to_be_visible()
        for width, height in SIZES:
            page.set_viewport_size({"width": width, "height": height})
            fields = page.evaluate(read)
            assert len(fields) == count and all(size == 152 and fill in ("menu", "rgb(13, 14, 23)") for size, fill in fields), (name, width, fields)
            assert page.evaluate(FIT) == [], (name, width)
        sides = page.evaluate("""() => [...document.querySelectorAll("#page form .card .row > input:not(.switch), #page form .card .well:not(.number) > input")].map(e => getComputedStyle(e).textAlign)""")
        assert sides and set(sides) <= {"left", "start"}, (name, sides)


def case_long_place(page, url):
    """A long shop name grows its field instead of hiding its end, and Enter saves it as one line."""
    page.goto(f"{url}#gasto")
    place = page.get_by_label("Onde")
    size = "e => [e.offsetHeight, e.scrollHeight <= e.clientHeight, e.offsetWidth]"
    place.fill("Padaria")
    assert place.evaluate(size) == [40, True, 152], place.evaluate(size)
    for width, height in SIZES:
        page.set_viewport_size({"width": width, "height": height})
        place.fill("MERCADINHO PRIMAVERA LTDA")
        assert place.evaluate(size) == [84, True, 152], (width, place.evaluate(size))
        assert page.evaluate(FIT) == [] and page.evaluate(LOOSE) == [], width
    page.set_viewport_size({"width": 390, "height": 844})
    place.fill("Mercadinho\nPrimavera")
    expect(place).to_have_value("Mercadinho Primavera")
    page.get_by_label("Valor em reais").fill("12,00")
    place.press("Enter")
    expect(page.locator("#toast")).to_contain_text("Gasto salvo: R$ 12,00")
    expect(section(page, "Últimas compras").locator(".row").first).to_contain_text("Mercadinho Primavera")


def case_typed_wrong(page, url):
    page.goto(f"{url}#conta")
    page.get_by_label("Valor em reais").fill("1.000,00")
    page.get_by_label("Nome").fill("   ")
    page.get_by_role("button", name="Salvar").click()
    expect(page.get_by_role("alert")).to_have_text("Preencha este campo")
    page.goto(f"{url}#compra/visit-9")
    page.locator("#page .row").first.click()
    page.locator("#product").get_by_label("Produto", exact=True).fill("")
    page.get_by_role("button", name="Trocar produto").click()
    expect(page.get_by_role("alert")).to_be_visible()
    page.keyboard.press("Escape")
    page.locator("#page .row").first.click()
    expect(page.locator("#product").get_by_label("Produto", exact=True)).to_be_visible()
    expect(page.get_by_role("alert")).to_have_count(0)


def case_narrow(page, url):
    page.add_init_script(SLOW_CAMERA)
    page.set_viewport_size({"width": 320, "height": 640})
    fits = "document.documentElement.scrollWidth <= innerWidth"
    page.goto(f"{url}#entrada")
    page.get_by_label("Valor em reais").fill("999.999,99")
    choose(page, "Tipo", "Outra")
    page.get_by_label("Nome").fill("Pneumoultramicroscopicossilicovulcanocon")
    assert page.evaluate(fits), "a large value scrolls the page sideways"
    page.get_by_role("button", name="Salvar").click()
    page.get_by_role("link", name="Pneumo").click()
    assert page.evaluate(fits), "a long name scrolls its page sideways"
    page.goto(f"{url}#meta")
    page.get_by_label("Valor em reais").fill("100,00")
    page.get_by_label("Nome").fill("Pneumoultramicroscopicossilicovulcanocon")
    page.get_by_role("button", name="Salvar").click()
    expect(page.locator("h1")).to_have_text("Guardado")
    assert page.evaluate(fits), "a long goal scrolls the page sideways"
    page.set_viewport_size({"width": 640, "height": 360})
    page.goto(f"{url}#ler")
    page.reload()
    for name in ("Foto ou arquivo", "Digitar chave"):
        assert inside(page, shown(page.get_by_role("button", name=name))), (name, "is cut on a short screen")
    page.set_viewport_size({"width": 390, "height": 844})
    page.goto(f"{url}#gasto")
    page.evaluate("document.querySelector('#toast').innerHTML = '<span>x</span>'; document.querySelector('#toast').classList.add('on')")
    toast, save = page.locator("#toast").bounding_box(), page.get_by_role("button", name="Salvar gasto").bounding_box()
    assert toast["y"] + toast["height"] <= save["y"], "the notice covers Salvar gasto"


def case_cannot_start(page, url):
    broken = "export const connect = () => new Promise((_, fail) => setTimeout(fail, 300, new TypeError('Failed to fetch dynamically imported module')));"
    page.context.route("**/src/firebase.js", lambda route: route.fulfill(body=broken, content_type="text/javascript"))
    page.reload(wait_until="commit")
    expect(page.get_by_label("Abrindo")).to_be_visible()
    expect(page.locator("h1")).to_have_text("O app não carregou. Confira a internet")
    page.context.unroute("**/src/firebase.js")
    page.get_by_role("button", name="Tentar de novo").click()
    expect(page.locator("#bar")).to_be_visible()


def case_opening(page, url):
    """The moon covers the sun even when the app loads first, a tap skips the rest, and the eclipse lands on the moon at the top of Início."""
    slow = "export const connect = () => new Promise((done) => setTimeout(done, 1500, null));"
    page.context.route("**/src/firebase.js", lambda route: route.fulfill(body=slow, content_type="text/javascript"))
    opening = page.locator("#opening")
    sky = "document.querySelector('#opening canvas').toDataURL()"
    page.reload(wait_until="commit")
    expect(page.get_by_label("Abrindo")).to_be_visible()
    page.wait_for_timeout(300)
    first = page.evaluate(sky)
    page.wait_for_timeout(200)
    assert page.evaluate(sky) != first, "the sky stands still"
    page.wait_for_function("document.querySelector('#opening.leaving')")
    top = page.locator(".top .moon")
    landing = page.evaluate("""() => new Promise(done => { const moon = document.querySelector("#opening .eclipse"); let last; const watch = () => { if (!moon.isConnected) return done(last); const r = moon.getBoundingClientRect(); last = [r.x, r.y, r.width]; requestAnimationFrame(watch); }; watch(); })""")
    expect(opening).to_have_count(0)
    expect(top).to_be_visible()
    rest = top.bounding_box()
    assert abs(landing[0] - rest["x"]) < 12 and abs(landing[1] - rest["y"]) < 12 and landing[2] < 48, (landing, rest)
    page.context.unroute("**/src/firebase.js")
    page.reload(wait_until="commit")
    hint = opening.locator(".skip")
    expect(hint).to_have_text("Clique para pular")
    box = hint.bounding_box()
    assert box["y"] + box["height"] <= 844 and hint.evaluate("e => e.scrollWidth <= innerWidth"), box
    lasted = page.evaluate("""() => new Promise(done => { const from = performance.now(); const watch = () => document.querySelector("#opening:not(.leaving)") ? requestAnimationFrame(watch) : done(performance.now() - from); watch(); })""")
    assert lasted > 500, "the eclipse is cut short"
    expect(opening).to_have_count(0)
    for skip in (lambda: opening.click(position={"x": 30, "y": 60}), lambda: page.keyboard.press("Enter")):
        page.reload(wait_until="commit")
        expect(hint).to_be_visible()
        skip()
        page.wait_for_function("!document.querySelector('#opening:not(.leaving)')", timeout=300)
        expect(page.locator("h1, .top b").first).to_be_visible()
        expect(opening).to_have_count(0)
    page.context.route("**/src/firebase.js", lambda route: route.fulfill(body=slow, content_type="text/javascript"))
    page.set_viewport_size({"width": 1440, "height": 900})
    page.emulate_media(reduced_motion="reduce")
    page.reload(wait_until="commit")
    expect(opening).to_be_visible()
    page.wait_for_timeout(300)
    first = page.evaluate(sky)
    page.wait_for_timeout(200)
    assert page.evaluate(sky) == first and not page.evaluate("document.querySelector('#opening').getAnimations({ subtree: true }).length"), "reduced motion still moves"
    expect(opening).to_have_count(0)
    expect(page.locator("#side")).to_be_visible()


SIZES = ((360, 640), (390, 844), (600, 960), (820, 1180), (1024, 768), (1280, 800), (1920, 1080))
CASES = {f"fit-{width}": functools.partial(check_fit, width, height) for width, height in SIZES}
CASES |= {f"gate-{width}": functools.partial(check_gate_fit, width, height) for width, height in SIZES}
CASES |= {name[5:]: check for name, check in list(globals().items()) if name.startswith("case_")}
# The sample house has a bill for tomorrow, which on the last day of a month is no longer this month's.
MID_MONTH = {"changing_bill", "keyboard", "motion", "pix_for_bill"}


class Server(http.server.ThreadingHTTPServer):
    # A page asks for all its modules at once, and the default queue of 5 refuses some of them.
    request_queue_size = 128

    def handle_error(self, *args):
        """A page that moves on drops its open requests; a request it still needs shows up in requestfailed."""


def run_case(name, url):
    errors = []
    with sync_playwright() as p:
        browser = p.chromium.launch(channel="msedge" if sys.platform == "win32" else "chrome", headless=True, args=[
            "--headless=new", "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", f"--use-file-for-fake-video-capture={PICTURE}"])
        page = browser.new_context(viewport={"width": 390, "height": 844}).new_page()
        page.set_default_timeout(4000)
        # Every other case starts past the opening, the way a person does: with a tap.
        if name != "opening":
            page.add_init_script("""new MutationObserver(() => document.querySelector("#opening.ready:not(.leaving)")?.click()).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ["class"] })""")
        # The label reader is a download of its own, so only the case about it opens the real one.
        if name != "shelf_label_read":
            page.context.route("**/src/label-worker.js", lambda route: route.fulfill(body="postMessage({ failed: 'left out of this test' })", content_type="text/javascript"))
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.on("requestfailed", lambda request: "ERR_ABORTED" not in request.failure and errors.append(f"{request.failure} {request.url}"))
        page.on("response", lambda response: response.status >= 400 and "favicon" not in response.url and errors.append(f"{response.status} {response.url}"))
        try:
            if name in MID_MONTH:
                page.clock.set_fixed_time("2026-12-17T12:00:00")
            page.goto(url)
            CASES[name](page, url)
            assert not errors, errors
            return f"ok {name}"
        except Exception as error:
            return f"FAIL {name} {type(error).__name__} {str(error)[:600]} {errors}"
        finally:
            browser.close()


def main():
    chosen = [name for name in CASES if len(sys.argv) < 2 or name in sys.argv[1:]]
    server = Server(("127.0.0.1", 0), functools.partial(Quiet, directory=ROOT))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    url = f"http://127.0.0.1:{server.server_port}/"
    with ThreadPoolExecutor(4) as pool:
        results = []
        for done in as_completed([pool.submit(run_case, name, url) for name in chosen]):
            results.append(done.result())
            print(results[-1], flush=True)
    passed = sum(result.startswith("ok") for result in results)
    print(f"{passed}/{len(chosen)} screen cases passed")
    return 0 if chosen and passed == len(chosen) else 1


if __name__ == "__main__":
    sys.exit(main())

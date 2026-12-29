"""Use the app in a headless browser at phone sizes and check what each tap does. Usage: screens.py [case]"""
import functools
import http.server
import re
import sys
import threading
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).parent.parent
FIT = """() => [...document.querySelectorAll("body *")].filter(e => { const r = e.getBoundingClientRect();
  return r.width && !e.closest(".hidden, svg, datalist") && (r.right > innerWidth + 1 || r.left < -1) }).map(e => e.className || e.tagName)"""
COVERED = """() => { scrollTo(0, 1e6); const last = [...document.querySelectorAll("#page > *:not(form), #page form > *:not(.foot)")].filter(e => !e.matches(".foot, datalist")).at(-1);
  const under = [...document.querySelectorAll("#bar:not([hidden]), .foot")].map(e => e.getBoundingClientRect().top);
  return last.getBoundingClientRect().bottom <= Math.min(...under) }"""


class Quiet(http.server.SimpleHTTPRequestHandler):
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


def case_fit(page, url):
    for size in ({"width": 360, "height": 640}, {"width": 390, "height": 844}, {"width": 1280, "height": 800}):
        page.set_viewport_size(size)
        for name in ("inicio", "compras", "estoque", "nota", "gasto", "tetos"):
            page.goto(f"{url}#{name}")
            page.reload()
            assert page.evaluate(FIT) == [], (size, name, page.evaluate(FIT))
            assert page.evaluate(COVERED), (size, name, "content ends under the bottom bar")


def case_home(page, url):
    expect(section(page, "Tetos").locator(".cap")).to_have_count(4)
    expect(section(page, "Últimas compras").locator(".row")).to_have_count(2)
    page.locator("a.card").click()
    expect(page.get_by_role("heading", name="Tetos")).to_be_visible()


def case_receipt(page, url):
    before = month_total(page)
    add(page, "Ler nota")
    fresh = section(page, "Nomes novos nesta loja")
    expect(fresh.locator(".row")).to_have_count(2)
    fresh.get_by_role("button", name="Trocar: Salgadinho").click()
    page.get_by_label("Produto", exact=True).fill("Pão")
    page.get_by_label("Categoria").select_option("Mercado")
    page.get_by_role("button", name="Trocar produto").click()
    expect(fresh).to_contain_text("SALG ASSADO, Mercado")
    page.get_by_role("button", name="Salvar R$ 180,00").click()
    expect(page.locator("#toast")).to_contain_text("Compra salva")
    assert abs(month_total(page) - before - 180) <= 1
    tab(page, "Estoque")
    expect(section(page, "Tem em casa")).to_contain_text("Pão")
    expect(page.locator("main")).not_to_contain_text("Lâmpada")
    add(page, "Ler nota")
    expect(section(page, "Nomes novos nesta loja")).to_have_count(0)
    page.get_by_role("button", name="Pão").click()
    expect(page.get_by_label("Produto", exact=True)).to_have_value("Pão")
    page.keyboard.press("Escape")
    saved = before + 180
    page.get_by_role("button", name="Salvar R$").click()
    expect(page.locator("#toast")).to_contain_text("já estava salva")
    assert abs(month_total(page) - saved) <= 1, "the same receipt counted twice"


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
    expect(page.locator("#expense").get_by_label("Categoria")).to_have_value("Lanches")
    page.get_by_label("Onde").fill("<b>Bar</b>")
    save.click()
    assert month_total(page) - before == 45
    expect(section(page, "Últimas compras")).to_contain_text("<b>Bar</b>")


def case_purchases(page, url):
    tab(page, "Compras")
    everything = page.locator("#purchases .row").count()
    page.get_by_role("searchbox").fill("cafe")
    expect(page.locator("#purchases .row")).to_have_count(2)
    page.get_by_role("searchbox").fill("xyz")
    expect(page.locator("#purchases")).to_contain_text("Nada encontrado para “xyz”")
    page.get_by_role("button", name="Limpar pesquisa").click()
    expect(page.locator("#purchases .row")).to_have_count(everything)


def case_stock(page, url):
    tab(page, "Estoque")
    out = section(page, "Acabou")
    page.get_by_role("button", name="Acabou: Café").click()
    expect(out).to_contain_text("Café")
    page.get_by_role("button", name="Desfazer").click()
    expect(out).not_to_contain_text("Café")
    page.get_by_role("button", name="Comprei: Sabão em pó").click()
    expect(section(page, "Tem em casa")).to_contain_text("Sabão em pó")


def case_caps(page, url):
    page.goto(f"{url}#tetos")
    page.get_by_label("Teto de Higiene").fill("1000")
    expect(page.get_by_label("Teto de Higiene")).to_have_value("1.000")
    page.get_by_label("Teto de Lanches").fill("")
    page.get_by_label("Teto de Casa").fill("80")
    page.get_by_role("button", name="Salvar tetos").click()
    caps = section(page, "Tetos")
    expect(caps).to_contain_text("Casa")
    expect(caps).not_to_contain_text("Lanches")
    expect(caps).not_to_contain_text("Passou")


def case_navigation(page, url):
    tab(page, "Compras")
    add(page, "Lançar gasto")
    page.get_by_role("button", name="Voltar").click()
    expect(page.get_by_role("heading", name="Compras")).to_be_visible()
    page.get_by_role("button", name="Adicionar").click()
    page.mouse.click(195, 100)
    expect(page.locator("#add")).to_be_hidden()


CASES = {name[5:]: check for name, check in list(globals().items()) if name.startswith("case_")}


def main():
    chosen = {name: check for name, check in CASES.items() if len(sys.argv) < 2 or name == sys.argv[1]}
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=ROOT))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    url = f"http://127.0.0.1:{server.server_port}/"
    failed = 0
    with sync_playwright() as p:
        browser = p.chromium.launch(channel="msedge" if sys.platform == "win32" else "chrome", headless=True, args=["--headless=new"])
        for name, check in chosen.items():
            page = browser.new_page(viewport={"width": 390, "height": 844})
            page.set_default_timeout(4000)
            errors = []
            page.on("pageerror", lambda error, errors=errors: errors.append(str(error)))
            page.on("response", lambda response, errors=errors: response.status >= 400 and "favicon" not in response.url and errors.append(f"{response.status} {response.url}"))
            page.goto(url)
            try:
                check(page, url)
                assert not errors, errors
                print("ok", name)
            except AssertionError as error:
                failed += 1
                print("FAIL", name, str(error)[:600], errors)
            except Exception as error:
                failed += 1
                print("FAIL", name, type(error).__name__, str(error)[:600], errors)
            page.close()
        browser.close()
    print(f"{len(chosen) - failed}/{len(chosen)} screen cases passed")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())

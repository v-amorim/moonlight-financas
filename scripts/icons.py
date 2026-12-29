"""Draw the PNG icons from assets/icon.svg."""
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

ASSETS = Path(__file__).parent.parent / "assets"
# The phone cuts the corners of these two by itself, so their dark square goes to the edge.
WHOLE = {"apple-touch-icon": 180, "icon-maskable-512": 512}
ROUNDED = {"icon-192": 192, "icon-512": 512}

svg = (ASSETS / "icon.svg").read_text(encoding="utf-8")
with sync_playwright() as p:
    browser = p.chromium.launch(channel="msedge" if sys.platform == "win32" else "chrome", headless=True, args=["--headless=new"])
    page = browser.new_page()
    for name, size in (WHOLE | ROUNDED).items():
        page.set_viewport_size({"width": size, "height": size})
        page.set_content(f"<style>body{{margin:0}}svg{{display:block}}</style>{svg.replace(' rx="114"', '') if name in WHOLE else svg}")
        page.screenshot(path=ASSETS / f"{name}.png", omit_background=name in ROUNDED)
    browser.close()

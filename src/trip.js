import { isOnlineKey } from "../worker/src/nfce.js";
import { numberField } from "./fields.js";
import { daysBetween, money, sizeText } from "./format.js";
import { html } from "./html.js";
import { lastPriceText } from "./market-pages.js";
import { addItem, changeLine, checkReceipt, emptyCart, isScaleCode, removeLine } from "./market.js";

const CART = "moonlight-financas:cart";
const MOST = 99;
const $ = (selector) => document.querySelector(selector);
const digitsOf = (text) => Number(text.replace(/\D/g, ""));

// One visit to a shop. The cart stays on this device until the receipt is saved, and a new day starts an empty one.
export function createTrip({ store, today, redraw, toast }) {
  let asked = null;
  const load = () => JSON.parse(localStorage.getItem(CART)) ?? { date: today(), ...emptyCart() };
  const keep = (cart) => localStorage.setItem(CART, JSON.stringify({ ...cart, date: today() }));

  function cart() {
    const kept = load();
    return kept.date === today() ? kept : emptyCart();
  }

  function tick(name, on) {
    const item = store.shoppingList(today()).find((entry) => entry.name.toLowerCase() === name.toLowerCase());
    if (item && item.ticked !== on) store.tick(item.name, on, today());
  }

  function change(next, message, name, isIn) {
    const before = cart();
    const wasTicked = store.shoppingList(today()).some((entry) => entry.name.toLowerCase() === name.toLowerCase() && entry.ticked);
    keep(next);
    tick(name, isIn);
    redraw();
    toast(message, () => {
      keep(before);
      tick(name, wasTicked);
    });
  }

  function put({ ean, name, productId }, unitCents, quantity) {
    if (ean) store.learnCode(ean, { name, cents: unitCents, date: today() });
    const { cart: next, line } = addItem(cart(), { id: crypto.randomUUID(), name, productId, ean, quantity, unit: "un", unitCents, addedAt: Date.now() });
    // The price just read on the shelf corrects the one typed before.
    change(changeLine(next, line.id, { unitCents }), `No carrinho: ${name}`, name, true);
  }

  const typed = () => ({ name: asked.name || $("#take-name").value.trim(), cents: digitsOf($("#take-price").value), quantity: Math.min(MOST, Math.max(1, digitsOf($("#take-quantity").value))) });

  function showTotal() {
    const { name, cents, quantity } = typed();
    const button = $("#take .go");
    button.textContent = `${asked.line ? "Trocar" : "Pôr no carrinho"}, R$ ${money(cents * quantity)}`;
    button.disabled = !cents || !name;
  }

  // The code of a shop's own scale changes with the weight, so it names nothing.
  function ask({ ean = null, name = "", line = null }) {
    const known = store.shelfItem({ ean, name });
    asked = { ean: ean && isScaleCode(ean) ? null : ean, name: known.name, productId: known.productId, line };
    const { last, size } = known;
    const cents = line?.unitCents ?? (last && !last.byWeight ? last.cents : 0);
    $("#take-title").textContent = [known.name || "Produto novo", sizeText(size)].filter(Boolean).join(", ");
    $("#take-name").value = "";
    $("#take-named").hidden = Boolean(known.name);
    $("#take-price").value = money(cents);
    $("#take-count").innerHTML = html`<span>Quantidade</span>${numberField({ id: "take-quantity", name: "quantity", value: line?.quantity ?? 1, min: 1, max: MOST })}`;
    $("#take-last").textContent = last ? lastPriceText(last, today()) : "";
    $("#take .remove").hidden = !line;
    showTotal();
    const dialog = $("#take");
    dialog.returnValue = "";
    dialog.onclose = finish;
    dialog.showModal();
    (known.name ? (cents ? $("#take .go") : $("#take-price")) : $("#take-name")).focus();
  }

  function finish() {
    const { returnValue } = $("#take");
    const { name, cents, quantity } = typed();
    const { line } = asked;
    if (returnValue === "remove") change(removeLine(cart(), line.id), `Fora do carrinho: ${name}`, name, false);
    else if (returnValue !== "take" || !cents || !name) return;
    else if (line) change(changeLine(cart(), line.id, { quantity, unitCents: cents }), `Trocado: ${name}`, name, true);
    else put({ ...asked, name }, cents, quantity);
  }

  for (const event of ["input", "change"]) $("#take").addEventListener(event, showTotal);

  return {
    cart,
    ask,
    correct(id) {
      const line = cart().lines.find((other) => other.id === id);
      ask({ name: line.name, line });
    },

    // How the receipt differs from the cart, or null when it is of another shop or day.
    check(receipt) {
      const kept = load();
      const days = daysBetween(kept.date, receipt.issuedAt.slice(0, 10));
      if (!kept.lines.length || isOnlineKey(receipt.key) || days < 0 || days > 1) return null;
      const { findings } = checkReceipt(kept, receipt, { productOf: store.productOf(receipt) });
      const untouched = new Set(findings.filter(({ kind, items }) => kind === "missing" && !items.length).flatMap(({ lineIds }) => lineIds));
      return untouched.size === kept.lines.length ? null : { cart: kept, findings };
    },
    end: () => localStorage.removeItem(CART)
  };
}

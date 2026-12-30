import { CATEGORIES } from "./categories.js";
import { money, reais, sizeText } from "./format.js";
import { html, icon } from "./html.js";
import { suggestions } from "./insights.js";
import { amount, card, linkRow, panel, section } from "./parts.js";

export function listTotal(items) {
  const total = items.reduce((all, item) => all + (item.cents ?? 0), 0);
  return html`<div><div class="mute">Deve custar</div><div class="big">${reais(total)}</div></div>
    <div class="end"><b>${items.filter((item) => item.ticked).length} de ${items.length}</b><span class="mute">no carrinho</span></div>`;
}

const listRow = ({ name, size, cents, ticked }) => html`<label class="row"><input type="checkbox" class="tick" name="tick" value="${name}" ${ticked && "checked"}>
  <span>${name}${size && ` ${sizeText(size)}`}</span>${cents !== null && amount(cents)}</label>`;

const perSize = (size) => (size.unit === "un" && size.amount === 1 ? "unidade" : sizeText(size));

function tipsPanel({ shops, amounts }) {
  const tip = ({ productId, name, category }, sub) => linkRow(`item/${productId}`, name, icon("next"), sub, category);
  return shops.length + amounts.length > 0 && panel("Sugestões", [
    ...shops.map((entry) => tip(entry, html`Mais barato em ${entry.place}<br>R$ ${money(entry.lessCents)} a menos por ${perSize(entry.size)}`)),
    ...amounts.map((entry) => tip(entry, html`Tem faltado antes do dia<br>Compre ${entry.better} em vez de ${entry.count}`))
  ], "tips");
}

export function listPage(store, today, isShopping = false) {
  const items = store.shoppingList(today);
  const groups = Map.groupBy(items, (item) => item.category);
  return html`<h1>Lista de compras</h1>
    <div class="hero" id="list-total">${listTotal(items)}</div>
    <button type="button" class="btn go trip" data-go="mercado">${icon("cart")}${isShopping ? "Continuar" : "Começar"} compra</button>
    ${tipsPanel(suggestions(store, today))}
    <form id="list" class="stack">
      <input class="field" name="item" data-suggest="products" role="combobox" aria-autocomplete="list" aria-expanded="false" placeholder="Adicionar item" aria-label="Adicionar item" autocomplete="off" enterkeyhint="done">
    </form>
    ${items.length
      ? html`<div class="columns">${CATEGORIES.filter((name) => groups.has(name)).map((name) => section(name, card(groups.get(name).map(listRow))))}</div>`
      : html`<div class="empty"><p>Nada para comprar</p></div>`}`;
}

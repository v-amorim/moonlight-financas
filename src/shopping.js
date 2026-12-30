import { CATEGORIES } from "./categories.js";
import { reais, sizeText } from "./format.js";
import { html, icon } from "./html.js";
import { amount, card, section } from "./parts.js";

export function listTotal(items) {
  const total = items.reduce((all, item) => all + (item.cents ?? 0), 0);
  return html`<div><div class="mute">Deve custar</div><div class="big">${reais(total)}</div></div>
    <div class="end"><b>${items.filter((item) => item.ticked).length} de ${items.length}</b><span class="mute">no carrinho</span></div>`;
}

const listRow = ({ name, size, cents, ticked }) => html`<label class="row"><input type="checkbox" class="tick" name="tick" value="${name}" ${ticked && "checked"}>
  <span>${name}${size && ` ${sizeText(size)}`}</span>${cents !== null && amount(cents)}</label>`;

export function listPage(store, today, isShopping = false) {
  const items = store.shoppingList(today);
  const groups = Map.groupBy(items, (item) => item.category);
  return html`<h1>Lista de compras</h1>
    <div class="hero" id="list-total">${listTotal(items)}</div>
    <button type="button" class="btn go trip" data-go="mercado">${icon("cart")}${isShopping ? "Continuar" : "Começar"} compra</button>
    <form id="list" class="stack">
      <input class="field" name="item" data-suggest="products" role="combobox" aria-autocomplete="list" aria-expanded="false" placeholder="Adicionar item" aria-label="Adicionar item" autocomplete="off" enterkeyhint="done">
    </form>
    ${items.length
      ? html`<div class="columns">${CATEGORIES.filter((name) => groups.has(name)).map((name) => section(name, card(groups.get(name).map(listRow))))}</div>`
      : html`<div class="empty"><p>Nada para comprar</p></div>`}`;
}

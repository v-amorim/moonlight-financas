import { priceChart } from "./charts.js";
import { longDate, money } from "./format.js";
import { html, icon, tile } from "./html.js";
import { amount, big, card, head, panel, row, section } from "./parts.js";

export const BASES = { g: { name: "quilo", short: "kg" }, ml: { name: "litro", short: "L" }, un: { name: "unidade", short: "un" } };

function lineSum({ quantity, soldBy, unitPrice }) {
  const weight = soldBy.toLowerCase() === "un" ? "" : ` ${soldBy.toLowerCase()}`;
  return `${quantity.toLocaleString("pt-BR", { maximumFractionDigits: 3 })}${weight} × ${money(unitPrice * 100)}`;
}

export function purchasePage({ store, date, totalCents, lines }, today) {
  const discount = lines.reduce((all, line) => all + (line.fullCents ?? line.cents), 0) - totalCents;
  return html`${head(store)}
    ${big(longDate(date, today), `R$ ${money(totalCents)}`, discount > 0 && `Desconto de R$ ${money(discount)} já dividido entre os itens`)}
    ${card(lines.map((line, index) => html`<button type="button" class="row" data-fix="${index}">${tile(line.category)}<span>${line.name ?? line.category}${line.productId && html`<small>${lineSum(line)}</small>`}</span>${amount(line.cents)}</button>`))}
    <div class="foot"><button type="button" class="btn remove" data-remove-purchase>${icon("trash")}${lines[0].productId ? "Apagar compra" : "Apagar gasto"}</button></div>`;
}

export function pricePage({ product, unit, entries, stores }, today) {
  if (!entries.length) return html`${head(product.name)}<div class="empty"><p>Nenhuma compra deste item</p></div>`;
  const last = entries.at(-1);
  const { name, short } = BASES[unit];
  return html`${head(product.name)}
    ${big(`Último preço por ${name}`, `R$ ${money(last.cents)}`, `${last.store}, ${longDate(last.date, today).toLowerCase()}`)}
    ${entries.length > 1 && panel(`Preço por ${name}`, priceChart(entries))}
    ${section("Onde você pagou menos", card(stores.map(({ store, date, cents }) => row(store, html`<span class="num">${money(cents)} por ${short}</span>`, longDate(date, today)))))}`;
}

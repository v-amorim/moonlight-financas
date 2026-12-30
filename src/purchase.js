import { isKey } from "../worker/src/nfce.js";
import { savedPayment } from "./cards.js";
import { priceChart } from "./charts.js";
import { longDate, money, reais } from "./format.js";
import { html, icon, tile } from "./html.js";
import { amount, big, card, head, panel, plural, row, section } from "./parts.js";
import { recordQuestion } from "./statement-pages.js";
import { isPix } from "./statements.js";

export const BASES = { g: { name: "quilo", short: "kg" }, ml: { name: "litro", short: "L" }, un: { name: "unidade", short: "un" } };

function lineSum({ quantity, soldBy, unitPrice }) {
  const weight = soldBy.toLowerCase() === "un" ? "" : ` ${soldBy.toLowerCase()}`;
  return `${quantity.toLocaleString("pt-BR", { maximumFractionDigits: 3 })}${weight} × ${money(unitPrice * 100)}`;
}

const LIST = new Intl.ListFormat("pt-BR");

// What the total holds besides the items' own prices, which each line already carries.
function sharedText(freight, tax, discount) {
  const parts = [["frete", freight], ["seguro e taxas", tax], ["desconto", discount]].filter(([, cents]) => cents > 0).map(([name, cents]) => `${name} de R$ ${money(cents)}`);
  const text = LIST.format(parts);
  return text && `${text.charAt(0).toUpperCase()}${text.slice(1)} já ${parts.length > 1 ? "divididos" : "dividido"} entre os itens`;
}

// Saved from the key alone: its id is the key, and only the note's file brings the items.
export const lacksItems = ({ id, lines }) => isKey(id) && !lines[0].productId;
export const fileRow = (name, sub) => card(row(name, html`<button type="button" class="btn small" data-file aria-label="Enviar o PDF ou o XML da nota">Enviar</button>`, sub));

const originOf = ({ kind, id, isNote }) => (kind === "bill" ? "Conta" : isPix(id) ? "Pix" : isNote || isKey(id) ? "Nota" : "Gasto");

// Asked right after saving, or later from Início. The purchase asked about comes first.
export function samePage(id, { records }, today, isJustSaved) {
  const [asked, other] = records[0].id === id ? records : [...records].reverse();
  const { ask, yes, no } = recordQuestion[other.kind];
  const button = (text, answer, kind = "") => html`<button type="button" class="btn ${kind}" data-same="${id} ${answer}">${text}</button>`;
  return html`${head(!isJustSaved ? "Para decidir" : originOf(asked) === "Nota" ? "Compra salva" : "Gasto salvo")}
    ${panel(ask, html`${[asked, other].map((record) => row(record.name, amount(record.cents), `${originOf(record)}, ${longDate(record.date, today).toLowerCase()}`))}
      <div class="twin answers">${button(no, "no")}${button(yes, "yes", "go")}</div>`)}`;
}

const HINTS = { Pix: "Pode ser igual a um Pix", Conta: "Pode ter pago uma conta" };

// One row per purchase: answering its first question brings the next one.
export const sameRows = (pairs) => [...Map.groupBy(pairs, ({ records }) => records[0].id).values()].map(([{ records: [{ id, name }, other] }]) =>
  row(name, html`<button type="button" class="btn small" data-go="mesma/${id}" aria-label="Conferir: ${name}">Conferir</button>`, HINTS[originOf(other)] ?? "Pode estar repetido"));

const joinedCard = (id, joined, today) => card(joined.map((other, i) =>
  row(isPix(other.id) ? "Pago por Pix" : "Junto com outro gasto", i === 0 && html`<button type="button" class="btn small" data-separate="${id}">Separar</button>`, longDate(other.date, today))));

// `cards` comes only for a purchase that may have been paid with one.
export function purchasePage(purchase, today, joined = [], cards = null, voucherPart = null) {
  const { store, date, totalCents, freightCents = 0, taxCents = 0, lines } = purchase;
  const discount = lines.reduce((all, line) => all + (line.fullCents ?? line.cents), freightCents + taxCents) - totalCents;
  return html`${head(store)}
    ${big(longDate(date, today), `R$ ${money(totalCents)}`, sharedText(freightCents, taxCents, discount))}
    ${card(lines.map((line, index) => html`<button type="button" class="row" data-fix="${index}">${tile(line.category)}<span>${line.name ?? line.category}${line.productId && html`<small>${lineSum(line)}</small>`}</span>${amount(line.cents)}</button>`))}
    ${joined.length > 0 && joinedCard(purchase.id, joined, today)}
    ${lacksItems(purchase) && fileRow("Faltam os itens", "Vêm no PDF ou no XML da nota")}
    ${cards && savedPayment(purchase, cards)}${voucherPart}
    <div class="foot"><button type="button" class="btn remove" data-remove-purchase>${icon("trash")}${lines[0].productId ? "Apagar compra" : "Apagar gasto"}</button></div>`;
}

const costNumbers = ({ days, perMonthCents }) => html`<div class="twin">
  <div><div class="big">${plural(days, "dia", "dias")}</div><div class="mute">dura, mais ou menos</div></div><div><div class="big">${reais(perMonthCents)}</div><div class="mute">por mês</div></div></div>`;

export function pricePage({ product, unit, entries, stores }, cost, today) {
  if (!entries.length) return html`${head(product.name)}<div class="empty"><p>Nenhuma compra deste item</p></div>`;
  const last = entries.at(-1);
  const { name, short } = BASES[unit];
  return html`${head(product.name)}
    ${big(`Último preço por ${name}`, `R$ ${money(last.cents)}`, `${last.store}, ${longDate(last.date, today).toLowerCase()}`)}
    ${cost && costNumbers(cost)}
    ${entries.length > 1 && panel(`Preço por ${name}`, priceChart(entries))}
    ${section("Onde você pagou menos", card(stores.map(({ store, date, cents }) => row(store, html`<span class="num">${money(cents)} por ${short}</span>`, longDate(date, today)))))}`;
}

import { choiceField, numberField } from "./fields.js";
import { addMonths, dateIn, daysBetween, dueName, longDate, money, monthName, monthOf, MONTHS, reais, shortDate } from "./format.js";
import { html, icon } from "./html.js";
import { creditCents, installmentsOf, invoiceMonth, invoicesIn } from "./installments.js";
import { amount, big, card as box, empty, flow, head, linkRow, section, sum } from "./parts.js";
import { ownerField, ownerLine, withOwner } from "./people.js";

export const NOT_CREDIT = "Pix ou débito";
export const CASH = "Dinheiro";
export const NO_CARD = "Sem cartão";
const lower = (month) => MONTHS[month.slice(5) - 1].toLowerCase();
const dayOf = (date) => Number(date.slice(8));

export const cardNamed = (store, name) => store.cards().find((card) => card.name === name);
const countsIn = (month) => `Conta em ${lower(month)}`;
export const fallsText = (card, date) => (card ? countsIn(invoiceMonth(card, date)) : "");

const installmentsRow = (installments, label = "Parcelas") => html`<label class="row"><span>${label}</span>
  ${numberField({ id: "installments", name: "installments", value: installments?.count ?? 1, min: 1, max: 48, unit: ["vez", "vezes"] })}</label>`;

const creditSection = (installments, name, falls) => section("Pagamento", box(html`${name && html`<label class="row"><span>Cartão<small id="falls">${falls}</small></span>${choiceField("card", name)}</label>`}
  ${installmentsRow(installments, name ? "Parcelas" : "Cartão de crédito")}`));

// A house with no card still says in how many times it paid the note.
export const notePayment = (installments, card, date) => creditSection(installments, card?.name, fallsText(card, date));

const savedFalls = (purchase, cards) => countsIn(installmentsOf(purchase, cards)[0]?.month ?? monthOf(purchase.date));

export const savedPayment = (purchase, cards) => creditSection(purchase.installments, cards.find(({ id }) => id === purchase.card)?.name ?? NO_CARD, savedFalls(purchase, cards));

// Two people may have the same kind of voucher, so the owner is part of what it is called.
export const voucherName = (store, voucher) => withOwner(store, voucher, "") ? `${voucher.name}, ${withOwner(store, voucher, "")}` : voucher.name;
export const voucherNamed = (store, name) => store.vouchers().find((voucher) => voucherName(store, voucher) === name);

export const paymentNames = (store) => [NOT_CREDIT, CASH, ...store.cards().map(({ name }) => name), ...store.vouchers().map((voucher) => voucherName(store, voucher))];
export const paymentNamed = (store, name) => ({ card: cardNamed(store, name)?.id, voucher: voucherNamed(store, name)?.id, cash: name === CASH || undefined });

function nameOfPayment(store, { cash, voucher, ...purchase }) {
  if (cash) return CASH;
  const paid = store.vouchers().find(({ id }) => id === voucher);
  if (voucher) return paid ? voucherName(store, paid) : "Escolher";
  return store.card(purchase.card)?.name ?? (creditCents(purchase) ? NO_CARD : NOT_CREDIT);
}

// No note says how a typed expense was paid, so any way of paying can be chosen.
export const typedPayment = (store, purchase) => section("Pagamento", box(html`<label class="row"><span>Pago com<small id="falls">${!purchase.cash && !purchase.voucher && savedFalls(purchase, store.cards())}</small></span>${choiceField("payment", nameOfPayment(store, purchase))}</label>
  ${creditCents(purchase) > 0 && installmentsRow(purchase.installments)}`));

// Asked only when more than one voucher may have paid.
export const voucherPayment = (store, able, chosen) => able.length > 1 && section("Pagamento", box(html`<label class="row"><span>Vale</span>
  ${choiceField("voucher", chosen ? voucherName(store, chosen) : "Escolher")}</label>`));

// The card of the last purchase that has one, since a house tends to repeat it.
export const lastCard = (store) => store.card(store.purchases().find(({ card }) => store.card(card))?.card) ?? store.cards()[0];

const closingOf = ({ closes, due }, month) => dateIn(due > closes ? month : addMonths(month, -1), closes);

function closingText(date, today) {
  if (date < today) return `Fechou ${monthOf(date) === monthOf(today) ? `dia ${dayOf(date)}` : `em ${shortDate(date)}`}`;
  return `Fecha ${daysBetween(today, date) < 7 ? `${dueName(date, today).toLowerCase()}, ` : ""}dia ${dayOf(date)}`;
}

function nextText(open, next) {
  if (open < next) return `Depois, em ${lower(next)}`;
  return `${open === next ? "Já aberta" : "Já fechada"}, a de ${lower(next)}`;
}

function drawnCard(store, { card, date, cents }, nextCents, today) {
  const month = monthOf(today);
  const next = addMonths(month, 1);
  const open = invoiceMonth(card, today);
  const of = html`<span class="hidden"> do ${card.name}</span>`;
  return html`<section class="bank">
    <div class="bank-card">
      <div><h2><a href="#cartao/${card.id}">${card.name}</a></h2><span class="bank-owner">${ownerLine(store, card)}</span></div>
      <a class="bank-sum" href="#fatura/${card.id}"><span>${open === month ? "Fatura aberta" : "Fatura fechada"} de ${lower(month)}${of}</span><b class="num">R$ ${money(cents)}</b></a>
      <div><span>${closingText(closingOf(card, month), today)} · ${date < today ? "venceu" : "vence"} ${shortDate(date)}</span><i class="bank-chip"></i></div>
    </div>
    <a class="bank-next" href="#fatura/${card.id}@${next}"><span>${nextText(open, next)}${of}</span><span class="num">R$ ${money(nextCents)}</span></a>
  </section>`;
}

export function cardsPage(store, today) {
  const cards = store.cards();
  if (!cards.length) return html`<h1>Cartões</h1>${empty("Nenhum cartão ainda", "cartao", "Novo cartão")}`;
  const month = monthOf(today);
  const invoices = invoicesIn(store.purchases(), month, cards);
  const nexts = invoicesIn(store.purchases(), addMonths(month, 1), cards);
  return html`<h1>Cartões</h1>
    <div class="split">${invoices.map((invoice, i) => drawnCard(store, invoice, nexts[i].cents, today))}</div>
    ${cards.length > 1 && html`<div class="bank-all"><span>As ${cards.length === 2 ? "duas" : cards.length} de ${lower(month)}</span><span class="num">R$ ${money(sum(invoices))}</span></div>`}
    <button type="button" class="btn" data-go="cartao">Novo cartão</button>`;
}

export function invoiceOfToday({ closes, due }, today) {
  const date = dateIn(invoiceMonth({ closes, due }, today), due);
  return `Compra de hoje entra na fatura de ${dayOf(date)} de ${lower(monthOf(date))}`;
}

export function cardForm(card, today, store) {
  const { id, name, closes, due } = card ?? { closes: 1, due: 8 };
  const day = (field, value) => numberField({ id: `${field}-day`, name: field, value, min: 1, max: 31 });
  return html`${head(card ? name : "Novo cartão")}
    <form id="credit-card" class="stack money" data-id="${id}">
      <div class="card">
        <label class="row">${icon("pen")}<span>Nome</span><input name="name" class="well" autocomplete="off" required pattern=".*\\S.*" maxlength="40" value="${name}"></label>
        <label class="row" for="closes-day">${icon("date")}<span>Fecha no dia<small>1 a 31</small></span>${day("closes", closes)}</label>
        <label class="row" for="due-day">${icon("bill")}<span>Vence no dia<small>1 a 31</small></span>${day("due", due)}</label>
        ${ownerField(store, card)}
      </div>
      <p class="mute" id="card-today">${invoiceOfToday({ closes, due }, today)}</p>
      <div class="foot"><button class="btn go">Salvar</button></div>
      ${id && html`<button type="button" class="btn remove" data-remove-money="card ${id}">${icon("trash")}Apagar cartão</button>`}
    </form>`;
}

const dueText = (date, today) => `${date < today ? "Venceu" : "Vence"} ${date === today ? "hoje" : `dia ${dayOf(date)}`}`;

export const invoiceRows = (store, invoices, today) => invoices.map(({ card, date, cents }) =>
  linkRow(`fatura/${card.id}`, `Fatura do ${card.name}`, flow("out", cents), ownerLine(store, card, dueText(date, today)), "card"));

// An invoice's address is its card, and its month when it is not this one.
export function findInvoice(store, address = "") {
  const [id, month] = address.split("@");
  const card = store.card(id);
  return card && (!month || /^\d{4}-(0[1-9]|1[0-2])$/.test(month)) ? { card, month } : null;
}

export function invoicePage(store, address, today) {
  const { card, month = monthOf(today) } = findInvoice(store, address);
  const [{ date, cents, entries }] = invoicesIn(store.purchases(), month, [card]);
  const charged = store.purchases().filter((purchase) => purchase.card === card.id && creditCents(purchase))
    .flatMap((purchase) => installmentsOf(purchase, [card]).map((installment) => installment.month));
  const known = [...charged, monthOf(today), addMonths(monthOf(today), 1)].sort();
  const turn = (count, label, picture, last) => html`<button type="button" data-invoice="${card.id}@${addMonths(month, count)}" aria-label="${label}" ${last && "disabled"}>${icon(picture)}</button>`;
  return html`${head(`Fatura do ${card.name}`)}
    <div class="turn">${turn(-1, "Fatura anterior", "back", month <= known[0])}<b aria-live="polite">${monthName(month, today)}</b>${turn(1, "Próxima fatura", "next", month >= known.at(-1))}</div>
    ${big(`${date < today ? "Venceu" : "Vence"} ${date === today ? "hoje" : `em ${dayOf(date)} de ${lower(month)}`}`, reais(cents))}
    ${entries.length ? box(entries.map(({ purchase, number, count, cents: part }) =>
      linkRow(`compra/${purchase.id}`, purchase.store, amount(part), `${longDate(purchase.date, today)}${count > 1 ? `, ${number} de ${count}` : ""}`, purchase.lines[0].category)))
      : html`<p class="mute">Nenhuma compra nesta fatura</p>`}`;
}

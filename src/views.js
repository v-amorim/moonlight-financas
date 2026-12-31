import { fallsText, NOT_CREDIT, notePayment } from "./cards.js";
import { CATEGORIES } from "./categories.js";
import { monthChart, moon, runningTotals, stars } from "./charts.js";
import { awaiting } from "./deadlines.js";
import { choiceField, dateField } from "./fields.js";
import { dateIn, dayName, daysInMonth, daysLeft, endsIn, longDate, money, monthName, monthOf, onDay, reais, shortDate, shortWeekday, sizeText, wholeReais } from "./format.js";
import { html, icon, tile } from "./html.js";
import { creditCents } from "./installments.js";
import { describeKey } from "./key.js";
import { averagePanel, duePanel } from "./money-pages.js";
import { plain } from "./names.js";
import { amount, card, empty, head, linkRow, minus, panel, plural, row, section, sum } from "./parts.js";
import { ownerField, ownerLine, peopleSection } from "./people.js";
import { BASES, fileRow } from "./purchase.js";
import { notesPanel } from "./scan-pages.js";
import { isDoubt } from "./statement-pages.js";
import { guessShop } from "./statements.js";

function capRow(name, spent, cap) {
  const left = roundReais(cap) - roundReais(spent);
  return html`<div class="cap"><div><span class="name">${tile(name)}${name}</span>${left < 0
    ? html`<span class="badge">Passou ${reais(-left)}</span>`
    : html`<span class="mute">Restam ${reais(left)}</span>`}</div>
    <div class="track"><i style="width:${Math.min(100, spent / cap * 100)}%"></i></div></div>`;
}

const mainCategory = ({ lines }) => lines.reduce((best, line) => (line.cents > best.cents ? line : best)).category;
const purchaseRow = (purchase, sub) => linkRow(`compra/${purchase.id}`, purchase.store, amount(purchase.totalCents), sub, mainCategory(purchase));

const stockButton = (action, label, { id, name }) =>
  html`<button type="button" class="btn small" data-${action}="${id}" aria-label="${label}: ${name}">${label}</button>`;
const outButton = (product) => stockButton("out", "Acabou", product);
const boughtButton = (product) => stockButton("bought", "Comprei", product);

function monthOverview({ total, left, capTotal, month, today, purchases }) {
  const totals = runningTotals(purchases, today);
  const chart = (kind, width, height) => monthChart(totals, capTotal, month, { kind, width, height });
  return html`<div class="overview">
    <div class="hero"><div><div class="mute">Gasto em ${monthName(month, today).toLowerCase()}</div><div class="big">${reais(total)}</div></div>
      ${capTotal > 0 && html`<div class="end"><b>${reais(Math.abs(left))}</b><span class="mute">${left < 0 ? "acima do teto" : "até o teto"}</span></div>`}</div>
    <div class="panel">${chart("narrow", 308, 128)}${chart("wide", 620, 216)}</div></div>`;
}

const moonLeft = ({ left, capTotal }) => moon(capTotal ? left / capTotal : 1);

function moonOverview(facts) {
  const { total, left, capTotal, month, today } = facts;
  const name = monthName(month, today).toLowerCase();
  const text = !capTotal ? `Gasto em ${name}` : `${left < 0 ? "acima do" : "ainda cabem no"} teto de ${name}`;
  return html`<div class="sky">${stars}${moonLeft(facts)}
    <div class="big">${reais(capTotal ? Math.abs(left) : total)}</div><div class="mute">${text}</div></div>`;
}

const firstSteps = (store) => panel("Comece por aqui", [linkRow("ler", "Ler a primeira nota", icon("next"), "", "scan"),
  !store.bills().length && linkRow("conta", "Cadastrar as contas do mês", icon("next"), "", "bill"),
  !store.incomes().length && linkRow("entrada", "Cadastrar as entradas", icon("next"), "", "wallet")]);

export function homePage(store, today, withMoon, notes) {
  const month = monthOf(today);
  const spent = store.spent(month);
  const caps = Object.entries(store.caps());
  const total = Object.values(spent).reduce((all, cents) => all + cents, 0);
  const capTotal = caps.reduce((all, [, cap]) => all + cap, 0);
  const left = caps.reduce((all, [name, cap]) => all + cap - (spent[name] ?? 0), 0);
  const tightest = caps.sort(([a, capA], [b, capB]) => (spent[b] ?? 0) / capB - (spent[a] ?? 0) / capA);
  const purchases = store.purchases();
  const { out, soon } = store.stock(today);
  const onTheWay = awaiting(purchases, today);
  const facts = { total, left, capTotal, month, today, purchases };
  return html`<h1 class="hidden">Início</h1>
    <div class="top"><b>${monthName(month, today)}</b><a href="#ajustes" aria-label="Ajustes">${moonLeft(facts)}</a></div>
    <div class="home ${withMoon && "night"}"><div class="stack">
      ${withMoon ?moonOverview(facts) : monthOverview(facts)}
      <a class="panel limits" href="#tetos"><h2>Tetos</h2>${caps.length
        ? tightest.map(([name, cap]) => capRow(name, spent[name] ?? 0, cap))
        : row("Definir tetos", icon("next"))}</a>
    </div><div class="stack">
      ${!purchases.length && firstSteps(store)}
      ${notesPanel(notes, store.statement().rows.filter(isDoubt).length, store.duplicates(), today)}
      ${onTheWay.length > 0 && panel("A caminho", onTheWay.map(({ id, store: place, date }) =>
        row(place, html`<button type="button" class="btn small" data-arrived="${id}" aria-label="Chegou: ${place}">Chegou</button>`, `Comprado ${onDay(date, today)}`, "bag")), "arriving")}
      ${averagePanel(store, today)}
      ${duePanel(store, today)}
      ${out.length + soon.length > 0 && panel("Para comprar", [
        ...out.map(({ product }) => row(product.name, boughtButton(product), "Acabou", product.category)),
        ...soon.map(({ product, daysLeft: days }) => row(product.name, outButton(product), endsIn(days), product.category))
      ], "wide")}
      ${purchases.length > 0 && panel("Últimas compras", purchases.slice(0, 6).map((purchase) => purchaseRow(purchase, ownerLine(store, purchase, dayName(purchase.date, today)))), "latest")}
    </div></div>`;
}

const matches = (purchase, text) => [purchase.store, ...purchase.lines.flatMap((line) => [line.name, line.raw, line.category])]
  .some((value) => value && plain(value).includes(text));

const pricedItems = (store, text) => store.products().filter((product) => plain(product.name).includes(text))
  .map((product) => store.prices(product.id)).filter(({ entries }) => entries.length)
  .map(({ product, unit, entries }) => linkRow(`item/${product.id}`, product.name, icon("next"), `Último preço ${money(entries.at(-1).cents)} por ${BASES[unit].name}`, product.category));

function purchaseStop(store, purchase) {
  const paidWith = store.card(purchase.card);
  const category = mainCategory(purchase);
  return html`<a class="stop" href="#compra/${purchase.id}">
    <span class="when">${Number(purchase.date.slice(8))}<br>${shortWeekday(purchase.date)}</span><span class="node">${icon(category)}</span>
    <span>${purchase.store}<small>${ownerLine(store, purchase, paidWith && `Cartão ${paidWith.name}`) || category}</small></span>${amount(purchase.totalCents)}</a>`;
}

export function purchaseList(store, today, query, limit) {
  const found = store.purchases().filter((purchase) => matches(purchase, plain(query.trim())));
  if (!found.length) {
    return query.trim()
      ? html`<div class="empty"><p>Nada encontrado para “${query.trim()}”</p><button type="button" class="btn" data-clear>Limpar pesquisa</button></div>`
      : empty("Nenhuma compra ainda", "ler", "Ler nota");
  }
  const months = [...Map.groupBy(found, (purchase) => monthOf(purchase.date))];
  const shown = query.trim() ? months : months.slice(0, limit);
  const items = query.trim() ? pricedItems(store, plain(query.trim())) : [];
  return html`${items.length > 0 && section(items.length === 1 ? "Item" : "Itens", card(items))}
    <div class="split">${shown.map(([month, purchases]) => html`<section class="timeline">
      <h2 class="stop"><i class="dot"></i><span>${monthName(month, today)}</span>${amount(purchases.reduce((all, purchase) => all + purchase.totalCents, 0))}</h2>
      ${purchases.map((purchase) => purchaseStop(store, purchase))}</section>`)}</div>${shown.length < months.length && html`<button type="button" class="btn" data-more>Mostrar mais</button>`}`;
}

// Said by a screen reader while someone types, since the list changes out of its sight.
export function foundText(store, query) {
  const text = plain(query.trim());
  return text && plural(store.purchases().filter((purchase) => matches(purchase, text)).length, "compra encontrada", "compras encontradas");
}

export function purchasesPage(store, today, query, limit) {
  return html`<h1>Compras</h1><p id="found" class="hidden" role="status"></p>
    <input type="search" id="search" class="field" placeholder="Pesquisar loja ou item" aria-label="Pesquisar loja ou item" value="${query}" autocomplete="off">
    <div id="purchases" class="stack">${purchaseList(store, today, query, limit)}</div>`;
}

export function stockPage(store, today) {
  const { out, soon, home } = store.stock(today);
  if (!out.length && !soon.length && !home.length) {
    return html`<h1>Estoque</h1>${empty("Os itens das notas aparecem aqui", "ler", "Ler nota")}`;
  }
  const part = (title, items, draw) => items.length > 0 && section(title, card(items.map(draw)));
  return html`<h1>Estoque</h1>
    <div class="columns">${part("Acabou", out, ({ product }) => row(product.name, boughtButton(product), "", product.category))}
    ${part("Acaba esta semana", soon, ({ product, daysLeft: days }) => row(product.name, outButton(product), daysLeft(days), product.category))}
    ${part("Tem em casa", home, ({ product, daysLeft: days, boughtOn }) =>
      row(product.name, outButton(product), days === null ? `Comprado em ${shortDate(boughtOn)}` : endsIn(days), product.category))}</div>`;
}

// What the note charged or took off besides the items. A supermarket's receipt has only the discount.
function extraRows({ freightCents, taxCents, discountCents }) {
  const rows = [["Frete", freightCents], ["Seguro e taxas", taxCents], ["Desconto", discountCents]].filter(([, cents]) => cents);
  return rows.length > 0 && html`<section><h2 class="sec">Frete e desconto</h2>${card(rows.map(([name, cents]) => row(name, name === "Desconto" ? minus(cents) : amount(cents))), "dense")}</section>`;
}

const gapNotice = (cents) => card(html`<div class="row">${icon("warning")}<span>${cents > 0 ? "Faltam" : "Sobram"} R$ ${money(Math.abs(cents))} nos itens<small>O total da nota está certo</small></span></div>`, "notice");

const riseMark = ({ beforeCents, unit, store }) => html`<span class="up" title="Era R$ ${money(beforeCents)} por ${BASES[unit].name} em ${store}">${icon("up")}<span class="hidden">Subiu, era R$ ${money(beforeCents)} por ${BASES[unit].name} em ${store}</span></span>`;

export function receiptPage({ receipt, lines, installments }, rises, today, paidWith, voucherPart) {
  const riseOf = (name) => rises.find((rise) => rise.name === name);
  const numbered = lines.map((line, index) => ({ ...line, index, cents: line.item.totalCents }));
  const fresh = numbered.filter((line) => line.isNew);
  const known = Map.groupBy(numbered.filter((line) => !line.isNew), (line) => line.category);
  const label = ({ item, name, size }) => `${item.quantity > 1 && Number.isInteger(item.quantity) ? `${item.quantity} ` : ""}${name}${size ? ` ${sizeText(size)}` : ""}`;
  return html`${head(`${receipt.store.name}, ${dayName(receipt.issuedAt.slice(0, 10), today).toLowerCase()}`)}
    ${Boolean(receipt.gapCents) && gapNotice(receipt.gapCents)}
    <div class="columns">${fresh.length > 0 && section("Nomes novos nesta loja", card(fresh.map((line) =>
      row(label(line), html`<button type="button" class="btn small" data-change="${line.index}" aria-label="Trocar: ${line.name}">Trocar</button>`, `${line.item.name}, ${line.category}`))))}
    ${CATEGORIES.filter((name) => known.has(name)).map((name) => html`<section>
      <h2 class="sec between"><span>${name}</span>${amount(sum(known.get(name)))}</h2>
      ${card(known.get(name).map((line) => html`<button type="button" class="row" data-change="${line.index}"><span>${label(line)}</span>${riseOf(line.name) && riseMark(riseOf(line.name))}${amount(line.cents)}</button>`), "dense")}</section>`)}${extraRows(receipt)}${creditCents(receipt) > 0 && notePayment(installments, paidWith, receipt.issuedAt.slice(0, 10))}${voucherPart}</div>
    <div class="foot"><button type="button" class="btn go" data-save-receipt>Salvar R$ ${money(receipt.totalCents)}</button></div>`;
}

const lastExpense = (store) => {
  const last = store.purchases().find((purchase) => !purchase.lines[0].productId);
  return { place: last?.store, category: last?.lines[0].category ?? CATEGORIES[0], paidWith: store.card(last?.card) };
};

// A key tells the shop and the month, so the day starts at the last one that can be.
function knownFrom(key, store, today) {
  const { month, online } = describeKey(key);
  const before = store.lastFrom(key);
  const monthEnd = dateIn(month, 31);
  return { title: online ? "Compra online" : "Novo gasto", place: before?.store, category: before ? mainCategory(before) : "Outros", date: monthEnd < today ? monthEnd : today };
}

function knownFromPayment({ boleto, pix }, store, today) {
  if (boleto) return { place: "", category: "Outros", cents: boleto.cents, source: "Lido do boleto" };
  const { id, place, cents, date = today } = pix;
  return { place, category: place ? guessShop(place, store.purchases()) : "Outros", cents, date, source: id ? "Lido do comprovante do Pix" : "Lido do código do Pix" };
}

export function expensePage(store, today, key, payment) {
  const known = payment ? knownFromPayment(payment, store, today) : key ? knownFrom(key, store, today) : lastExpense(store);
  const { title, place, category, date, cents, source, paidWith } = { title: "Novo gasto", date: today, paidWith: lastExpense(store).paidWith, ...known };
  const value = money(cents ?? 0);
  return html`${head(title)}
    <form id="expense" class="stack" data-key="${key}">
      <label class="value"><span>R$</span><input name="value" inputmode="numeric" autocomplete="off" value="${value}" style="width:${value.length}ch" aria-label="Valor em reais">${icon("pen")}</label>
      ${key && fileRow("Tem o PDF ou o XML?", "Com ele, valor e itens entram sozinhos")}
      <div class="card">
        <label class="row">${icon("pin")}<span>Onde</span><textarea name="store" class="well" rows="1" data-suggest="places" role="combobox" aria-autocomplete="list" aria-expanded="false" autocomplete="off" enterkeyhint="done">${place}</textarea></label>
        <label class="row">${icon("bag")}<span>Categoria</span>${choiceField("category", category)}</label>
        <label class="row">${icon("date")}<span>Data</span>${dateField("date", date, today)}</label>
        ${!payment && html`<label class="row">${icon("card")}<span>Pagamento<small id="falls">${fallsText(paidWith, date)}</small></span>${choiceField("payment", paidWith?.name ?? NOT_CREDIT)}</label>`}
        ${ownerField(store)}
      </div>
      ${source && html`<p class="mute source">${source}</p>`}
      <div class="foot"><button class="btn go" ${!cents && "disabled"}>Salvar gasto</button></div>
    </form>`;
}

const roundReais = (cents) => Math.round(cents / 100) * 100;

function capBar({ name, spent, cap }) {
  // What is left comes from the rounded values, so the three numbers on screen add up.
  const left = roundReais(cap) - roundReais(spent);
  return html`<button type="button" class="usage" data-cap="${name}"><span class="facts"><span>${name}</span> <small class="num">${wholeReais(spent)} de ${wholeReais(cap)}</small> ${left < 0
    ? html`<span class="badge num">Passou ${reais(-left)}</span>`
    : html`<b class="num">Restam ${reais(left)}</b>`}</span>
    <span class="fill">${left < 0
      ? html`<i style="width:${cap / spent * 100}%"></i><i class="past"></i>`
      : html`<i style="width:${Math.min(100, spent / cap * 100)}%"></i>`}</span></button>`;
}

const uncappedRow = ({ name, spent }) => html`<button type="button" class="row" data-cap="${name}"><span>${name}${spent > 0 && html`, sem teto <small>Gastou ${reais(spent)}</small>`}</span> <span class="btn small">Pôr teto</span></button>`;

export function capsPage(store, today) {
  const month = monthOf(today);
  const spending = store.spent(month);
  const caps = store.caps();
  const categories = CATEGORIES.map((name) => ({ name, spent: spending[name] ?? 0, cap: caps[name] }));
  const capped = categories.filter(({ cap }) => cap).sort((a, b) => b.spent / b.cap - a.spent / a.cap);
  const uncapped = categories.filter(({ cap }) => !cap);
  const loose = uncapped.filter(({ spent }) => spent > 0);
  const unused = uncapped.filter(({ spent }) => spent <= 0);
  const daysToGo = daysInMonth(month) - Number(today.slice(8)) + 1;
  return html`<div class="title"><h1>Tetos</h1><span>${plural(daysToGo, "dia", "dias")} com hoje</span></div>
    <div class="split">
      ${capped.length > 0 && html`<div>${capped.map(capBar)}</div>`}
      ${uncapped.length > 0 && html`<div>${loose.map(uncappedRow)}
        ${unused.length > 0 && html`<details ${capped.length + loose.length === 0 && "open"}><summary>Mais categorias</summary>${unused.map(uncappedRow)}</details>`}</div>`}
    </div>`;
}

export const settingsPage = (store, withMoon, signedIn) => html`${head("Ajustes")}
  ${card(html`<label class="row"><span>Lua no Início<small>Míngua conforme o teto é gasto</small></span><input type="checkbox" role="switch" name="moon" class="switch" ${withMoon && "checked"}></label>`)}
  ${peopleSection(store)}
  ${signedIn && html`<button type="button" class="btn" data-sign-out>Sair da conta</button>`}`;

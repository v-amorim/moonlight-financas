import { CATEGORIES } from "./categories.js";
import { monthChart, moon, runningTotals, stars } from "./charts.js";
import { dayName, daysLeft, money, monthName, monthOf, reais, shortDate, sizeText } from "./format.js";
import { html, icon, tile } from "./html.js";
import { plain } from "./names.js";

const row = (name, right, sub, picture) => html`<div class="row">${picture && tile(picture)}<div>${name}${sub && html`<small>${sub}</small>`}</div>${right}</div>`;
const card = (content, kind = "") => html`<div class="card ${kind}">${content}</div>`;
const panel = (title, content, kind = "") => html`<section class="panel ${kind}"><h2>${title}</h2>${content}</section>`;
const linkRow = (page, name, picture) => html`<a class="row" href="#${page}">${tile(picture)}<span>${name}</span>${icon("next")}</a>`;
const section = (title, content) => html`<section><h2 class="sec">${title}</h2>${content}</section>`;
const amount = (cents) => html`<span class="num">${money(cents)}</span>`;
const head = (title) => html`<div class="head"><button type="button" class="back" data-back aria-label="Voltar">${icon("back")}</button><h1>${title}</h1></div>`;
const plural = (count, one, many) => `${count} ${count === 1 ? one : many}`;
const sum = (lines) => lines.reduce((total, line) => total + line.cents, 0);

function capRow(name, spent, cap) {
  const left = cap - spent;
  return html`<div class="cap"><div><span class="name">${tile(name)}${name}</span>${left < 0
    ? html`<span class="badge">Passou ${reais(-left)}</span>`
    : html`<span class="mute">Restam ${reais(left)}</span>`}</div>
    <div class="track"><i style="width:${Math.min(100, spent / cap * 100)}%"></i></div></div>`;
}

const mainCategory = ({ lines }) => lines.reduce((best, line) => (line.cents > best.cents ? line : best)).category;
const purchaseRow = (purchase, sub) => row(purchase.store, amount(purchase.totalCents), sub, mainCategory(purchase));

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

const moonOverview = ({ left, capTotal, month, today }) => html`<div class="sky">${stars}${moon(left / capTotal)}
  <div class="big">${reais(Math.abs(left))}</div><div class="mute">${left < 0 ? "acima do" : "ainda cabem no"} teto de ${monthName(month, today).toLowerCase()}</div></div>`;

export function homePage(store, today, withMoon) {
  const month = monthOf(today);
  const spent = store.spent(month);
  const caps = Object.entries(store.caps());
  const total = Object.values(spent).reduce((all, cents) => all + cents, 0);
  const capTotal = caps.reduce((all, [, cap]) => all + cap, 0);
  const left = caps.reduce((all, [name, cap]) => all + cap - (spent[name] ?? 0), 0);
  const tightest = caps.sort(([a, capA], [b, capB]) => (spent[b] ?? 0) / capB - (spent[a] ?? 0) / capA);
  const purchases = store.purchases();
  const { out, soon } = store.stock(today);
  const night = withMoon && capTotal > 0;
  const facts = { total, left, capTotal, month, today, purchases };
  return html`<h1 class="hidden">Início</h1>
    <div class="home ${night && "night"}"><div class="stack">
      ${night ? moonOverview(facts) : monthOverview(facts)}
      <a class="panel caps" href="#tetos"><h2>Tetos</h2>${caps.length
        ? tightest.map(([name, cap]) => capRow(name, spent[name] ?? 0, cap))
        : row("Definir tetos", icon("next"))}</a>
    </div><div class="stack">
      ${out.length + soon.length > 0 && panel("Para comprar", [
        ...out.map(({ product }) => row(product.name, boughtButton(product), "Acabou", product.category)),
        ...soon.map(({ product, daysLeft: days }) => row(product.name, outButton(product), `Acaba: ${daysLeft(days).toLowerCase()}`, product.category))
      ], "wide")}
      ${purchases.length > 0 && panel("Últimas compras", purchases.slice(0, 6).map((purchase) => purchaseRow(purchase, dayName(purchase.date, today))), "latest")}
    </div></div>`;
}

const matches = (purchase, text) => [purchase.store, ...purchase.lines.flatMap((line) => [line.name, line.raw, line.category])]
  .some((value) => value && plain(value).includes(text));

export function purchaseList(store, today, query) {
  const found = store.purchases().filter((purchase) => matches(purchase, plain(query.trim())));
  if (!found.length) {
    return query.trim()
      ? html`<div class="empty"><p>Nada encontrado para “${query.trim()}”</p><button type="button" class="btn" data-clear>Limpar pesquisa</button></div>`
      : html`<div class="empty"><p>Nenhuma compra ainda</p></div>`;
  }
  const months = Map.groupBy(found, (purchase) => monthOf(purchase.date));
  return [...months].map(([month, purchases]) => html`<div class="month"><span>${monthName(month, today)}</span>
      <span class="num">${reais(purchases.reduce((all, purchase) => all + purchase.totalCents, 0))}</span></div>
    <div class="columns">${[...Map.groupBy(purchases, (purchase) => purchase.date)].map(([date, day]) => section(dayName(date, today), card(day.map((purchase) => {
      const items = purchase.lines.filter((line) => line.productId).length;
      return purchaseRow(purchase, items > 0 && plural(items, "item", "itens"));
    }))))}</div>`);
}

export function purchasesPage(store, today, query) {
  return html`<h1>Compras</h1>
    <input type="search" id="search" class="field" placeholder="Pesquisar loja ou item" aria-label="Pesquisar loja ou item" value="${query}" autocomplete="off">
    <div id="purchases" class="stack">${purchaseList(store, today, query)}</div>`;
}

export function stockPage(store, today) {
  const { out, soon, home } = store.stock(today);
  if (!out.length && !soon.length && !home.length) {
    return html`<h1>Estoque</h1><div class="empty"><p>Os itens das notas aparecem aqui</p><button type="button" class="btn" data-go="nota">Ler nota</button></div>`;
  }
  const part = (title, items, draw) => items.length > 0 && section(title, card(items.map(draw)));
  return html`<h1>Estoque</h1>
    <div class="columns">${part("Acabou", out, ({ product }) => row(product.name, boughtButton(product), "", product.category))}
    ${part("Acaba esta semana", soon, ({ product, daysLeft: days }) => row(product.name, outButton(product), daysLeft(days), product.category))}
    ${part("Tem em casa", home, ({ product, daysLeft: days, boughtOn }) =>
      row(product.name, outButton(product), days === null ? `Comprado em ${shortDate(boughtOn)}` : daysLeft(days), product.category))}</div>`;
}

export function receiptPage({ receipt, lines }, today) {
  const numbered = lines.map((line, index) => ({ ...line, index, cents: line.item.totalCents }));
  const fresh = numbered.filter((line) => line.isNew);
  const known = Map.groupBy(numbered.filter((line) => !line.isNew), (line) => line.category);
  const label = ({ item, name, size }) => `${item.quantity > 1 && Number.isInteger(item.quantity) ? `${item.quantity} ` : ""}${name}${size ? ` ${sizeText(size)}` : ""}`;
  return html`${head(`${receipt.store.name}, ${dayName(receipt.issuedAt.slice(0, 10), today).toLowerCase()}`)}
    <div class="columns">${fresh.length > 0 && section("Nomes novos nesta loja", card(fresh.map((line) =>
      row(label(line), html`<button type="button" class="btn small" data-change="${line.index}" aria-label="Trocar: ${line.name}">Trocar</button>`, `${line.item.name}, ${line.category}`))))}
    ${CATEGORIES.filter((name) => known.has(name)).map((name) => html`<section>
      <h2 class="sec between"><span>${name}</span>${amount(sum(known.get(name)))}</h2>
      ${card(known.get(name).map((line) => html`<button type="button" class="row" data-change="${line.index}"><span>${label(line)}</span>${amount(line.cents)}</button>`), "dense")}</section>`)}</div>
    <div class="foot"><button type="button" class="btn go" data-save-receipt>Salvar R$ ${money(receipt.totalCents)}</button></div>`;
}

const option = (selected) => (name) => html`<option ${name === selected && "selected"}>${name}</option>`;
export const categoryOptions = (selected) => html`${CATEGORIES.map(option(selected))}`;

export function expensePage(store, today) {
  const last = store.purchases().find((purchase) => !purchase.lines[0].productId);
  const places = [...new Set(store.purchases().map((purchase) => purchase.store))];
  return html`${head("Novo gasto")}
    <form id="expense" class="stack">
      <label class="value"><span>R$</span><input name="value" inputmode="numeric" autocomplete="off" value="0,00" aria-label="Valor em reais"></label>
      <div class="card">
        <label class="row">${icon("pin")}<span>Onde</span><input name="store" list="places" autocomplete="off" value="${last?.store}"></label>
        <label class="row">${icon("bag")}<span>Categoria</span><select name="category">${categoryOptions(last?.lines[0].category)}</select></label>
        <label class="row">${icon("date")}<span>Data</span><input name="date" type="date" value="${today}" max="${today}" required></label>
      </div>
      <datalist id="places">${places.map((place) => html`<option value="${place}">`)}</datalist>
      <div class="foot"><button class="btn go" disabled>Salvar gasto</button></div>
    </form>`;
}

export function capsPage(store, today) {
  const spent = store.spent(monthOf(today));
  const caps = store.caps();
  return html`${head("Tetos")}
    <form id="caps" class="stack">
      <div class="card">${CATEGORIES.map((name) => html`<label class="row">${tile(name)}<span>${name}<small>Gastou ${reais(spent[name] ?? 0)}</small></span>
        <input name="${name}" class="well" inputmode="numeric" autocomplete="off" placeholder="Sem teto" aria-label="Teto de ${name} em reais" value="${caps[name] && Math.round(caps[name] / 100).toLocaleString("pt-BR")}"></label>`)}</div>
      <div class="foot"><button class="btn go">Salvar tetos</button></div>
    </form>`;
}

export const moneyPage = () => html`<h1>Dinheiro</h1>${card([linkRow("tetos", "Tetos", "cap"), linkRow("ajustes", "Ajustes", "sliders")])}`;

export const settingsPage = (withMoon) => html`${head("Ajustes")}
  ${card(html`<label class="row"><span>Lua no Início<small>Míngua conforme o teto é gasto</small></span><input type="checkbox" role="switch" name="moon" class="switch" ${withMoon && "checked"}></label>`)}`;

const addButton = html`<button type="button" class="go" data-add>${icon("plus")}Adicionar</button>`;
const pageLink = (current) => ([id, name, label]) => html`<a href="#${id}" ${id === current && "aria-current=page"}>${icon(name)}${label}</a>`;
const HOME = ["inicio", "home", "Início"];
const PURCHASES = ["compras", "bag", "Compras"];

export const bar = (page) => html`${[HOME, PURCHASES].map(pageLink(page))}${addButton}${[["estoque", "box", "Casa"], ["dinheiro", "wallet", "Dinheiro"]].map(pageLink(page))}`;
export const side = (page) => html`<b>Moonlight Finanças</b>${[HOME, PURCHASES, ["estoque", "box", "Estoque"], ["tetos", "cap", "Tetos"], ["ajustes", "sliders", "Ajustes"]].map(pageLink(page))}${addButton}`;

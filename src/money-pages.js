import { boxesSection, goalBoxes, movedRow } from "./box-pages.js";
import { invoiceRows } from "./cards.js";
import { CATEGORIES } from "./categories.js";
import { monthBars, spendingBlocks } from "./charts.js";
import { choiceField, dateField, monthField, numberField, REPEATS } from "./fields.js";
import { addMonths, daysBetween, dueName, longDate, money, monthName, monthOf, MONTHS, reais, shortWeekday, wholeReais } from "./format.js";
import { html, icon, tile } from "./html.js";
import { heaviest } from "./insights.js";
import { balanceSpent, invoicesIn, loosePurchases, splitIn } from "./installments.js";
import { aboveAverage, againstAverage, billPlan, committed, dailyPlan, dueSoon, goalPlan, isReserve, listBills, monthBalance, monthsCovered, nextPayments, spendingReport } from "./money.js";
import { plain } from "./names.js";
import { amount, big, card, empty, flow, flowWord, head, linkRow, panel, pictureOf, plural, row, section } from "./parts.js";
import { HOUSE, ownerField, ownerLine, ownerSign } from "./people.js";
import { isVoucher, OTHER_INCOME, typeOf } from "./vouchers.js";

const track = (share) => html`<div class="track"><i style="width:${Math.min(100, share)}%"></i></div>`;
const lower = (month, today) => monthName(month, today).toLowerCase();
const total = (entries) => entries.reduce((all, entry) => all + entry.cents, 0);

const payButton = ({ bill, month }) => html`<button type="button" class="btn small pay" data-pay="${bill.id} ${month}" aria-label="Paguei: ${bill.name}">Paguei</button>`;
const billLink = (bill, text) => (bill.ended ? html`<span>${text}</span>` : html`<a href="#conta/${bill.id}">${text}</a>`);
const dayOf = (date) => Number(date.slice(8));

function dueText(date, today) {
  const text = dueName(date, today);
  return date < today ? html`<span class="badge">${text}</span>` : text;
}

function planText(bill, date) {
  const { number, times } = billPlan(bill, date) ?? {};
  return times && `${number} de ${times}`;
}

function facts(...parts) {
  const said = parts.filter(Boolean);
  return said.length > 0 && html`<small>${said.map((part, i) => html`${i > 0 && ", "}${part}`)}</small>`;
}

function billRow(entry, today) {
  const { bill, date, cents } = entry;
  return html`<div class="row">${tile(pictureOf(bill.name, "bill"))}${billLink(bill, html`${bill.name}${facts(dueText(date, today), planText(bill, date))}`)}${amount(cents)}
    ${payButton(entry)}</div>`;
}

export function duePanel(store, today) {
  const entries = dueSoon(store.bills(), today);
  return entries.length > 0 && panel(entries.some(({ date }) => date < today) ? "Contas a pagar" : "Vence esta semana", entries.map((entry) => billRow(entry, today)), "due");
}

function openRow(entry, today) {
  const { bill, date, cents } = entry;
  // A week or more ahead the text would only repeat the big day.
  const when = daysBetween(today, date) < 7 && dueText(date, today);
  return html`<div class="row bill"><div class="day num">${dayOf(date)}<small>${shortWeekday(date)}</small></div>${billLink(bill, html`${bill.name}${amount(cents)}${facts(when, planText(bill, date))}`)}${payButton(entry)}</div>`;
}

function shortRow({ bill, month, date, cents, paidOn }, today) {
  const about = paidOn ? month !== monthOf(today) && `Conta de ${lower(month, today)}` : monthName(month, today);
  return html`<div class="row bill short ${paidOn && "paid"}"><span class="num">${dayOf(date)}</span>${billLink(bill, html`${bill.name}${facts(about, planText(bill, date))}`)}${amount(cents)}${paidOn && icon("check")}</div>`;
}

const shortRows = (title, entries, today) => entries.length > 0 && html`<section class="bills"><h2>${title}</h2>${entries.map((entry) => shortRow(entry, today))}</section>`;

const slugOf = (category) => plain(category);
export const categoryOf = (slug) => CATEGORIES.find((name) => slugOf(name) === slug);

export function averagePanel(store, today) {
  const entries = aboveAverage(store.purchases(), today);
  return entries.length > 0 && panel("Acima da média", entries.map(({ category, cents, averageCents }) =>
    linkRow(`categoria/${slugOf(category)}`, category, html`<span class="badge">${reais(cents - averageCents)} a mais</span>`, html`${reais(cents)} até hoje<br>Média de ${reais(averageCents)}`, category)), "average");
}

export function categoryPage(store, category, today) {
  const { cents, averageCents } = againstAverage(store.purchases(), category, today);
  const extra = cents - averageCents;
  const against = extra === 0 ? `Igual à média de ${reais(averageCents)}` : `${reais(Math.abs(extra))} ${extra > 0 ? "acima" : "abaixo"} da média de ${reais(averageCents)}`;
  const spent = store.purchases().filter(({ date }) => monthOf(date) === monthOf(today) && date <= today)
    .map(({ store: place, date, lines }) => ({ place, date, cents: total(lines.filter((line) => line.category === category)) })).filter((entry) => entry.cents);
  return html`${head(category)}${big(`Até ${Number(today.slice(8))} de ${lower(monthOf(today), today)}`, reais(cents), against)}
    ${spent.length > 0 && section("O que você gastou", card(spent.map((entry) => row(entry.place, amount(entry.cents), `Dia ${Number(entry.date.slice(8))}`))))}`;
}

export function billsPage(store, today) {
  const month = monthOf(today);
  const entries = listBills(store.bills(), today);
  const title = html`<div class="title"><h1>Contas</h1><span>${monthName(month, today)}</span></div>`;
  if (!entries.length) return html`${title}${empty("Nenhuma conta ainda", "conta", "Nova conta")}`;
  const current = entries.filter((entry) => entry.month <= month);
  const open = current.filter((entry) => !entry.paidOn);
  const paid = entries.filter((entry) => entry.paidOn).sort((a, b) => a.date.localeCompare(b.date));
  const later = entries.filter((entry) => !entry.paidOn && entry.month > month);
  const paidCount = current.length - open.length;
  return html`${title}<div class="split"><div class="stack">
      ${current.length > 0 && html`<div><div class="progress"><b>${paidCount} de ${plural(current.length, "paga", "pagas")}</b>${open.length > 0 && html`<span>Faltam ${amount(total(open))}</span>`}</div>
        <div class="steps">${current.map((_, i) => html`<i class="${i < paidCount && "on"}"></i>`)}</div></div>`}
      ${open.length > 0 && html`<div>${open.map((entry) => openRow(entry, today))}</div>`}${shortRows("Próximas", later, today)}
    </div><div>${shortRows("Pagas", paid, today)}</div></div>`;
}

function boletoRow({ bill, date }, today) {
  // The next payment is never more than a year away, so its year goes unsaid.
  const day = longDate(date, today).toLowerCase().replace(/ de \d{4}$/, "");
  const sub = html`${date < today ? "Venceu" : "Vence"} ${/^\d/.test(day) ? "em " : ""}${day}<br>${bill.varies ? "Costuma vir " : ""}R$ ${money(bill.cents)}`;
  return html`<button type="button" class="row" data-bill="${bill.id}">${tile(pictureOf(bill.name, "bill"))}<span>${bill.name}<small>${sub}</small></span>${icon("next")}</button>`;
}

// A bank slip brings its value and date, and only the person knows which bill it is.
export function boletoPage(store, { cents, due }, today) {
  const known = nextPayments(store.bills(), { cents, date: due ?? today }, today);
  return html`${head(cents ? `Boleto de R$ ${money(cents)}` : "Boleto sem valor")}
    ${known.length > 0 && section("É uma conta que você já tem?", card(known.map((entry) => boletoRow(entry, today))))}
    <button type="button" class="btn" data-go="conta/lido">Conta nova</button>
    <button type="button" class="btn" data-go="gasto/lido">Já paguei, é um gasto</button>`;
}

function goalText(goal, today) {
  const { stage, perMonthCents } = goalPlan(goal, today);
  if (stage === "reached") return "Meta alcançada";
  const end = lower(goal.until, today);
  return stage === "late" ? `O prazo era ${end}` : `Guardar ${reais(perMonthCents)} por mês até ${end}`;
}

function coverText(store, goal, today) {
  const months = isReserve(goal) && monthsCovered(goal.savedCents, { bills: store.bills(), purchases: store.purchases() }, today);
  return months > 0 && `Cobre ${months.toLocaleString("pt-BR")} ${months < 2 ? "mês" : "meses"} de despesas`;
}

const goalRow = (goal, today, cover) => html`<a class="cap" href="#meta/${goal.id}"><div><span class="name">${tile(pictureOf(goal.name, "goal"))}${goal.name}</span>
  <span class="mute">${reais(goal.savedCents)} de ${reais(goal.targetCents)}</span></div>${track(goal.savedCents / goal.targetCents * 100)}<div class="mute under">${goalText(goal, today)}</div>${cover && html`<div class="mute">${cover}</div>`}</a>`;

const nextSplit = (cents, nextCents, month) => (nextCents ? `${reais(nextCents)} ${cents === nextCents ? "também " : ""}em ${month}` : `Nada em ${month}`);
const capital = (text) => text.charAt(0).toUpperCase() + text.slice(1);
const monthOnly = (month) => MONTHS[month.slice(5) - 1].toLowerCase();

function dailyHero(leftCents, today) {
  const { days, lastDay, perDayCents } = dailyPlan(leftCents, today);
  return html`<div class="daily"><span>Dá para gastar</span><b class="num"><small>R$</small>${wholeReais(perDayCents)}</b><span>por dia, ${days === 1 ? "só hoje" : `de hoje até ${lastDay}`}</span></div>`;
}

function closing(leftCents, today) {
  const { days } = dailyPlan(leftCents, today);
  const label = leftCents < 0 ? `Falta em ${monthOnly(monthOf(today))}` : `Sobra para ${days === 1 ? "hoje" : `${days} dias`}`;
  return html`<div class="closing"><span>${label}</span><b class="num">R$ ${money(Math.abs(leftCents))}</b></div>`;
}

// Money that came back from the boxes, past what was put away, adds to the balance.
function equation(inCents, outCents, putCents) {
  const part = (kind, word, cents) => html`<div>${flowWord(kind, word)}<b class="num">${money(cents)}</b></div>`;
  return html`<div class="equation">${part("in", "Entrou", inCents)}<i>−</i>${part("out", "Saiu", outCents)}<i>${putCents < 0 ? "+" : "−"}</i>${putCents < 0 ? part("take", "Resgatou", -putCents) : part("put", "Guardou", putCents)}</div>`;
}

function committedRow(store, month) {
  const { billCents, invoiceCents, splitCents, totalCents } = committed({ bills: store.bills(), purchases: store.purchases(), cards: store.cards(), unknownCents: store.unknownCardCents(month), month });
  const parts = [["contas", billCents], ["faturas", invoiceCents], ["parcelas", splitCents]].filter(([, cents]) => cents).map(([name, cents]) => `${name} ${money(cents)}`);
  const text = [parts.slice(0, -1).join(", "), parts.at(-1)].filter(Boolean).join(" e ");
  return totalCents > 0 && row(`Comprometido em ${monthOnly(month)}`, amount(totalCents), capital(text), "date");
}

export function balancePage(store, today) {
  const month = monthOf(today);
  const nextMonth = addMonths(month, 1);
  const cards = store.cards();
  const { spentCents, mealCents } = balanceSpent(store.purchases(), month, cards);
  const unknownCents = store.unknownCardCents(month);
  const [split, splitNext] = [month, nextMonth].map((each) => splitIn(store.purchases(), each, cards));
  const invoices = invoicesIn(store.purchases(), month, cards);
  const { incomes, incomeCents, billCount, paidCount, billCents, savings, savingCents, savedCents, leftCents, ...moved } = monthBalance({ bills: store.bills(), incomes: store.incomes(), moves: store.moves(), spentCents, unknownCents, month });
  const [first, ...others] = savings;
  const saving = first && linkRow(others.length ? "contas" : `conta/${first.bill.id}`, "Para guardar", flow("put", savingCents),
    others.length ? plural(savings.length, "conta do ano", "contas do ano") : `${first.bill.name}, em ${lower(first.until, today)}`, "goal");
  const billText = `${paidCount} de ${plural(billCount, "paga", "pagas")}${savedCents ? `, ${reais(savedCents)} já guardados` : ""}`;
  const looseCount = loosePurchases(store.purchases(), month, cards).length;
  const looseText = [looseCount && plural(looseCount, "compra", "compras"), mealCents && `fora R$ ${money(mealCents)} pagos com vale`].filter(Boolean).join(", ");
  const later = store.incomes().filter((income) => !isVoucher(income) && monthOf(income.date) > month);
  const ahead = committedRow(store, nextMonth);
  const day = ({ date }) => `dia ${Number(date.slice(8))}`;
  const hasOwners = store.people().length > 0;
  const vouchers = store.vouchers().map((voucher) => linkRow(`entrada/${voucher.id}`, voucher.name, amount(store.voucherCents(voucher, today)), ownerLine(store, voucher), voucher.name === "Vale refeição" ? "bag" : "cart"));
  const earned = incomes.length > 1 || hasOwners
    ? incomes.map((income) => linkRow(`entrada/${income.id}`, income.name, flow("in", income.cents), hasOwners ? ownerLine(store, income, day(income)) : `Entrada, ${day(income)}`, "wallet"))
    : incomes.map((income) => linkRow(`entrada/${income.id}`, "Entradas", flow("in", income.cents), `${income.name}, ${day(income)}`, "wallet"));
  return html`<h1>Saldo</h1><div class="split"><div class="stack">
      ${dailyHero(leftCents, today)}${equation(incomeCents, billCents - savedCents + spentCents + unknownCents, savingCents + moved.putCents - moved.takeCents)}${closing(leftCents, today)}
      ${card([earned.length ? earned : linkRow("entrada", "Entradas", flow("in", 0), "Nenhuma ainda", "wallet"),
        linkRow("contas", "Contas", flow("out", billCents - savedCents), billCount ? billText : "Nenhuma conta", "bill"), saving,
        invoiceRows(store, invoices.filter(({ cents }) => cents > 0), today),
        unknownCents > 0 && row("Fatura paga", flow("out", unknownCents), "Compras que o app não conhece", "card"),
        linkRow("compras", cards.length ? "Compras sem cartão" : "Compras", flow("out", spentCents - total(split) - total(invoices)), capital(looseText), "bag"),
        split.length + splitNext.length > 0 && linkRow("compras", "Parcelas", flow("out", total(split)), nextSplit(total(split), total(splitNext), lower(nextMonth, today)), "list"),
        movedRow(moved)])}
      ${(later.length > 0 || ahead) && card([
        later.map((income) => linkRow(`entrada/${income.id}`, income.name, html`<span class="mute">${amount(income.cents)}</span>`, ownerLine(store, income, `Entra em ${longDate(income.date, today)}`), "wallet")), ahead])}
    </div>${vouchers.length > 0 && html`<div class="stack">${section("Vales", card(vouchers))}</div>`}</div>`;
}

export const savedPage = (store, today) => html`<h1>Guardado</h1><div class="split"><div class="stack">${boxesSection(store)}</div>
  <div class="stack">${panel("Metas", store.goals().length ? store.goals().map((goal) => goalRow(goal, today, coverText(store, goal, today))) : linkRow("meta", "Nova meta", icon("next"), "", "goal"))}</div></div>`;

// What no person of the house owns is the house's, so the rows always add up to the whole.
function spenders(store, byOwner, totalCents) {
  const people = store.people().map(({ id, name }) => ({ owner: id, name, cents: byOwner[id] ?? 0 }));
  const rows = [...people, { name: HOUSE, cents: totalCents - total(people) }];
  return section("Quem gastou", html`<div class="spenders">${rows.map(({ owner, name, cents }) =>
    html`<div>${ownerSign(store, { owner })}<span>${name}</span><span class="mute num">${Math.round(cents / totalCents * 100)}%</span><span class="num">${reais(cents)}</span></div>`)}</div>`);
}

function spentSoFar(store, { categories, byOwner }, today) {
  const cents = total(categories);
  return html`<div class="spent"><b class="num">${reais(cents)} em ${plural(categories.length, "categoria", "categorias")}</b>
      <span class="mute">${lower(monthOf(today), today)}, até o dia ${Number(today.slice(8))}</span></div>
    <div>${spendingBlocks(categories, (category) => `categoria/${slugOf(category)}`)}</div>${store.people().length > 0 && spenders(store, byOwner, cents)}`;
}

export function reportsPage(store, today) {
  const nothing = empty("Nenhuma compra ainda", "ler", "Ler nota");
  if (!store.purchases().length) return html`<h1>Relatórios</h1>${nothing}`;
  const report = spendingReport(store.purchases(), today);
  const heavy = heaviest(store, today, 5).map(({ productId, name, category, days, perMonthCents }) =>
    linkRow(`item/${productId}`, name, html`<span class="num">${reais(perMonthCents)}</span>`, `Dura ${plural(days, "dia", "dias")}`, category));
  return html`<h1>Relatórios</h1><div class="split"><div class="stack">${report.categories.length ? spentSoFar(store, report, today) : nothing}</div>
    <div class="stack">${panel("Gasto por mês", monthBars(report.totals))}${heavy.length > 0 && section("O que mais pesa no mês", card(heavy))}</div></div>`;
}

const field = (picture, name, input, target, kind = "") => html`<label class="row ${kind}" ${target && html`for="${target}"`}>${icon(picture)}<span>${name}</span>${input}</label>`;
const toggle = (name, text, on) => field("repeat", text, html`<input type="checkbox" role="switch" class="switch" name="${name}" ${on && "checked"}>`);
const nameField = (value, isOff = false) => field("pen", "Nome", html`<input name="name" class="well" autocomplete="off" required pattern=".*\\S.*" maxlength="40" value="${value}" ${isOff && "disabled"}>`);

function moneyForm({ kind, id, title, cents, top, fields, more, remove, extra }) {
  return html`${head(title)}
    <form id="${kind}" class="stack money" data-id="${id}">
      <label class="value"><span>R$</span><input name="value" inputmode="numeric" autocomplete="off" value="${money(cents ?? 0)}" style="width:${money(cents ?? 0).length}ch" aria-label="Valor em reais">${icon("pen")}</label>
      ${top}<div class="card">${fields}</div>${more}
      <div class="foot"><button class="btn go" ${!cents && "disabled"}>Salvar</button></div>
      ${extra}${id && html`<button type="button" class="btn remove" data-remove-money="${kind} ${id}">${icon("trash")}${remove}</button>`}
    </form>`;
}

// What usually comes once a year and its month, where the month is the same for everyone.
export const YEARLY = { IPVA: "Janeiro", IPTU: "Fevereiro", "Material escolar": "Janeiro", "Matrícula": "Janeiro", "Seguro do carro": "" };

const yearlyNames = html`<fieldset class="known"><legend class="sec">Contas que vêm uma vez por ano</legend><div>${Object.keys(YEARLY).map((name) =>
  html`<label><input type="radio" class="hidden" name="known" value="${name}">${name}</label>`)}</div></fieldset>`;

// A new bill may start from a bank slip, with its value and its date.
export function billForm(bill, today, store, boleto) {
  const month = monthOf(today);
  const start = boleto?.due ?? today;
  const paid = bill?.paid.filter((payment) => payment.month === month || monthOf(payment.on) === month);
  return moneyForm({
    kind: "bill", id: bill?.id, title: bill ? bill.name : "Nova conta", cents: bill?.cents ?? boleto?.cents, remove: "Apagar conta",
    top: !bill && !boleto && yearlyNames,
    fields: [
      nameField(bill?.name),
      field("repeat", "Repete", choiceField("repeat", REPEATS[bill?.repeat ?? "month"])),
      field("date", "Mês", choiceField("yearMonth", MONTHS[(bill?.repeat === "year" ? bill.from : start).slice(5, 7) - 1]), "yearMonth-choice", "yearly"),
      field("list", "Vezes", numberField({ id: "times", name: "times", value: bill?.times ?? 2, min: 2, max: 99 }), "times", "counted"),
      field("date", html`Vence no dia<small>1 a 31</small>`, numberField({ id: "due-day", name: "day", value: bill?.day ?? Number(start.slice(8)), min: 1, max: 31 }), "due-day"),
      toggle("varies", "O valor muda todo mês", bill?.varies),
      ownerField(store, bill)
    ],
    extra: paid?.map((payment) => html`<button type="button" class="btn" data-unpay="${bill.id} ${payment.month}">Desmarcar pagamento de ${lower(payment.month, today)}</button>`)
  });
}

const often = (value, text, isOn) => html`<label><input type="radio" class="hidden" name="monthly" value="${value}" ${isOn && "checked"}>${text}</label>`;

// A field the chosen type has no use for is off, and the page hides what is off.
export function incomeForm(income, today, store) {
  const type = income ? typeOf(income.name) : "Salário";
  const isMonthly = income?.monthly ?? true;
  const heldCents = income && isVoucher(income) ? store.voucherCents(income, today) : 0;
  return moneyForm({
    kind: "income", id: income?.id, title: income ? income.name : "Nova entrada", cents: income?.cents, remove: "Apagar entrada",
    top: html`<div class="kinds" style="--count:2" role="radiogroup" aria-label="Quando entra">${often("yes", "Todo mês", isMonthly)}${often("", "Só uma vez", !isMonthly)}</div>`,
    fields: [
      field("wallet", "Tipo", choiceField("type", type)),
      nameField(type === OTHER_INCOME ? income?.name : "", type !== OTHER_INCOME),
      field("cart", "Saldo hoje", html`<input name="balance" class="well cents" inputmode="numeric" autocomplete="off" value="${money(Math.max(0, heldCents))}" ${!isVoucher({ name: type }) && "disabled"}>`),
      field("date", "Data", dateField("date", income?.date ?? today)),
      ownerField(store, income)
    ]
  });
}

export const goalForm = (goal, today, store) => moneyForm({
  kind: "goal", id: goal?.id, title: goal ? goal.name : "Nova meta", cents: goal?.targetCents, remove: "Apagar meta",
  fields: [nameField(goal?.name), field("wallet", "Já guardado", html`<input name="saved" class="well cents" inputmode="numeric" autocomplete="off" value="${money(goal?.savedCents ?? 0)}">`, "", "typed"),
    field("date", "Até", monthField("until", goal?.until ?? addMonths(monthOf(today), 12)))],
  more: goalBoxes(store, goal)
});

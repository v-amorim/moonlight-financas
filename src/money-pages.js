import { CATEGORIES } from "./categories.js";
import { monthBars } from "./charts.js";
import { choiceField, dateField, monthField, numberField, REPEATS } from "./fields.js";
import { addMonths, dueName, longDate, money, monthName, monthOf, MONTHS, reais } from "./format.js";
import { html, icon, tile } from "./html.js";
import { heaviest } from "./insights.js";
import { balanceSpent, splitIn } from "./installments.js";
import { billPlan, dueSoon, goalPlan, listBills, monthBalance, spendingReport } from "./money.js";
import { plain } from "./names.js";
import { amount, big, card, empty, head, linkRow, minus, panel, plural, row, section } from "./parts.js";

const PICTURES = [
  ["power", ["energia", "luz"]], ["drop", ["agua", "gas"]], ["wifi", ["internet", "wifi", "celular", "telefone"]], ["key", ["aluguel", "condominio"]],
  ["gym", ["academia"]], ["play", ["streaming", "netflix", "spotify", "prime", "disney"]], ["plane", ["viagem", "ferias"]], ["shield", ["reserva", "emergencia"]]
];
const pictureOf = (name, other) => PICTURES.find(([, words]) => words.some((word) => plain(name).split(/\s+/).includes(word)))?.[0] ?? other;
const track = (share) => html`<div class="track"><i style="width:${Math.min(100, share)}%"></i></div>`;
const lower = (month, today) => monthName(month, today).toLowerCase();
const total = (entries) => entries.reduce((all, entry) => all + entry.cents, 0);

function billRow({ bill, month, date, cents, paidOn }, today, payable = month <= monthOf(today)) {
  const paidDay = paidOn && `dia ${Number(paidOn.slice(8))}`;
  const paidText = month === monthOf(today) ? `Paga ${paidDay}` : `Conta de ${lower(month, today)}, paga ${paidDay}`;
  const dueText = payable ? dueName(date, today) : longDate(date, today);
  const sub = paidOn ? paidText : date < today ? html`<span class="badge">${dueText}</span>` : dueText;
  const { number, times } = billPlan(bill, date) ?? {};
  const text = html`${bill.name}<small>${sub}${times && `, ${number} de ${times}`}</small>`;
  return html`<div class="row">${tile(pictureOf(bill.name, "bill"))}${bill.ended ? html`<span>${text}</span>` : html`<a href="#conta/${bill.id}">${text}</a>`}${amount(cents)}
    ${!paidOn && payable
      ? html`<button type="button" class="btn small pay" data-pay="${bill.id} ${month}" aria-label="Paguei: ${bill.name}">Paguei</button>`
      : html`<span class="pay">${paidOn && icon("check")}</span>`}</div>`;
}

export function duePanel(store, today) {
  const entries = dueSoon(store.bills(), today);
  return entries.length > 0 && panel(entries.some(({ date }) => date < today) ? "Contas a pagar" : "Vence esta semana", entries.map((entry) => billRow(entry, today, true)), "due");
}

export function billsPage(store, today) {
  const month = monthOf(today);
  const entries = listBills(store.bills(), today);
  if (!entries.length) return html`<h1>Contas</h1>${empty("Nenhuma conta ainda", "conta", "Nova conta")}`;
  const current = entries.filter((entry) => entry.month <= month);
  const [open, paid] = [current.filter((entry) => !entry.paidOn), current.filter((entry) => entry.paidOn)];
  return html`<h1>Contas</h1><div class="split"><div class="stack">
      ${big(`Falta pagar em ${lower(month, today)}`, reais(total(open)))}
      <div>${track(current.length ? total(paid) / total(current) * 100 : 0)}<div class="between mute under"><span>${reais(total(paid))} pagos</span><span>${plural(current.length, "conta", "contas")}</span></div></div>
    </div>${card(entries.map((entry) => billRow(entry, today)))}</div>`;
}

function goalText(goal, today) {
  const { stage, perMonthCents } = goalPlan(goal, today);
  if (stage === "reached") return "Meta alcançada";
  const end = lower(goal.until, today);
  return stage === "late" ? `O prazo era ${end}` : `Guardar ${reais(perMonthCents)} por mês até ${end}`;
}

const goalRow = (goal, today) => html`<a class="cap" href="#meta/${goal.id}"><div><span class="name">${tile(pictureOf(goal.name, "goal"))}${goal.name}</span>
  <span class="mute">${reais(goal.savedCents)} de ${reais(goal.targetCents)}</span></div>${track(goal.savedCents / goal.targetCents * 100)}<div class="mute under">${goalText(goal, today)}</div></a>`;

const nextSplit = (cents, nextCents, month) => (nextCents ? `${reais(nextCents)} ${cents === nextCents ? "também " : ""}em ${month}` : `Nada em ${month}`);

export function balancePage(store, today) {
  const month = monthOf(today);
  const { spentCents, mealCents } = balanceSpent(store.purchases(), month);
  const [split, splitNext] = [month, addMonths(month, 1)].map((each) => splitIn(store.purchases(), each));
  const { incomes, billCount, billCents, savings, savingCents, savedCents, leftCents } = monthBalance({ bills: store.bills(), incomes: store.incomes(), spentCents, month });
  const [first, ...others] = savings;
  const saving = first && linkRow(others.length ? "contas" : `conta/${first.bill.id}`, "Para guardar", minus(savingCents),
    others.length ? plural(savings.length, "conta do ano", "contas do ano") : `${first.bill.name}, em ${lower(first.until, today)}`, "goal");
  const billText = `${plural(billCount, "conta", "contas")}${savedCents ? `, ${reais(savedCents)} já guardados` : ""}`;
  const later = store.incomes().filter((income) => monthOf(income.date) > month);
  const day = ({ date }) => `dia ${Number(date.slice(8))}`;
  const earned = incomes.length > 1
    ? incomes.map((income) => linkRow(`entrada/${income.id}`, income.name, amount(income.cents), `Entrada, ${day(income)}`, "wallet"))
    : incomes.map((income) => linkRow(`entrada/${income.id}`, "Entradas", amount(income.cents), `${income.name}, ${day(income)}`, "wallet"));
  return html`<h1>Saldo e metas</h1><div class="split"><div class="stack">
      ${big(`${leftCents < 0 ? "Falta" : "Sobra"} em ${lower(month, today)}`, reais(Math.abs(leftCents)))}
      ${card([earned.length ? earned : linkRow("entrada", "Entradas", amount(0), "Nenhuma ainda", "wallet"),
        later.map((income) => linkRow(`entrada/${income.id}`, income.name, html`<span class="mute">${amount(income.cents)}</span>`, `Entra em ${longDate(income.date, today)}`, "wallet")),
        linkRow("contas", "Contas", minus(billCents - savedCents), billCount ? billText : "Nenhuma conta", "bill"), saving,
        linkRow("compras", "Compras", minus(spentCents - total(split)), mealCents ? `Fora R$ ${money(mealCents)} pagos com vale` : "", "bag"),
        split.length + splitNext.length > 0 && linkRow("compras", "Parcelas", minus(total(split)), nextSplit(total(split), total(splitNext), lower(addMonths(month, 1), today)), "list")])}
    </div>${panel("Metas", store.goals().length ? store.goals().map((goal) => goalRow(goal, today)) : linkRow("meta", "Nova meta", icon("next"), "", "goal"))}</div>`;
}

const change = (now, before) => (now === before ? html`<span class="mute">Igual</span>`
  : now > before ? html`<span class="badge">Subiu ${reais(now - before)}</span>` : html`<span class="badge ok">Caiu ${reais(before - now)}</span>`);

export function reportsPage(store, today) {
  const month = monthOf(today);
  const { totals, changes } = spendingReport(store.purchases(), today);
  const rows = CATEGORIES.map((name) => changes.find(({ category }) => category === name)).filter(Boolean);
  if (!store.purchases().length) return html`<h1>Relatórios</h1>${empty("Nenhuma compra ainda", "ler", "Ler nota")}`;
  const heavy = heaviest(store, today, 5).map(({ productId, name, category, days, perMonthCents }) =>
    linkRow(`item/${productId}`, name, html`<span class="num">${reais(perMonthCents)}</span>`, `Dura ${plural(days, "dia", "dias")}`, category));
  return html`<h1>Relatórios</h1><div class="split"><div class="stack">${panel("Gasto por mês", monthBars(totals))}${heavy.length > 0 && section("O que mais pesa no mês", card(heavy))}</div>
    ${rows.length > 0 && html`<div>${section(`${monthName(month, today)} contra ${lower(addMonths(month, -1), today)}`, card(rows.map(({ category, cents, beforeCents }) => row(category, change(cents, beforeCents), reais(cents), category))))}
      <div class="mute under">Os dois meses até o dia ${Number(today.slice(8))}</div></div>`}</div>`;
}

const field = (picture, name, input, target, kind = "") => html`<label class="row ${kind}" ${target && html`for="${target}"`}>${icon(picture)}<span>${name}</span>${input}</label>`;
const toggle = (name, text, on) => field("repeat", text, html`<input type="checkbox" role="switch" class="switch" name="${name}" ${on && "checked"}>`);
const nameField = (value) => field("pen", "Nome", html`<input name="name" autocomplete="off" required pattern=".*\\S.*" maxlength="40" value="${value}">`);

function moneyForm({ kind, id, title, cents, fields, remove, extra }) {
  return html`${head(title)}
    <form id="${kind}" class="stack money" data-id="${id}">
      <label class="value"><span>R$</span><input name="value" inputmode="numeric" autocomplete="off" value="${money(cents ?? 0)}" style="width:${money(cents ?? 0).length}ch" aria-label="Valor em reais"></label>
      <div class="card">${fields}</div>
      <div class="foot"><button class="btn go" ${!cents && "disabled"}>Salvar</button></div>
      ${extra}${id && html`<button type="button" class="btn remove" data-remove-money="${kind} ${id}">${icon("trash")}${remove}</button>`}
    </form>`;
}

export function billForm(bill, today) {
  const month = monthOf(today);
  const paid = bill?.paid.filter((payment) => payment.month === month || monthOf(payment.on) === month);
  return moneyForm({
    kind: "bill", id: bill?.id, title: bill ? bill.name : "Nova conta", cents: bill?.cents, remove: "Apagar conta",
    fields: [
      nameField(bill?.name),
      field("repeat", "Repete", choiceField("repeat", REPEATS[bill?.repeat ?? "month"])),
      field("date", "Mês", choiceField("yearMonth", MONTHS[(bill?.repeat === "year" ? bill.from : month).slice(5) - 1]), "yearMonth-choice", "yearly"),
      field("list", "Vezes", numberField({ id: "times", name: "times", value: bill?.times ?? 2, min: 2, max: 99 }), "times", "counted"),
      field("date", html`Vence no dia<small>1 a 31</small>`, numberField({ id: "due-day", name: "day", value: bill?.day ?? Number(today.slice(8)), min: 1, max: 31 }), "due-day"),
      toggle("varies", "O valor muda todo mês", bill?.varies)
    ],
    extra: paid?.map((payment) => html`<button type="button" class="btn" data-unpay="${bill.id} ${payment.month}">Desmarcar pagamento de ${lower(payment.month, today)}</button>`)
  });
}

export const incomeForm = (income, today) => moneyForm({
  kind: "income", id: income?.id, title: income ? income.name : "Nova entrada", cents: income?.cents, remove: "Apagar entrada",
  fields: [nameField(income?.name), field("date", "Data", dateField("date", income?.date ?? today)),
    toggle("monthly", "Todo mês", income?.monthly ?? true)]
});

export const goalForm = (goal, today) => moneyForm({
  kind: "goal", id: goal?.id, title: goal ? goal.name : "Nova meta", cents: goal?.targetCents, remove: "Apagar meta",
  fields: [nameField(goal?.name), field("wallet", "Já guardado", html`<input name="saved" class="cents" inputmode="numeric" autocomplete="off" value="${money(goal?.savedCents ?? 0)}">`),
    field("date", "Até", monthField("until", goal?.until ?? addMonths(monthOf(today), 12)))]
});

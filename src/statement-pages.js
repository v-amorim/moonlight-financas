import { longDate, money, monthName, monthOf } from "./format.js";
import { html, icon } from "./html.js";
import { amount, big, card, head, linkRow, panel, pictureOf, plural, row, section } from "./parts.js";
import { ownerLine } from "./people.js";
import { idOf, isBankExpense, isBankIncome, nameOfEntry } from "./statements.js";

export const isDoubt = ({ status }) => status === "ask";
const isKnown = (line) => !isDoubt(line) && !isBankExpense(line) && !isBankIncome(line);
const isMoved = ({ status }) => ["transfer", "card-payment"].includes(status);
const total = (rows) => rows.reduce((sum, { entry }) => sum + Math.abs(entry.cents), 0);
const day = (date, today) => longDate(date, today).toLowerCase();

export const recordQuestion = {
  purchase: { ask: "É a mesma compra?", hint: (name) => `Pode ser ${name}`, yes: "É a mesma", no: "Outra compra" },
  bill: { ask: "É o pagamento desta conta?", hint: (name) => `Pode ser ${name}`, yes: "É esta conta", no: "Outro gasto" },
  income: { ask: "É esta entrada?", hint: (name) => `Pode ser ${name}`, yes: "É esta", no: "Outra entrada" }
};
const moneyQuestion = {
  transfer: { ask: "É dinheiro entre as contas da casa?", hint: () => "Pode ser da casa", yes: "É da casa", no: "Não é" },
  "card-payment": { ask: "É o pagamento do cartão?", hint: () => "Pode ser o cartão", yes: "É do cartão", no: "Outro gasto" },
  refund: { ask: "É dinheiro devolvido?", hint: () => "Pode ser devolução", yes: "Foi devolvido", no: "Não é" },
  box: { ask: "De qual caixinha é?", hint: () => "Pode ser de uma caixinha", yes: "É esta", no: "Nenhuma" }
};
const questionOf = ({ status, record }) => (record ? recordQuestion[record.kind] : moneyQuestion[status]);

function doubtRow(line, today) {
  const [best] = line.candidates;
  return linkRow("extrato/duvidas", nameOfEntry(line.entry), html`${amount(Math.abs(line.entry.cents))}${icon("next")}`, html`${longDate(line.entry.date, today)}<br>${questionOf(best).hint(best.record?.name)}`, "wallet");
}

// The other side of a question: a record of the app, or another line of the bank.
function candidateRow({ record, entry }, today, right) {
  if (record) return row(record.name, html`${amount(record.cents)}${right}`, `No app, ${day(record.date, today)}`);
  return entry && row(nameOfEntry(entry), html`${amount(Math.abs(entry.cents))}${right}`, `No extrato, ${day(entry.date, today)}`);
}

// Several boxes may fit, and even a single one is shown by name.
function boxPanel({ key, entry, candidates }, today, store) {
  const { ask, yes, no } = moneyQuestion.box;
  const button = (text, answer, kind) => html`<button type="button" class="btn ${kind}" data-answer="${idOf(key)} ${answer}">${text}</button>`;
  return panel(ask, html`${row(nameOfEntry(entry), amount(Math.abs(entry.cents)), `No extrato, ${entry.cents < 0 ? "saiu" : "entrou"} ${day(entry.date, today)}`, "wallet")}
    ${candidates.map(({ box: id }, i) => {
      const box = store.box(id);
      return row(box.name, button(yes, i, "small"), ownerLine(store, box), pictureOf(box.name, "box"));
    })}
    <div class="answers">${button(no, "no")}</div>`);
}

function questionPanel(line, today, store) {
  if (line.candidates[0].box) return boxPanel(line, today, store);
  const { key, entry, candidates } = line;
  const { ask, yes, no } = questionOf(candidates[0]);
  const button = (text, answer, kind = "") => html`<button type="button" class="btn ${kind}" data-answer="${idOf(key)} ${answer}">${text}</button>`;
  const isOne = candidates.length === 1;
  return panel(ask, html`${row(nameOfEntry(entry), amount(Math.abs(entry.cents)), `No extrato, ${entry.cents < 0 ? "saiu" : "entrou"} ${day(entry.date, today)}`)}
    ${candidates.map((candidate, i) => candidateRow(candidate, today, !isOne && button(questionOf(candidate).yes, i, "small")))}
    <div class="${isOne ? "twin" : ""} answers">${button(no, "no")}${isOne && button(yes, 0, "go")}</div>`);
}

const listed = (rows, today) => card(rows.map(({ entry, record }) =>
  row(nameOfEntry(entry), amount(Math.abs(entry.cents)), record && record.name !== nameOfEntry(entry) ? `${longDate(entry.date, today)}, ${record.name}` : longDate(entry.date, today))));

const PARTS = {
  app: ["Já estavam no app", isKnown], novos: ["Gastos novos", isBankExpense], entradas: ["Entradas novas", isBankIncome]
};

function monthsOf(rows, today) {
  const months = rows.map(({ entry }) => monthOf(entry.date)).sort();
  return [...new Set([months[0], months.at(-1)])].map((month) => monthName(month, today).toLowerCase()).join(" a ");
}

export function statementPage(rows, isDraft, part, today, store) {
  const doubts = rows.filter(isDoubt);
  if (part === "duvidas") return html`${head("Para decidir")}<div class="columns">${doubts.map((line) => questionPanel(line, today, store))}</div>`;
  if (part in PARTS) return html`${head(PARTS[part][0])}${listed(rows.filter(PARTS[part][1]), today)}`;
  const [known, spent, earned] = Object.values(PARTS).map(([, test]) => rows.filter(test));
  const moved = known.filter(isMoved).length;
  const counted = (list, name, id, sub, picture) => list.length > 0 && linkRow(`extrato/${id}`, name, html`<span class="num">${list.length}</span>${icon("next")}`, sub, picture);
  return html`${head(isDraft ? `Extrato de ${monthsOf(rows, today)}` : "Extrato")}
    ${isDraft || doubts.length ? big("Falta decidir", doubts.length, isDraft && `de ${plural(rows.length, "lançamento", "lançamentos")}`) : ""}
    ${isDraft && card([counted(known, PARTS.app[0], "app", moved > 0 && `${moved} entre contas e cartão`, "check"),
      counted(spent, PARTS.novos[0], "novos", `R$ ${money(total(spent))}`, "bag"), counted(earned, PARTS.entradas[0], "entradas", `R$ ${money(total(earned))}`, "wallet")])}
    ${doubts.length > 0 && section("Para decidir", card(doubts.map((line) => doubtRow(line, today))))}
    ${isDraft && html`<div class="foot"><button type="button" class="btn go" data-save-statement>${doubts.length ? `Salvar ${rows.length - doubts.length} e decidir depois` : "Salvar extrato"}</button></div>`}`;
}

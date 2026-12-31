import { dateField } from "./fields.js";
import { longDate, money } from "./format.js";
import { html, icon, tile } from "./html.js";
import { amount, big, card, flow, head, linkRow, minus, pictureOf, plus, row, section, sum } from "./parts.js";
import { ownerField, ownerLine } from "./people.js";
import { isFromBank, nameOfEntry } from "./statements.js";

const MOVES = {
  start: { done: "Já estava guardado", picture: "box", signed: plus },
  put: { act: "Guardar", done: "Guardou", picture: "plus", signed: plus },
  take: { act: "Resgatar", done: "Resgatou", picture: "minus", signed: minus },
  yield: { act: "Rendeu", done: "Rendeu", picture: "chart", signed: plus }
};
const pictureOfBox = ({ name }) => pictureOf(name, "box");

export const boxesSection = (store) => html`${store.boxes().length > 0 && html`<section><h2 class="sec between"><span>Caixinhas</span>${amount(sum(store.boxes()))}</h2>
    ${card(store.boxes().map((box) => linkRow(`guardado/${box.id}`, box.name, amount(box.cents), ownerLine(store, box), pictureOfBox(box))))}</section>`}
  <button type="button" class="btn" data-go="caixinha">Nova caixinha</button>`;

// What went into the boxes and came out of them in the month. What they earned stays out of it.
export function movedRow({ putCents, takeCents }) {
  const parts = [putCents && `guardou ${money(putCents)}`, takeCents && `resgatou ${money(takeCents)}`].filter(Boolean);
  if (!parts.length) return null;
  const text = parts.join(" e ");
  return row("Caixinhas", putCents < takeCents ? flow("take", takeCents - putCents) : flow("put", putCents - takeCents), text[0].toUpperCase() + text.slice(1), "box");
}

function moveRow({ id, kind, cents, date }, today) {
  const { done, signed, picture } = MOVES[kind];
  return html`<button type="button" class="row" data-correct="${id}">${tile(picture)}<span>${done}<small>${longDate(date, today)}${isFromBank(id) && ", do extrato"}</small></span>${signed(cents)}</button>`;
}

// `estimate` is what the CDI says it earned since the last value known for sure.
export function boxPage({ id, name, cents, yieldCents, moves }, today, estimate = null) {
  const button = (kind, look) => html`<button type="button" class="btn ${look}" data-move="${kind} ${id}">${MOVES[kind].act}</button>`;
  return html`${head(name)}
    ${big("Guardado", `R$ ${money(cents)}`, yieldCents > 0 && `Rendeu R$ ${money(yieldCents)} até hoje`)}
    ${estimate?.cents > 0 && html`<p class="mute" id="estimate">Pelo CDI, rendeu mais R$ ${money(estimate.cents)} desde ${longDate(estimate.from, today).toLowerCase()}. É uma estimativa, antes do imposto</p>`}
    <div class="twin">${button("take")}${button("put", "go")}</div>
    ${moves.length > 0 && section("Movimentos", card(moves.map((move) => moveRow(move, today))))}
    <div class="foot"><button type="button" class="btn" data-go="caixinha/${id}">${icon("pen")}Mudar nome ou apagar</button></div>`;
}

export const boxForm = (box, store) => html`${head(box ? box.name : "Nova caixinha")}
  <form id="box" class="stack money" data-id="${box?.id}">
    <div class="card">
      <label class="row">${icon("pen")}<span>Nome</span><input name="name" class="well" autocomplete="off" required pattern=".*\\S.*" maxlength="40" value="${box?.name}"></label>
      ${!box && html`<label class="row">${icon("wallet")}<span>Já guardado</span><input name="saved" class="well cents" inputmode="numeric" autocomplete="off" value="${money(0)}"></label>`}
      <label class="row">${icon("chart")}<span>Rende<small>% do CDI</small></span><input name="cdi" class="well" inputmode="numeric" autocomplete="off" maxlength="3" value="${box?.cdi}"></label>
      ${ownerField(store, box)}
    </div>
    <div class="foot"><button class="btn go">Salvar</button></div>
    ${box && html`<button type="button" class="btn remove" data-remove-money="box ${box.id}">${icon("trash")}Apagar caixinha</button>`}
  </form>`;

// The bank gives the value and the day, so only the box can be wrong.
export const bankMoveChoice = ({ entry, box, boxes }, store, today) => html`${card([
  row(nameOfEntry(entry), amount(Math.abs(entry.cents)), `No extrato, ${longDate(entry.date, today).toLowerCase()}`, "wallet"),
  boxes.map((each) => (each.id === box
    ? row(each.name, icon("check"), "Está nesta", pictureOfBox(each))
    : row(each.name, html`<button class="btn small" value="${each.id}">É esta</button>`, ownerLine(store, each), pictureOfBox(each))))])}
  <button class="btn" value="none">Nenhuma</button>`;

export const moveDate = (today, date = today) => html`<label class="row">${icon("date")}<span>Data</span>${dateField("date", date, today)}</label>`;
export const moveButton = (kind, cents) => `${MOVES[kind].act} R$ ${money(cents)}`;

export function movedText(kind, cents, name) {
  const value = `R$ ${money(cents)}`;
  if (kind === "yield") return `${name} rendeu ${value}`;
  return `${MOVES[kind].done} ${value} ${kind === "put" ? "em" : "de"} ${name}`;
}

// Ticked boxes are the goal's. One that serves another goal says so, since a tick here takes it from there.
export function goalBoxes(store, goal) {
  const other = (box) => box.goal && box.goal !== goal?.id && store.goal(box.goal);
  const sub = (box) => ownerLine(store, box, other(box) ? `Na meta ${other(box).name}` : "");
  return store.boxes().length > 0 && section("Caixinhas desta meta", card(store.boxes().map((box) => html`<label class="row keep">
    <input type="checkbox" class="tick" name="box" value="${box.id}" ${goal && box.goal === goal.id && "checked"}>
    <span>${box.name}${sub(box) && html`<small>${sub(box)}</small>`}</span>${amount(box.cents)}</label>`)));
}

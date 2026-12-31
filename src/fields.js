import { CATEGORIES } from "./categories.js";
import { addMonths, dateIn, daysInMonth, monthName, monthOf, MONTHS } from "./format.js";
import { html, icon } from "./html.js";
import { INCOME_TYPES } from "./vouchers.js";

const WEEK = ["D", "S", "T", "Q", "Q", "S", "S"];

const hidden = (name, value, max) => html`<input type="hidden" name="${name}" value="${value}" ${max && html`data-max="${max}"`}>`;

export const REPEATS = { month: "Todo mês", year: "Todo ano", times: "Em vezes" };

// The lists a choice opens. Its name is also the name of the form's value.
export const MENUS = {
  category: { label: "Categorias", names: CATEGORIES, pictured: true },
  repeat: { label: "Repetições", names: Object.values(REPEATS) },
  yearMonth: { label: "Meses", names: MONTHS },
  type: { label: "Tipos de entrada", names: INCOME_TYPES },
  // The house's own names fill these when they open.
  owner: { label: "Donos", names: [], adds: "Nova pessoa" },
  voucher: { label: "Vales", names: [] },
  payment: { label: "Formas de pagamento", names: [] },
  card: { label: "Cartões", names: [] }
};

export const choiceField = (name, value, id = `${name}-choice`) => html`<span class="pick"><button type="button" class="choice" id="${id}" data-pick="${name}" aria-haspopup="listbox" aria-expanded="false" aria-describedby="${id}-value">
  <span id="${id}-value">${value}</span>${icon("down")}</button>${hidden(name, value)}</span>`;

const typedField = (kind, action, size) => (name, value, max) => html`<span class="pick well ${kind}"><input data-typed="${kind}" inputmode="numeric" autocomplete="off" maxlength="${size}" value="${written(value)}">
  <button type="button" data-pick="${kind}" aria-haspopup="dialog" aria-expanded="false" aria-label="${action}">${icon("date")}</button>${hidden(name, value, max)}</span>`;
export const dateField = typedField("date", "Abrir calendário", 10);
export const monthField = typedField("month", "Escolher mês", 7);

export const counted = (value, one, many) => (one ? `${value} ${value === 1 ? one : many}` : String(value));

export const numberField = ({ id, name, value, min, max, unit: [one, many] = [] }) => html`<span class="well number ${one && "worded"}"><button type="button" data-step="-1" aria-label="Diminuir" ${value <= min && "disabled"}>${icon("minus")}</button>
  <input id="${id}" name="${name}" inputmode="numeric" autocomplete="off" maxlength="${counted(max, one, many).length}" value="${counted(value, one, many)}" data-min="${min}" data-max="${max}" ${one && html`data-one="${one}" data-many="${many}"`}>
  <button type="button" data-step="1" aria-label="Aumentar" ${value >= max && "disabled"}>${icon("plus")}</button></span>`;

const option = (name, chosen, picture) => html`<button type="button" class="option" role="option" aria-selected="${String(chosen)}" data-choose="${name}" tabindex="-1">
  ${picture && icon(picture)}<span>${name}</span>${chosen && icon("check")}</button>`;
const newPerson = (name) => html`<button type="button" class="option" role="option" aria-selected="false" data-new-person tabindex="-1">${icon("plus")}<span>${name}</span></button>`;
export const choiceMenu = ({ names, pictured, adds }, chosen) => html`${names.map((name) => option(name, name === chosen, pictured && name))}${adds && newPerson(adds)}`;
export const suggestionMenu = (names) => html`${names.map((name) => option(name, false))}`;

const turner = (title, before, after, last) => html`<div class="turn"><button type="button" data-turn="-1" aria-label="${before}">${icon("back")}</button><b aria-live="polite">${title}</b>
  <button type="button" data-turn="1" aria-label="${after}" ${last && "disabled"}>${icon("next")}</button></div>`;
const cell = (value, name, { chosen, today, max, label }) => html`<button type="button" data-choose="${value}" aria-label="${label}" aria-pressed="${String(value === chosen)}" tabindex="-1"
  ${value === today && html`aria-current="date"`} ${max && value > max && "disabled"}>${name}</button>`;

export function calendar(month, { chosen, today, max }) {
  const start = new Date(`${month}-01T00:00:00Z`).getUTCDay();
  const title = monthName(month, "");
  return html`${turner(title, "Mês anterior", "Próximo mês", max && month >= monthOf(max))}
    <div class="days">${WEEK.map((letter) => html`<span aria-hidden="true">${letter}</span>`)}${Array.from({ length: start }, () => html`<i></i>`)}
      ${Array.from({ length: daysInMonth(month) }, (_, i) => cell(dateIn(month, i + 1), i + 1, { chosen, today, max, label: `${i + 1} de ${title.toLowerCase()}` }))}</div>
    <button type="button" class="link" data-choose="${today}">Hoje</button>`;
}

export function monthGrid(year, { chosen, today }) {
  return html`${turner(year, "Ano anterior", "Próximo ano")}
    <div class="months">${Array.from({ length: 12 }, (_, i) => addMonths(`${year}-01`, i)).map((month) => {
      const label = monthName(month, "");
      return cell(month, label.slice(0, 3), { chosen, today: monthOf(today), label });
    })}</div>`;
}

export const written = (value) => value.split("-").reverse().join("/");

// Phones show a keypad with no slash, so the slashes come from the digits.
export function slashed(text, kind) {
  const digits = text.replace(/\D/g, "");
  const parts = kind === "date" ? [digits.slice(0, 2), digits.slice(2, 4), digits.slice(4, 8)] : [digits.slice(0, 2), digits.slice(2, 6)];
  return parts.filter(Boolean).join("/");
}

// The typed date or month, or null when it does not exist or passes the limit. Without a year it is this year's.
export function readTyped(text, kind, { today, max }) {
  const parts = slashed(text, kind).split("/");
  const day = kind === "date" ? parts.shift() : "01";
  const [month, typedYear = today.slice(0, 4)] = parts;
  const year = typedYear.length === 2 ? `20${typedYear}` : typedYear;
  if (!/^\d{4}$/.test(year) || !(month >= "01" && month <= "12") || month.length !== 2) return null;
  const inMonth = `${year}-${month}`;
  if (day.length !== 2 || day < "01" || Number(day) > daysInMonth(inMonth)) return null;
  const value = kind === "date" ? `${inMonth}-${day}` : inMonth;
  return max && value > max ? null : value;
}

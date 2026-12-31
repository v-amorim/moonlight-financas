import { money } from "./format.js";
import { html, icon, tile } from "./html.js";
import { plain } from "./names.js";

const PICTURES = [
  ["power", ["energia", "luz"]], ["drop", ["agua", "gas"]], ["wifi", ["internet", "wifi", "celular", "telefone"]], ["key", ["aluguel", "condominio"]],
  ["gym", ["academia"]], ["play", ["streaming", "netflix", "spotify", "prime", "disney"]], ["plane", ["viagem", "ferias"]], ["shield", ["reserva", "emergencia"]]
];
export const pictureOf = (name, other) => PICTURES.find(([, words]) => words.some((word) => plain(name).split(/\s+/).includes(word)))?.[0] ?? other;

export const row = (name, right, sub, picture) => html`<div class="row">${picture && tile(picture)}<div>${name}${sub && html`<small>${sub}</small>`}</div>${right}</div>`;
export const linkRow = (page, name, right, sub, picture) => html`<a class="row" href="#${page}">${tile(picture)}<span>${name}${sub && html`<small>${sub}</small>`}</span>${right}</a>`;
export const card = (content, kind = "") => html`<div class="card ${kind}">${content}</div>`;
export const panel = (title, content, kind = "") => html`<section class="panel ${kind}"><h2>${title}</h2>${content}</section>`;
export const section = (title, content) => html`<section><h2 class="sec">${title}</h2>${content}</section>`;
export const amount = (cents) => html`<span class="num">${money(cents)}</span>`;
export const minus = (cents) => html`<span class="num">− ${money(cents)}</span>`;
export const plus = (cents) => html`<span class="num">+ ${money(cents)}</span>`;
const FLOWS = {
  in: { mark: "+ ", picture: "flowIn", said: "entrou" },
  out: { mark: "− ", picture: "flowOut", said: "saiu" },
  put: { mark: "", picture: "flowPut", said: "guardado" },
  take: { mark: "+ ", picture: "flowTake", said: "resgatado" }
};
export const flow = (kind, cents) => html`<span class="flow ${kind} num">${FLOWS[kind].mark}${money(cents)}${icon(FLOWS[kind].picture)}<span class="hidden">${FLOWS[kind].said}</span></span>`;
export const flowWord = (kind, word) => html`<span class="flow ${kind}">${icon(FLOWS[kind].picture)}${word}</span>`;
// The empty span takes the name of the page it leads to, which only the browser's history knows.
export const backButton = (kind = "") => html`<button type="button" class="back ${kind}" data-back>${icon("back")}<span></span></button>`;
export const head = (title) => html`<div class="head">${backButton()}<i aria-hidden="true">›</i><h1>${title}</h1></div>`;
export const empty = (text, page, label) => html`<div class="empty"><p>${text}</p>${page && html`<button type="button" class="btn" data-go="${page}">${label}</button>`}</div>`;
export const big = (label, value, sub) => html`<div><div class="mute">${label}</div><div class="big">${value}</div>${sub && html`<div class="mute">${sub}</div>`}</div>`;
export const plural = (count, one, many) => `${count} ${count === 1 ? one : many}`;
export const sum = (lines) => lines.reduce((total, line) => total + line.cents, 0);

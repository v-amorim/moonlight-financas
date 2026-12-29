import { money } from "./format.js";
import { html, icon, tile } from "./html.js";

export const row = (name, right, sub, picture) => html`<div class="row">${picture && tile(picture)}<div>${name}${sub && html`<small>${sub}</small>`}</div>${right}</div>`;
export const linkRow = (page, name, right, sub, picture) => html`<a class="row" href="#${page}">${tile(picture)}<span>${name}${sub && html`<small>${sub}</small>`}</span>${right}</a>`;
export const card = (content, kind = "") => html`<div class="card ${kind}">${content}</div>`;
export const panel = (title, content, kind = "") => html`<section class="panel ${kind}"><h2>${title}</h2>${content}</section>`;
export const section = (title, content) => html`<section><h2 class="sec">${title}</h2>${content}</section>`;
export const amount = (cents) => html`<span class="num">${money(cents)}</span>`;
export const head = (title) => html`<div class="head"><button type="button" class="back" data-back aria-label="Voltar">${icon("back")}</button><h1>${title}</h1></div>`;
export const big = (label, value, sub) => html`<div><div class="mute">${label}</div><div class="big">${value}</div>${sub && html`<div class="mute">${sub}</div>`}</div>`;
export const plural = (count, one, many) => `${count} ${count === 1 ? one : many}`;
export const sum = (lines) => lines.reduce((total, line) => total + line.cents, 0);

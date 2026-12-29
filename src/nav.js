import { html, icon } from "./html.js";

// The phone shows one button per group and tabs for the pages inside it. The computer lists every page.
const GROUPS = [
  { name: "Início", picture: "home", pages: [{ id: "inicio", picture: "home", name: "Início" }] },
  { name: "Compras", picture: "bag", pages: [{ id: "compras", picture: "bag", name: "Compras" }] },
  { name: "Casa", picture: "box", pages: [{ id: "estoque", picture: "box", name: "Estoque" }, { id: "lista", picture: "list", name: "Lista de compras", tab: "Lista" }] },
  { name: "Dinheiro", picture: "wallet", pages: [
    { id: "contas", picture: "bill", name: "Contas" }, { id: "saldo", picture: "goal", name: "Saldo e metas", tab: "Saldo" },
    { id: "tetos", picture: "cap", name: "Tetos" }, { id: "relatorios", picture: "chart", name: "Relatórios" }
  ] }
];
const SETTINGS = { id: "ajustes", picture: "sliders", name: "Ajustes" };
const PARENT = { compra: "compras", item: "compras", conta: "contas", entrada: "saldo", meta: "saldo" };

export const parentOf = (page) => PARENT[page];
export const inBar = (page) => page === "item" || GROUPS.some(({ pages }) => pages.some(({ id }) => id === page));

const addButton = html`<button type="button" class="go" data-add>${icon("plus")}Adicionar</button>`;
const link = (id, current, content) => html`<a href="#${id}" ${current && `aria-current=${current}`}>${content}</a>`;
const groupOf = (page) => GROUPS.find(({ pages }) => pages.some(({ id }) => id === (PARENT[page] ?? page)));

export function bar(page) {
  const buttons = GROUPS.map((group) => link(group.pages[0].id, group === groupOf(page) && "page", html`${icon(group.picture)}${group.name}`));
  return html`${buttons.slice(0, 2)}${addButton}${buttons.slice(2)}`;
}

export function tabs(page) {
  const pages = inBar(page) ? groupOf(page).pages : [];
  return html`${pages.length > 1 && html`<nav class="tabs" aria-label="${groupOf(page).name}">${pages.map(({ id, name, tab }) => link(id, id === page && "page", tab ?? name))}</nav>`}`;
}

export const side = (page) => html`<b>Moonlight Finanças</b>${[...GROUPS.flatMap(({ pages }) => pages), SETTINGS].map(({ id, picture, name }) =>
  link(id, id === (PARENT[page] ?? page) && "page", html`${icon(picture)}${name}`))}${addButton}`;

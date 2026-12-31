import { html, icon } from "./html.js";

// The phone shows one button per group and tabs for the pages inside it. The computer lists every page.
const GROUPS = [
  { name: "Início", picture: "home", pages: [{ id: "inicio", picture: "home", name: "Início" }] },
  { name: "Gastos", picture: "bag", pages: [{ id: "compras", picture: "bag", name: "Compras" }, { id: "tetos", picture: "cap", name: "Tetos" }, { id: "relatorios", picture: "chart", name: "Relatórios" }] },
  { name: "Dinheiro", picture: "wallet", pages: [
    { id: "saldo", picture: "goal", name: "Saldo" }, { id: "contas", picture: "bill", name: "Contas" },
    { id: "cartoes", picture: "card", name: "Cartões" }, { id: "caixinhas", picture: "safe", name: "Guardado" }
  ] },
  { name: "Casa", picture: "box", pages: [{ id: "estoque", picture: "box", name: "Estoque" }, { id: "lista", picture: "list", name: "Lista de compras", tab: "Lista" }] }
];
const SETTINGS = { id: "ajustes", picture: "sliders", name: "Ajustes" };
const PARENT = { compra: "compras", item: "compras", conta: "contas", cartao: "cartoes", fatura: "cartoes", entrada: "saldo", meta: "caixinhas", guardado: "caixinhas", caixinha: "caixinhas", pessoa: "ajustes", mercado: "lista", codigo: "mercado" };

export const parentOf = (page) => PARENT[page] ?? "inicio";
// Only the pages of the menu have a fixed name; the others are named by what they show.
export const nameOf = (page) => GROUPS.flatMap(({ pages }) => pages).find(({ id }) => id === page)?.name;
export const parentName = (page) => (parentOf(page) === SETTINGS.id ? SETTINGS.name : nameOf(parentOf(page)));
export const inBar = (page) => page === "item" || nameOf(page) !== undefined;

const addButton = html`<button type="button" class="go" data-add>${icon("plus")}Adicionar</button>`;
const link = (id, current, content) => html`<a href="#${id}" ${current && `aria-current=${current}`}>${content}</a>`;
const groupOf = (page) => GROUPS.find(({ pages }) => pages.some(({ id }) => id === (PARENT[page] ?? page)));

export function bar(page) {
  const buttons = GROUPS.map((group) => link(group.pages[0].id, group === groupOf(page) && "page", html`${icon(group.picture)}${group.name}`));
  return html`${buttons.slice(0, 2)}${addButton}${buttons.slice(2)}`;
}

export function tabs(page) {
  const pages = inBar(page) ? groupOf(page).pages : [];
  return html`${pages.length > 1 && html`<nav class="tabs" style="--count:${pages.length};--tab:${pages.findIndex(({ id }) => id === page)}" aria-label="${groupOf(page).name}">${pages.map(({ id, name, tab }) => link(id, id === page && "page", tab ?? name))}</nav>`}`;
}

export function side(page) {
  const entry = ({ id, picture, name }) => link(id, id === (PARENT[page] ?? page) && "page", html`${icon(picture)}${name}`);
  return html`<a class="brand" href="#inicio"><img src="assets/icon.svg" alt="" width="24" height="24">Moonlight Finanças</a>
    ${GROUPS.map(({ name, pages }) => html`${pages.length > 1 && html`<h2>${name}</h2>`}${pages.map(entry)}`)}<hr>${entry(SETTINGS)}${addButton}`;
}

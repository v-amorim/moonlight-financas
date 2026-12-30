import { choiceField } from "./fields.js";
import { html, icon } from "./html.js";
import { card, head, linkRow, section } from "./parts.js";

export const HOUSE = "Da casa";
const personOf = (store, { owner } = {}) => store.people().find(({ id }) => id === owner);

// Whose an item is. A house that wrote no names has nothing to tell apart.
export const ownerText = (store, item) => (store.people().length ? personOf(store, item)?.name ?? HOUSE : "");
export function withOwner(store, item, text) {
  const owner = ownerText(store, item);
  return owner && text ? `${owner}, ${text[0].toLowerCase()}${text.slice(1)}` : owner || text;
}

export const ownerNames = (store) => [...store.people().map(({ name }) => name), HOUSE];
export const ownerNamed = (store, name) => store.people().find((person) => person.name === name)?.id;
export const ownerField = (store, item) => store.people().length > 0 && html`<label class="row">${icon("home")}<span>De quem</span>${choiceField("owner", ownerText(store, item))}</label>`;

export const peopleSection = (store) => html`${store.people().length > 0 && section("Pessoas da casa", card(store.people().map(({ id, name }) => linkRow(`pessoa/${id}`, name, icon("next"), "", "home"))))}
  <button type="button" class="btn" data-go="pessoa">Nova pessoa</button>`;

export const personForm = (person) => html`${head(person ? person.name : "Nova pessoa")}
  <form id="person" class="stack money" data-id="${person?.id}">
    <div class="card"><label class="row">${icon("pen")}<span>Nome</span><input name="name" class="well" autocomplete="off" required pattern=".*\\S.*" maxlength="20" value="${person?.name}"></label></div>
    <div class="foot"><button class="btn go">Salvar</button></div>
    ${person && html`<button type="button" class="btn remove" data-remove-money="person ${person.id}">${icon("trash")}Apagar pessoa</button>`}
  </form>`;

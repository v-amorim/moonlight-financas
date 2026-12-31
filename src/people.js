import { choiceField } from "./fields.js";
import { html, icon } from "./html.js";
import { card, head, linkRow, section } from "./parts.js";
import { sign, SIGNS } from "./signs.js";

export const HOUSE = "Da casa";
const personOf = (store, { owner } = {}) => store.people().find(({ id }) => id === owner);
const signOf = (store, item) => {
  const owner = personOf(store, item);
  return owner ? owner.sign : "eclipse";
};

// Whose an item is. A house that wrote no names has nothing to tell apart.
export const ownerText = (store, item) => (store.people().length ? personOf(store, item)?.name ?? HOUSE : "");
export function withOwner(store, item, text) {
  const owner = ownerText(store, item);
  return owner && text ? `${owner}, ${text[0].toLowerCase()}${text.slice(1)}` : owner || text;
}

// The same words with the owner's sign before them. A person who chose none yet has only the name.
export function ownerLine(store, item, text = "") {
  const words = withOwner(store, item, text);
  if (!store.people().length) return words;
  const name = signOf(store, item);
  return html`${name && sign(name)}${words}`;
}

export const ownerNames = (store) => [...store.people().map(({ name }) => name), HOUSE];
export const ownerNamed = (store, name) => store.people().find((person) => person.name === name)?.id;
export function ownerSign(store, item) {
  const name = signOf(store, item);
  return name ? sign(name) : icon("home");
}
export const ownerField = (store, item) => html`<label class="row">${ownerSign(store, item)}<span>De quem</span>${choiceField("owner", personOf(store, item)?.name ?? HOUSE)}</label>`;
export const ownerCard = (store, item) => card(ownerField(store, item));

export const peopleSection =(store) => html`${store.people().length > 0 && section("Pessoas da casa", card(store.people().map(({ id, name }) => linkRow(`pessoa/${id}`, name, icon("next"), "", "home"))))}
  <button type="button" class="btn" data-go="pessoa">Nova pessoa</button>`;

// The sign nobody else has comes chosen.
function signChoice(person, people) {
  const taken = people.filter(({ id }) => id !== person?.id).map((other) => other.sign);
  const chosen = person?.sign ?? SIGNS.map(([name]) => name).find((name) => !taken.includes(name)) ?? "sun";
  return section("Ícone", html`<div class="signs" role="radiogroup" aria-label="Ícone">${SIGNS.map(([name, label]) =>
    html`<label><input type="radio" class="hidden" name="sign" value="${name}" ${name === chosen && "checked"}>${sign(name)}${label}</label>`)}</div>`);
}

export const personForm = (person, people = []) => html`${head(person ? person.name : "Nova pessoa")}
  <form id="person" class="stack money" data-id="${person?.id}">
    <div class="card"><label class="row">${icon("pen")}<span>Nome</span><input name="name" class="well" autocomplete="off" required pattern=".*\\S.*" maxlength="20" value="${person?.name}"></label></div>
    ${signChoice(person, people)}
    <div class="foot"><button class="btn go">Salvar</button></div>
    ${person && html`<button type="button" class="btn remove" data-remove-money="person ${person.id}">${icon("trash")}Apagar pessoa</button>`}
  </form>`;

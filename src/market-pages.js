import { longDate, money, sizeText } from "./format.js";
import { html, icon } from "./html.js";
import { cartTotal, lineCents, missing } from "./market.js";
import { amount, big, card, head, linkRow, minus, plural, row, section } from "./parts.js";

const price = (cents) => `R$ ${money(cents)}`;
const signed = (cents) => (cents < 0 ? minus(-cents) : amount(cents));

function lineRow(line, store) {
  const { size } = store.shelfItem({ name: line.name });
  const sub = line.quantity > 1 ? `${line.quantity} de ${price(line.unitCents)}` : size && sizeText(size);
  return html`<button type="button" class="row" data-line="${line.id}"><span>${line.name}${sub && html`<small>${sub}</small>`}</span>${amount(lineCents(line))}</button>`;
}

const takeButton = (name) => html`<button type="button" class="btn small" data-take="${name}" aria-label="Pegar: ${name}">Pegar</button>`;

export function cartPage(cart, store, today) {
  const left = missing(store.shoppingList(today), cart);
  return html`${head("Mercado")}
    <div class="hero">${big("No carrinho", price(cartTotal(cart)))}<div class="end"><b>${plural(left.length, "item", "itens")}</b><span class="mute">${left.length === 1 ? "falta" : "faltam"} da lista</span></div></div>
    <form id="cart-item"><input class="field" name="item" data-suggest="products" role="combobox" aria-autocomplete="list" aria-expanded="false" placeholder="Adicionar item" aria-label="Adicionar item" autocomplete="off" enterkeyhint="done"></form>
    ${left.length > 0 && section("Falta pegar", card(left.map(({ name }) => row(name, takeButton(name)))))}
    ${cart.lines.length > 0 && section("No carrinho", card(cart.lines.map((line) => lineRow(line, store))))}
    <div class="foot phone"><button type="button" class="btn go" data-go="codigo">${icon("scan")}Ler código</button></div>`;
}

const LIST = new Intl.ListFormat("pt-BR");

// What the label says beyond the price already filled in.
export function labelText({ cents, others, byWeight }) {
  if (byWeight) return `Na etiqueta: ${price(cents)} por quilo. Ponha o valor do seu pacote`;
  return others.length ? `A etiqueta também mostra ${LIST.format(others.map(price))}` : "";
}

export const lastPriceText = ({ cents, byWeight, place, date }, today) =>
  `Último preço: ${price(cents)}${byWeight ? " por quilo" : ""}${place ? ` em ${place}` : ""}, ${longDate(date, today).toLowerCase()}`;

const UNSURE = {
  name: ({ raw }) => `Na nota: ${raw}`, swap: ({ raw }) => `Na nota: ${raw}`, unit: ({ raw }) => `Na nota por peso: ${raw}`,
  discount: () => "Mais caro que na prateleira, mas a nota tem desconto", "price-and-quantity": () => "Preço e quantidade diferentes", weight: () => "Peso diferente"
};

function findingRow(finding, cart) {
  const { kind, reason, name, raw, quantity, cents } = finding;
  const lines = cart.lines.filter(({ id }) => finding.lineIds.includes(id));
  const taken = lines.reduce((sum, line) => sum + line.quantity, 0);
  const prices = () => `Na prateleira ${price(lines[0].unitCents)}, no caixa ${price(lines[0].unitCents + finding.unitCents)}`;
  const text = {
    duplicated: () => `Passou ${taken + quantity} vezes, você pegou ${taken}`,
    dearer: prices, cheaper: prices,
    missing: () => (quantity < taken ? `Passou ${taken - quantity}, você pegou ${taken}` : "Está no carrinho e não na nota"),
    unknown: () => "Está na nota e não no carrinho",
    uncertain: () => UNSURE[reason](finding)
  }[kind]();
  return row(name ?? raw, signed(cents), text);
}

// What to ask back at the counter comes first, and what only the person can tell comes last.
export function checkPage({ cart, findings }, receipt) {
  const of = (...kinds) => findings.filter(({ kind }) => kinds.includes(kind));
  const part = (title, list) => list.length > 0 && section(title, card(list.map((finding) => findingRow(finding, cart))));
  const claims = of("duplicated", "dearer");
  const claimed = claims.reduce((sum, { cents }) => sum + cents, 0);
  const right = cart.lines.length - new Set(findings.flatMap(({ lineIds }) => lineIds)).size;
  return html`${head("Conferir o caixa")}
    ${claimed ? big("O caixa cobrou a mais", price(claimed), "Mostre no balcão antes de sair") : big("Nada cobrado a mais", price(receipt.totalCents), "Total da nota")}
    ${part("Reclamar", claims)}${part("Não passou", of("missing"))}${part("Para conferir", of("uncertain", "cheaper"))}${part("Fora do carrinho", of("unknown"))}
    ${card(linkRow(`nota/${receipt.key}`, "Certos", icon("next"), plural(right, "item", "itens"), "check"))}
    <div class="foot"><button type="button" class="btn go" data-save-receipt>Salvar compra, ${price(receipt.totalCents)}</button></div>`;
}

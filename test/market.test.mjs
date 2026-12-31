import assert from "node:assert/strict";
import { test } from "node:test";
import {
  addItem, assign, cartTotal, changeLine, changeQuantity, checkReceipt, compareNames, emptyCart, forgotten, lineCents, missing, readProduct, readWeighedCode, removeLine, undoLast
} from "../src/market.js";
import { fromDocuments } from "../src/documents.js";
import { readLabel } from "../src/label.js";
import { checkPage } from "../src/market-pages.js";
import { sampleData, sampleReceipt } from "../src/sample.js";
import { watchWrong } from "../src/scan.js";
import { watchShelf } from "../src/shelf.js";
import { createStore } from "../src/store.js";

const TODAY = "2026-12-29";
const MILK_EAN = "7891000100103";
const OTHER_EAN = "7891000315507";
const TAKE_3_PAY_2 = { kind: "take-pay", take: 3, pay: 2 };
const HALF_SECOND = { kind: "second-off", percent: 50 };
const CLUB_FROM_3 = { kind: "club", from: 3, unitCents: 399 };

const unit = (name, quantity, unitCents, more) => ({ name, quantity, unit: "un", unitCents, ...more });
const weighed = (name, grams, unitCents, more) => ({ name, quantity: grams, unit: "g", unitCents, ...more });
const fill = (...items) => items.reduce((cart, item, i) => addItem(cart, { id: `line-${i}`, addedAt: i, ...item }).cart, emptyCart());

const sold = (name, quantity, unitPrice, more) => ({ name, code: name, quantity, unit: "UN", unitPrice, totalCents: Math.round(quantity * unitPrice * 100), ...more });
const byKilo = (name, quantity, unitPrice, more) => sold(name, quantity, unitPrice, { unit: "KG", ...more });
const receiptOf = (items, discountCents = 0) => ({ items, discountCents, totalCents: items.reduce((sum, item) => sum + item.totalCents, 0) - discountCents });
const check = (cart, items, discountCents, options) => checkReceipt(cart, receiptOf(items, discountCents), options);
const found = (result) => result.findings.map(({ kind, cents }) => [kind, cents]).sort();
const reasons = (result) => result.findings.map(({ kind, reason }) => [kind, reason]).sort();

test("adding the same code or product again raises the quantity and says so", () => {
  const first = addItem(emptyCart(), { id: "a", ...unit("Leite integral 1L", 1, 499, { ean: MILK_EAN, productId: "milk" }) });
  assert.equal(first.outcome, "added");
  const byCode = addItem(first.cart, { id: "b", ...unit("Leite", 2, 499, { ean: MILK_EAN }) });
  assert.deepEqual([byCode.outcome, byCode.line.id, byCode.line.quantity, byCode.cart.lines.length], ["raised", "a", 3, 1]);
  const byProduct = addItem(byCode.cart, { id: "c", ...unit("Outro nome", 1, 499, { productId: "milk" }) });
  assert.deepEqual([byProduct.outcome, byProduct.line.quantity], ["raised", 4]);
});

test("the same code with another price keeps the first price and tells the other", () => {
  const { line, otherUnitCents } = addItem(fill(unit("Leite", 1, 499, { ean: MILK_EAN })), { id: "b", ...unit("Leite", 1, 549, { ean: MILK_EAN }) });
  assert.deepEqual([line.unitCents, line.quantity, otherUnitCents], [499, 2, 549]);
});

test("another brand or another price of the same product is its own line, and says which line is alike", () => {
  const cart = fill(unit("Leite", 1, 499, { ean: MILK_EAN, productId: "milk" }));
  for (const other of [unit("Leite", 1, 499, { ean: OTHER_EAN, productId: "milk" }), unit("Leite", 1, 549, { productId: "milk" })]) {
    const { outcome, alikeId, cart: next } = addItem(cart, { id: "b", ...other });
    assert.deepEqual([outcome, alikeId, next.lines.length], ["added", "line-0", 2]);
  }
});

test("quantity changes, removal and undo, without changing the cart given", () => {
  const cart = fill(unit("Leite", 1, 499), unit("Ovos", 1, 1290));
  const more = changeQuantity(cart, "line-0", 5);
  assert.equal(cartTotal(more), 5 * 499 + 1290);
  assert.equal(cartTotal(undoLast(more)), 499 + 1290);
  assert.deepEqual(removeLine(cart, "line-0").lines.map(({ name }) => name), ["Ovos"]);
  assert.deepEqual(undoLast(removeLine(cart, "line-0")).lines, cart.lines);
  assert.equal(changeQuantity(cart, "line-0", 0).lines.length, 1);
  assert.equal(cartTotal(cart), 499 + 1290);
  assert.deepEqual(undoLast(emptyCart()), emptyCart());
  const undone = undoLast(more);
  assert.equal(undoLast(undone), undone);
});

test("a corrected line keeps its place and what was not corrected", () => {
  const cart = fill(unit("Leite", 2, 499), unit("Ovos", 1, 1290));
  const next = changeLine(cart, "line-0", { unitCents: 549 });
  assert.deepEqual(next.lines.map(({ name, quantity, unitCents }) => [name, quantity, unitCents]), [["Leite", 2, 549], ["Ovos", 1, 1290]]);
  assert.equal(cartTotal(undoLast(next)), 2 * 499 + 1290);
});

test("tells a product's code from any other number", () => {
  const isCode = (text) => readProduct(text)?.ean === text;
  assert.deepEqual([MILK_EAN, OTHER_EAN, "96385074", "7891000100104", "96385075", "123", "https://example.com"].map(isCode), [true, true, true, false, false, false, false]);
});

const at = (text, x, y, height, width = text.length * height * .5) => ({ text, x, y, height, width });
const SIZE = { width: 600, height: 300 };

test("a shelf label gives the product and the price printed biggest, and stays silent when in doubt", () => {
  const name = at("CORTADOR UNHA MODELO XY1234", 250, 60, 24);
  const rest = [at("000000000012", 120, 150, 14), at("CODIGO: 123456", 110, 190, 12), at("UN 0001", 220, 200, 16), at("LOJA EXEMPLO", 480, 180, 14)];
  const read = (...items) => readLabel([name, ...rest, ...items], SIZE);
  assert.deepEqual(read(at("9,98", 330, 130, 60)), { cents: 998, others: [], text: "CORTADOR UNHA MODELO XY1234", byWeight: false });
  assert.equal(read(at("R$ 1.298,00", 330, 130, 60))?.cents, 129800, "thousands");
  assert.equal(read(at("7", 300, 130, 60, 30), at(",49", 335, 115, 30, 34)).cents, 749, "small cents beside the number");
  assert.equal(read(at(",49", 335, 115, 30, 34)), null, "the number before the cents was not read");
  assert.equal(read(at("17,99", 330, 130, 60), at("DE R$ 24,90 POR", 330, 85, 20), at("kg R$ 11,24", 330, 180, 16)).cents, 1799);
  assert.deepEqual(read(at("9,49", 330, 130, 60), at("R$ 8,79 cada", 330, 180, 18)).others, [879]);
  assert.equal(read(at("R$ 8,79 cada", 330, 180, 18)), null, "an offer is never taken for the price");
  assert.equal(read(at("5,98", 330, 130, 60), at("kg", 420, 150, 20)).byWeight, true);
  assert.equal(readLabel([], SIZE), null);
  const other = [at("ACESSORIOS DONNA", 250, -200, 24), at("3,99", 330, -130, 60)];
  assert.deepEqual(read(at("9,98", 330, 130, 60), ...other), { cents: 998, others: [399], text: "CORTADOR UNHA MODELO XY1234", byWeight: false }, "the label in the middle wins");
});

test("a price counts once two pictures agree, joined with the code, and a code alone waits for the label", async () => {
  const picture = async () => SIZE;
  const label = (price) => [at("CAFE LUAR 500G", 250, 60, 24), at(price, 330, 130, 60)];
  const watching = (...answers) => {
    const labels = { state: "ready", read: async () => answers.shift() ?? [] };
    return { labels, see: watchShelf(labels, picture) };
  };
  const settle = async (see, code) => {
    for (let i = 0; i < 8; i++) {
      const found = see(code);
      if (found) return found;
      await new Promise(setImmediate);
    }
    return null;
  };
  const agreed = watching(label("1,89"), label("18,98"), [], label("18,98"));
  assert.deepEqual(await settle(agreed.see, { ean: MILK_EAN }), { ean: MILK_EAN, label: { cents: 1898, others: [], text: "CAFE LUAR 500G", byWeight: false } });
  assert.deepEqual(await settle(watching().see, { ean: MILK_EAN }), { ean: MILK_EAN }, "no label beside the code");
  assert.equal(await settle(watching(label("1,89"), label("18,98")).see, null), null, "two pictures that disagree");
  const wavering = Array.from({ length: 8 }, (_, i) => label(i % 2 ? "1,89" : "18,98"));
  assert.deepEqual(await settle(watching(...wavering).see, { ean: MILK_EAN }), { ean: MILK_EAN }, "a price that never settles does not hold the code");
  const closed = watching(label("18,98"));
  closed.labels.state = "failed";
  assert.deepEqual(closed.see({ ean: MILK_EAN }), { ean: MILK_EAN }, "without the reader the code still works at once");
});

test("the camera warns only after another kind of code stays in sight, and stops once it is gone", () => {
  const told = [];
  const watch = watchWrong((is) => told.push(is));
  for (const [isWrong, now] of [[true, 0], [false, 100], [false, 2200], [true, 2300], [true, 3000]]) watch(isWrong, now);
  assert.deepEqual(told, []);
  watch(true, 3100);
  watch(true, 3500);
  watch(false, 5000);
  assert.deepEqual(told, [true]);
  watch(false, 5600);
  assert.deepEqual(told, [true, false]);
});

test("the house learns a code's name and price, and a purchase after that updates the price", () => {
  const store = createStore(sampleData(TODAY));
  assert.deepEqual(store.shelfItem({ ean: MILK_EAN }), { name: "", productId: null, size: null, last: null });
  store.learnCode(MILK_EAN, { name: "Pão de queijo", cents: 1590, date: TODAY });
  assert.deepEqual(store.shelfItem({ ean: MILK_EAN }).last, { cents: 1590, byWeight: false, place: null, date: TODAY });
  const coffee = store.shelfItem({ name: "café" });
  assert.deepEqual([coffee.name, coffee.productId, coffee.size, coffee.last.cents, coffee.last.place], ["Café", "coffee", { amount: 500, unit: "g" }, 1690, "Atacado"]);
  store.learnCode(OTHER_EAN, { name: "Café", cents: 2000, date: "2026-01-01" });
  assert.equal(store.shelfItem({ ean: OTHER_EAN }).last.cents, 1690);
  assert.equal(createStore(fromDocuments(store.documents())).shelfItem({ ean: MILK_EAN }).name, "Pão de queijo");
});

test("the check page says what to ask back, what did not pass and what is right", () => {
  const cart = fill(unit("Café", 1, 1890), unit("Arroz", 1, 2790), unit("Detergente", 1, 249), unit("Leite integral", 6, 479));
  const receipt = { key: "k", ...receiptOf([sold("Café", 2, 18.9), sold("Arroz", 1, 29.9), sold("Leite integral", 6, 4.79), sold("Vela", 1, 5)]) };
  const page = String(checkPage({ cart, ...checkReceipt(cart, receipt) }, receipt)).replace(/<[^>]*>/g, " ").replace(/\s+/g, " ");
  for (const text of ["O caixa cobrou a mais R$ 20,90", "Passou 2 vezes, você pegou 1 18,90", "Na prateleira R$ 27,90, no caixa R$ 29,90 2,00", "Está no carrinho e não na nota − 2,49", "Está na nota e não no carrinho 5,00", "Certos 1 item"]) {
    assert.ok(page.includes(text), `${text} is not in: ${page}`);
  }
  const right = { key: "k", ...receiptOf([sold("Café", 1, 18.9)]) };
  const one = fill(unit("Café", 1, 1890));
  assert.match(String(checkPage({ cart: one, ...checkReceipt(one, right) }, right)), /Nada cobrado a mais/);
});

test("every kind of difference the check finds has words of its own", () => {
  const cart = fill(unit("Café", 1, 1890));
  const receipt = { key: "k", totalCents: 1 };
  const base = { lineIds: ["line-0"], items: [0], name: "Café", raw: "CAFE", quantity: 1, unitCents: 10, cents: 10 };
  const uncertain = ["name", "swap", "unit", "discount", "price-and-quantity", "weight"].map((reason) => ({ ...base, kind: "uncertain", reason }));
  const others = ["duplicated", "dearer", "cheaper", "missing"].map((kind) => ({ ...base, kind, reason: null }));
  assert.doesNotMatch(String(checkPage({ cart, findings: [...uncertain, ...others] }, receipt)), /undefined|NaN|null/);
});

test("take 3 pay 2 counts only whole groups", () => {
  const cost = (quantity) => cartTotal(fill(unit("Iogurte", quantity, 400, { promo: TAKE_3_PAY_2 })));
  assert.deepEqual([2, 3, 4, 6].map(cost), [800, 800, 1200, 1600]);
});

test("the second unit with a percent off, half a cent up", () => {
  const cost = (quantity) => cartTotal(fill(unit("Sabonete", quantity, 299, { promo: HALF_SECOND })));
  assert.deepEqual([1, 2, 3, 4].map(cost), [299, 449, 748, 898]);
});

test("the club price starts at its quantity, for units and for weight", () => {
  assert.deepEqual([2, 3].map((quantity) => cartTotal(fill(unit("Café", quantity, 499, { promo: CLUB_FROM_3 })))), [998, 1197]);
  const meat = (grams) => cartTotal(fill(weighed("Patinho", grams, 4000, { promo: { kind: "club", from: 1000, unitCents: 3000 } })));
  assert.deepEqual([999, 1000].map(meat), [3996, 3000]);
});

test("a weighed item rounds half a cent up, pack by pack", () => {
  assert.equal(cartTotal(fill(weighed("Banana", 345, 590))), 204);
  assert.equal(cartTotal(fill(weighed("Banana", 250, 598))), 150);
  assert.equal(cartTotal(fill(weighed("Banana", 249, 598))), 149);
  const two = fill(weighed("Banana", 250, 598), weighed("Banana", 250, 598));
  assert.deepEqual([two.lines.length, two.lines[0].quantity, cartTotal(two)], [1, 500, 300]);
  assert.equal(cartTotal(changeQuantity(two, "line-0", 501)), 300);
});

test("the price printed on a scale label is what counts", () => {
  assert.equal(cartTotal(fill(weighed("Queijo", 212, 5990, { labelCents: 1273 }))), 1273);
});

test("what is missing from the list, by product and by plain name", () => {
  const list = [{ name: "Leite integral" }, { name: "Café" }, { name: "Ovos" }, { name: "Dove" }, { name: "Pão", ticked: true }, { name: "Arroz", productId: "rice" }];
  const cart = fill(unit("LTE INTEG 1L", 1, 499), unit("cafe", 1, 1890), unit("Vigor", 1, 300), unit("Tio João", 1, 2890, { productId: "rice" }));
  assert.deepEqual(missing(list, cart).map(({ name }) => name), ["Ovos", "Dove"]);
});

test("what the stock says is ending and is in no list and no cart", () => {
  const store = createStore(sampleData(TODAY));
  const cart = fill(unit("Café Pilão", 1, 1890, { productId: "coffee" }));
  const names = (list) => forgotten(store.stock(TODAY), cart, list).map(({ product }) => product.name);
  assert.deepEqual(names(), ["Sabão em pó", "Leite integral", "Detergente"]);
  assert.deepEqual(names([{ name: "Detergente" }]), ["Sabão em pó", "Leite integral"]);
  assert.deepEqual(names(store.shoppingList(TODAY)), []);
});

test("reads the weight or the price of a scale label, by the store's layout", () => {
  const weight = { codeDigits: 5, valueDigits: 5, holds: "weight" };
  const price = { codeDigits: 4, valueDigits: 6, holds: "price" };
  assert.deepEqual(readWeighedCode("2001230003456", weight), { code: "00123", grams: 345 });
  assert.deepEqual(readWeighedCode("2012300012735", price), { code: "0123", cents: 1273 });
  assert.equal(readWeighedCode("2001230003458", weight), null);
  assert.equal(readWeighedCode(MILK_EAN, weight), null);
  assert.equal(readWeighedCode("200123000345", weight), null);
});

test("names are the same, alike or different", () => {
  const cases = [
    ["Leite integral 1L", "LTE INTEG 1L", true, true],
    ["Leite UHT integral 1L", "LTE INTEG 1L", true, true],
    ["Refrigerante Coca Cola zero 2L", "RFG COCA COLA 2L", false, true],
    ["Leite integral 1L", "LEITE INTEGRAL 2L", false, true],
    ["Leite integral 1L", "LTE DESN 1L", false, true],
    ["Shampoo Dove 400ml", "SHP DOVE 400ML", false, true],
    ["Óleo de soja 900ml", "AMAC COMFORT 900ML", false, false],
    ["Leite integral 1L", "CR LEITE ITALAC 200G", false, false],
    ["Sal", "SALSICHA", false, true],
    ["Pó", "PORCO", false, false]
  ];
  for (const [one, other, same, alike] of cases) {
    const compared = compareNames(one, other);
    assert.deepEqual([compared.same, compared.alike], [same, alike], `${one} | ${other} ${compared.score}`);
  }
});

test("names that differ in one word on each side are never surely the same, however long", () => {
  const long = (flavour) => `Biscoito recheado sabor ${flavour} pacote economico familia grande especial`;
  const compared = compareNames(long("morango"), long("baunilha"));
  assert.ok(compared.score > 0.85);
  assert.equal(compared.same, false);
});

test("pairs everything at once, not one by one", () => {
  assert.deepEqual(assign([[5, 4], [4, 1]]), [1, 0]);
  assert.deepEqual(assign([[-1, 2], [-1, 3]]), [null, 1]);
  assert.deepEqual(assign([[1, 1, 9]]), [2]);
  assert.deepEqual(assign([]), []);
});

test("pairs as well as trying every way does", () => {
  const best = (scores, row = 0, used = []) => (row === scores.length ? 0 : Math.max(best(scores, row + 1, used),
    ...scores[row].map((score, column) => (used.includes(column) ? -Infinity : score + best(scores, row + 1, [...used, column])))));
  let seed = 7;
  const next = (below) => (seed = seed * 48271 % 2147483647) % below;
  for (let round = 0; round < 200; round++) {
    const columns = 1 + next(5);
    const scores = Array.from({ length: 1 + next(5) }, () => Array.from({ length: columns }, () => next(12) - 2));
    const columnOf = assign(scores);
    const taken = columnOf.filter((column) => column !== null);
    assert.equal(new Set(taken).size, taken.length);
    assert.equal(columnOf.reduce((sum, column, row) => sum + (column === null ? 0 : scores[row][column]), 0), best(scores), JSON.stringify(scores));
  }
});

const breakfast = () => fill(unit("Leite integral 1L", 2, 499), unit("Café Pilão 500g", 1, 1890), weighed("Banana prata", 1000, 590));
const breakfastSold = (milk = 2, coffee = 18.9) => [sold("LTE INTEG 1L", milk, 4.99), sold("CAFE PILAO 500G", 1, coffee), byKilo("BANANA PRATA KG", 1, 5.9)];

test("a receipt that agrees has no finding", () => {
  const result = check(breakfast(), breakfastSold());
  assert.deepEqual(result, { findings: [], differenceCents: 0, explainedCents: 0, uncertainCents: 0, extraDiscountCents: 0, restCents: 0 });
});

test("a product on several lines is normal when the quantities add up", () => {
  const cart = fill(unit("Leite integral 1L", 3, 499));
  const one = sold("LTE INTEG 1L", 1, 4.99);
  assert.deepEqual(found(check(cart, [one, one, one])), []);
  assert.deepEqual(found(check(cart, [one, one, one, one])), [["duplicated", 499]]);
});

test("names what was charged twice, not charged, dearer, cheaper and never scanned", () => {
  const twice = check(breakfast(), breakfastSold(3));
  assert.deepEqual([found(twice), twice.findings[0].quantity, twice.findings[0].lineIds, twice.findings[0].items], [[["duplicated", 499]], 1, ["line-0"], [0]]);
  assert.deepEqual(found(check(breakfast(), breakfastSold().slice(1))), [["missing", -998]]);
  assert.deepEqual(found(check(breakfast(), breakfastSold(1))), [["missing", -499]]);
  const dearer = check(breakfast(), breakfastSold(2, 19.9));
  assert.deepEqual([found(dearer), dearer.findings[0].unitCents, dearer.explainedCents, dearer.differenceCents], [[["dearer", 100]], 100, 100, 100]);
  assert.deepEqual(found(check(breakfast(), breakfastSold(2, 17.9))), [["cheaper", -100]]);
  assert.deepEqual(found(check(breakfast(), [...breakfastSold(), sold("PILHA ALCALINA AA", 1, 12.5)])), [["unknown", 1250]]);
});

test("the difference of a unit price is for one unit, and one cent per receipt line is rounding", () => {
  const cart = fill(unit("Leite integral 1L", 12, 499));
  const [finding] = check(cart, [sold("LTE INTEG 1L", 12, 5.0)]).findings;
  assert.deepEqual([finding.kind, finding.unitCents, finding.cents], ["dearer", 1, 12]);
  const coffee = fill(unit("Café Pilão 500g", 1, 1890));
  assert.deepEqual(found(check(coffee, [sold("CAFE PILAO 500G", 1, 18.91)])), []);
  assert.equal(check(coffee, [sold("CAFE PILAO 500G", 1, 18.91)]).restCents, 1);
  assert.deepEqual(found(check(coffee, [sold("CAFE PILAO 500G", 1, 18.92)])), [["dearer", 2]]);
});

test("names too different are uncertain, never an accusation", () => {
  const cart = fill(unit("Leite integral 1L", 2, 499));
  assert.deepEqual(reasons(check(cart, [sold("LTE DESN 1L", 3, 4.99)])), [["uncertain", "name"]]);
  assert.deepEqual(reasons(check(cart, [sold("LTE DESN 1L", 2, 5.49)])), [["uncertain", "name"]]);
  assert.deepEqual(reasons(check(cart, [sold("PIRACANJUBA CX", 2, 4.99)])), [["uncertain", "name"]]);
  assert.deepEqual(reasons(check(cart, [sold("LTE INTEG 1L", 3, 5.49)])), [["uncertain", "price-and-quantity"]]);
});

test("an alike name with the same price and quantity needs no finding", () => {
  assert.deepEqual(found(check(fill(unit("Shampoo Dove 400ml", 1, 1990)), [sold("SH DOVE 400ML", 1, 19.9)])), []);
});

test("a learned link wins over a better name, and makes a strange name sure", () => {
  const cart = fill(unit("Leite", 2, 499, { productId: "milk" }), unit("Creme", 2, 499, { productId: "cream" }));
  const products = { A1: "cream", B2: "milk" };
  const productOf = (item) => products[item.code];
  const items = [sold("LEITE", 2, 4.99, { code: "A1" }), sold("XPTO", 3, 4.99, { code: "B2" })];
  const linked = check(cart, items, 0, { productOf });
  assert.deepEqual([found(linked), linked.findings[0].lineIds], [[["duplicated", 499]], ["line-0"]]);
  assert.equal(check(cart, items).findings.some(({ kind }) => kind === "duplicated"), false);
  const milk = fill(unit("Leite", 2, 499, { productId: "milk" }));
  assert.deepEqual(found(check(milk, [sold("LEITE", 2, 4.99), sold("XPTO", 3, 5.49, { code: "B2" })], 0, { productOf })), [["uncertain", 649], ["unknown", 998]]);
});

test("the bar code on the receipt links the line, and another bar code never does", () => {
  const cart = fill(unit("Bebida láctea", 1, 499, { ean: MILK_EAN }));
  assert.deepEqual(found(check(cart, [sold("XPTO", 2, 4.99, { code: `0${MILK_EAN}` })])), [["duplicated", 499]]);
  assert.deepEqual(reasons(check(cart, [sold("BEBIDA LACTEA", 1, 4.99, { code: OTHER_EAN })])), [["uncertain", "swap"]]);
});

test("the item code of a scale label links the line", () => {
  const layout = { codeDigits: 5, valueDigits: 5, holds: "weight" };
  const cart = fill(weighed("Fruta", 345, 1000, { ean: "2001230003456" }));
  assert.deepEqual(found(check(cart, [byKilo("XPTO", 0.345, 12, { code: "123" })], 0, { layout })), [["dearer", 69]]);
  assert.deepEqual(reasons(check(cart, [byKilo("XPTO", 0.345, 12, { code: "123" })])), [["missing", null], ["unknown", null]]);
});

test("two flavours of one product are one amount, on one line or on two", () => {
  const productOf = () => "yogurt";
  const two = fill(unit("Iogurte morango", 2, 350, { productId: "yogurt", ean: MILK_EAN }), unit("Iogurte coco", 1, 350, { productId: "yogurt", ean: OTHER_EAN }));
  assert.equal(two.lines.length, 2);
  assert.deepEqual(found(check(two, [sold("IOG", 3, 3.5)], 0, { productOf })), []);
  assert.deepEqual(found(check(two, [sold("IOG MOR", 1, 3.5), sold("IOG COCO", 3, 3.5)], 0, { productOf })), [["duplicated", 350]]);
});

test("one too many beside one too few is a swap, not two mistakes", () => {
  const cart = fill(unit("Leite integral 1L", 2, 499), unit("Leite desnatado 1L", 1, 499));
  assert.deepEqual(reasons(check(cart, [sold("LTE INTEG 1L", 3, 4.99)])), []);
  const prices = fill(unit("Leite integral 1L", 2, 499), unit("Leite desnatado 1L", 1, 549));
  assert.deepEqual(found(check(prices, [sold("LTE INTEG 1L", 3, 4.99)])), [["uncertain", -50]]);
});

test("a promotion may come in the item, in the discount, or not at all", () => {
  const cart = fill(unit("Iogurte grego", 3, 400, { promo: TAKE_3_PAY_2 }));
  assert.deepEqual(found(check(cart, [sold("IOG GREGO", 2, 4)])), []);
  assert.deepEqual(found(check(cart, [sold("IOG GREGO", 3, 4)], 400)), []);
  const forgottenPromo = check(cart, [sold("IOG GREGO", 3, 4)]);
  assert.deepEqual([found(forgottenPromo), reasons(forgottenPromo)], [[["dearer", 400]], [["dearer", "promo"]]]);
  const half = fill(unit("Sabonete Dove 90g", 2, 299, { promo: HALF_SECOND }));
  assert.deepEqual(found(check(half, [sold("SAB DOVE 90G", 1, 2.99), sold("SAB DOVE 90G", 1, 1.5)])), []);
  assert.deepEqual(found(check(half, [sold("SAB DOVE 90G", 2, 2.99)], 149)), []);
});

test("a discount that could pay for a higher price stops the accusation", () => {
  const cart = fill(unit("Café Pilão 500g", 1, 1890), unit("Leite integral 1L", 1, 499));
  const items = [sold("CAFE PILAO 500G", 1, 19.9), sold("LTE INTEG 1L", 1, 5.49)];
  assert.deepEqual(found(check(cart, items, 150)), []);
  assert.deepEqual(found(check(cart, items, 99)), [["dearer", 100], ["uncertain", 50]]);
  assert.deepEqual(found(check(cart, items, 100)), [["uncertain", 100], ["uncertain", 50]]);
  const generous = check(cart, items, 200);
  assert.deepEqual([generous.extraDiscountCents, generous.differenceCents, generous.restCents], [50, -50, 0]);
});

test("the store's scale may differ by ten grams, and only a whole pack too many is a duplicate", () => {
  const cart = fill(weighed("Banana prata", 1000, 590));
  const sell = (...kilos) => check(cart, kilos.map((kilo) => byKilo("BANANA PRATA KG", kilo, 5.9)));
  assert.deepEqual(reasons(sell(1.01)), []);
  assert.deepEqual(reasons(sell(1.011)), [["uncertain", "weight"]]);
  assert.deepEqual(reasons(sell(1.005, 1.005)), [["duplicated", null]]);
  assert.deepEqual(reasons(sell(1, 0.4)), [["duplicated", null]]);
  assert.deepEqual(reasons(sell(0.7, 0.7)), [["uncertain", "weight"]]);
  const two = fill(weighed("Banana prata", 1000, 590), weighed("Banana prata", 400, 590));
  assert.deepEqual(found(check(two, [byKilo("BANANA PRATA KG", 1, 5.9)])), [["missing", -236]]);
});

test("a box sold as one unit is right when the money agrees, and a unit against a weight is uncertain", () => {
  const cart = fill(unit("Leite integral 1L", 12, 499));
  assert.deepEqual(found(check(cart, [sold("LTE INTEG 1L", 1, 59.88, { unit: "CX" })])), []);
  assert.deepEqual(reasons(check(fill(unit("Melancia", 1, 1500)), [byKilo("MELANCIA KG", 8.2, 2.5)])), [["uncertain", "unit"]]);
});

test("the store's sample receipt agrees with the cart that made it", () => {
  const receipt = sampleReceipt(TODAY);
  const names = ["Leite integral 1L", "Arroz tipo 1 5kg", "Café 500g", "Detergente neutro 500ml", "Papel higiênico 12un", "Lâmpada led 9w", "Salgadinho assado"];
  const cart = fill(...receipt.items.map((item, i) => unit(names[i], item.quantity, Math.round(item.unitPrice * 100))));
  const result = checkReceipt(cart, receipt);
  assert.deepEqual([result.findings, result.differenceCents, result.extraDiscountCents, result.restCents], [[], -775, 775, 0]);
});

test("the findings, the discount and the rest always add up to the difference, and one mistake is one finding", () => {
  const goods = [["Leite integral 1L", "LTE INTEG 1L", 499], ["Café Pilão 500g", "CAFE PILAO 500G", 1890], ["Cebola roxa", "FLV CEBOLA ROXA", 649],
    ["Pão francês", "PAO FRANCES", 85], ["Açúcar cristal 1kg", "ACUCAR CRISTAL 1KG", 499], ["Detergente maçã 500ml", "DET MACA 500ML", 299]];
  const cart = fill(...goods.map(([name, , cents], i) => unit(name, 1 + i % 3, cents)));
  const right = goods.map(([, raw, cents], i) => sold(raw, 1 + i % 3, cents / 100));
  goods.forEach(([, raw, cents], i) => {
    const change = (item) => right.map((other, at) => (at === i ? item : other));
    const quantity = 1 + i % 3;
    const mistakes = { duplicated: change(sold(raw, quantity + 1, cents / 100)), missing: right.filter((_, at) => at !== i), dearer: change(sold(raw, quantity, (cents + 30) / 100)), cheaper: change(sold(raw, quantity, (cents - 30) / 100)) };
    for (const [kind, items] of Object.entries(mistakes)) {
      const result = check(cart, items);
      assert.deepEqual([result.findings.map((finding) => finding.kind), result.restCents], [[kind], 0], `${kind} ${raw}`);
      assert.equal(result.explainedCents, result.differenceCents);
    }
  });
});

test("an honest receipt never accuses anyone, however the store writes, splits and discounts it", () => {
  const goods = [["Leite UHT integral 1L", "LTE INTEG ITALAC 1L", 499], ["Leite desnatado 1L", "LTE DESN 1L", 499], ["Leite condensado 395g", "LEITE COND.ITAMBE 395G TP", 499],
    ["Café Pilão tradicional 500g", "CAFE PILAO TRAD 500G", 1890], ["Creme dental Colgate 90g", "CR DENT COLGATE 90G", 499], ["Shampoo Dove 400ml", "SH DOVE 400ML", 1990],
    ["Água mineral sem gás 1,5L", "AGUA MIN S/G 1,5L", 299], ["Água mineral com gás 1,5L", "AGUA MIN C/G 1,5L", 299], ["Papel higiênico folha dupla 12 un", "PAP HIG NEVE FD 12UN", 2290],
    ["Biscoito chocolate 130g", "BISC PASSATEMPO CHOC 130G", 349], ["Biscoito morango 130g", "BISC PASSATEMPO MOR 130G", 349], ["Macarrão espaguete 500g", "MAC ESPAG ADRIA 500G", 499]];
  const promos = [null, null, TAKE_3_PAY_2, HALF_SECOND, CLUB_FROM_3];
  let seed = 11;
  const next = (below) => (seed = seed * 48271 % 2147483647) % below;
  for (let round = 0; round < 300; round++) {
    const chosen = goods.filter(() => next(3));
    const items = chosen.map(([name, , cents]) => unit(name, 1 + next(4), cents, { promo: cents > 399 ? promos[next(5)] : null }));
    const cart = fill(...items);
    const lines = chosen.flatMap(([, raw, cents], i) => (next(2) ? [sold(raw, items[i].quantity, cents / 100)] : Array.from({ length: items[i].quantity }, () => sold(raw, 1, cents / 100))));
    const full = lines.reduce((sum, line) => sum + line.totalCents, 0);
    const result = check(cart, lines.sort(() => next(3) - 1), full - cartTotal(cart));
    assert.deepEqual([result.findings, result.differenceCents, result.restCents], [[], 0, 0], JSON.stringify(items));
  }
});

test("a line without promotion costs its quantity times its price", () => {
  assert.equal(lineCents(fill(unit("Leite", 3, 499)).lines[0]), 1497);
});

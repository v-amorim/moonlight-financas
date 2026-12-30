import assert from "node:assert/strict";
import { test } from "node:test";
import { addDays } from "../src/format.js";
import { FORGOTTEN_DAYS } from "../src/stock.js";
import { heaviest, itemCost, priceDifference, priceRises, RISE_FLOOR, suggestions, SURE_PURCHASES } from "../src/insights.js";
import { sampleData, sampleReceipt } from "../src/sample.js";
import { createStore } from "../src/store.js";

const TODAY = "2026-12-29";
const CNPJ = "00.000.000/0001-91";
const OTHER = "11.111.111/0001-91";
const sample = () => createStore(sampleData(TODAY));
const empty = () => createStore({
  products: [], purchases: [], links: {}, endings: [], restocks: [], added: [], cart: [], codes: {}, sealed: { caps: {}, bills: [], incomes: [], goals: [], cards: [], statements: [], decisions: [], payments: [], people: [], boxes: [], moves: [] }
});

const item = (name, cents, quantity = 1, unit = "UN") => ({ name, code: name, quantity, unit, unitPrice: cents / quantity / 100, totalCents: cents });
const note = (date, items, { cnpj = CNPJ, key = `${date}-${cnpj}`, discountCents = 0 } = {}) => ({
  key, store: { name: cnpj === CNPJ ? "Mercado" : "Atacado", cnpj }, issuedAt: `${date}T10:00:00-03:00`, items,
  totalCents: items.reduce((sum, { totalCents }) => sum + totalCents, 0) - discountCents, discountCents
});
const buy = (store, ...args) => store.saveReceipt(store.draftReceipt(note(...args)));
const draftOf = (store, ...args) => store.draftReceipt(note(...args));
const after = (...args) => {
  const store = empty();
  for (const [date, items, options] of args) buy(store, date, items, options);
  return store;
};
const names = (list) => list.map(({ name }) => name);
const idOf = (store, name) => store.findProduct(name).id;

test("the sample note shows what rose, and how much the same items cost more", () => {
  const store = sample();
  const draft = store.draftReceipt(sampleReceipt(TODAY));
  assert.deepEqual(priceRises(draft, store), [
    { name: "Café", productId: "coffee", unit: "g", nowCents: 3780, beforeCents: 3380, store: "Atacado", date: "2026-12-15", extraCents: 400 },
    { name: "Detergente", productId: "dish-soap", unit: "ml", nowCents: 598, beforeCents: 558, store: "Atacado", date: "2026-12-15", extraCents: 60 }
  ]);
  assert.deepEqual(priceDifference(draft, store), { cents: 460, items: 5 });
});

const listed = (store, ...items) => {
  for (const name of items) store.addToList(name, TODAY);
  return suggestions(store, TODAY);
};
const shopsOf = ({ shops }) => shops.map(({ name, place, lessCents, size }) => [name, place, lessCents, size.amount]);
const coffeeAt = (mercado, atacado, ago = 10) => after([addDays(TODAY, -ago - 1), [item("CAFE 500G", atacado)], { cnpj: OTHER }], [addDays(TODAY, -ago), [item("CAFE 500G", mercado)]]);

test("a listed item is suggested at the shop whose last price is lower, for the size the house buys", () => {
  assert.deepEqual(shopsOf(listed(coffeeAt(2000, 1500), "Café")), [["Café", "Atacado", 500, 500]]);
  assert.deepEqual(shopsOf(listed(coffeeAt(1500, 2000), "Café")), [["Café", "Mercado", 500, 500]]);
  const sameDay = after([addDays(TODAY, -5), [item("CAFE 500G", 1500)], { cnpj: OTHER }], [addDays(TODAY, -5), [item("CAFE 500G", 2000)]]);
  assert.deepEqual(shopsOf(suggestions(sameDay, TODAY)), [], "what is not on the list says nothing");
  assert.equal(shopsOf(listed(sameDay, "Café")).length, 1);
  assert.deepEqual(shopsOf(listed(coffeeAt(2000, 1901), "Café")), [], "less than 5% is no reason to change shops");
  assert.deepEqual(shopsOf(listed(coffeeAt(2000, 1500, FORGOTTEN_DAYS), "Café")), [], "an old price no longer counts");
  assert.deepEqual(shopsOf(listed(after([addDays(TODAY, -9), [item("CAFE 500G", 1500)]]), "Café")), []);
});

test("the biggest savings come first, and only two show", () => {
  const goods = [["CAFE 500G", 2000, 1800], ["ARROZ T1 5KG", 3000, 2000], ["DET NEUTRO 500ML", 900, 400]];
  const store = after([addDays(TODAY, -9), goods.map(([name, , low]) => item(name, low)), { cnpj: OTHER }], [addDays(TODAY, -8), goods.map(([name, high]) => item(name, high))]);
  assert.deepEqual(names(listed(store, ...names(store.products())).shops), ["Arroz tipo 1", "Detergente neutro"]);
});

// Bought every ten days, and gone `lasts` days after each of the first three purchases.
function milkThatLasts(lasts, count = 6) {
  const days = [35, 25, 15, 5].map((ago) => addDays(TODAY, -ago));
  const store = after(...days.map((date) => [date, [item("LTE INTEG 1L", 500 * count, count)]]));
  for (const [i, end] of lasts.entries()) if (end) store.markOut(store.products()[0].id, addDays(days[i], end));
  return listed(store, store.products()[0].name).amounts.map((entry) => [entry.count, entry.better]);
}

test("what runs out before the next purchase twice asks for more, never above double", () => {
  assert.deepEqual(milkThatLasts([6, 6, 6]), [[6, 10]]);
  assert.deepEqual(milkThatLasts([1, 1, 1]), [[6, 12]]);
  assert.deepEqual(milkThatLasts([0, 0, 6]), []);
  assert.deepEqual(milkThatLasts([]), []);
});

test("reading the rises changes neither the house nor the draft", () => {
  const store = sample();
  const draft = store.draftReceipt(sampleReceipt(TODAY));
  const before = structuredClone([store.documents(), draft]);
  priceRises(draft, store);
  priceDifference(draft, store);
  assert.deepEqual([store.documents(), draft], before);
});

test("a price counts as risen from the floor up", () => {
  const store = after(["2026-12-01", [item("CAFE 1KG", 10000)]]);
  const at = (rise) => priceRises(draftOf(store, "2026-12-20", [item("CAFE 1KG", Math.round(10000 * (1 + rise)))]), store).length;
  assert.deepEqual([at(RISE_FLOOR - 0.0001), at(RISE_FLOOR), at(RISE_FLOOR + 0.0001), at(-0.5)], [0, 1, 1, 0]);
});

test("the biggest effect in reais on this purchase comes first", () => {
  const store = after(["2026-12-01", [item("CAFE 1KG", 1000), item("ARROZ 1KG", 1000)]]);
  const rises = priceRises(draftOf(store, "2026-12-20", [item("CAFE 1KG", 2000), item("ARROZ 1KG", 6000, 5)]), store);
  assert.deepEqual(rises.map(({ name, extraCents }) => [name, extraCents]), [["Café", 1000], ["Arroz", 1000]]);
  const more = priceRises(draftOf(store, "2026-12-20", [item("CAFE 1KG", 2000), item("ARROZ 1KG", 7200, 6)]), store);
  assert.deepEqual(names(more), ["Arroz", "Café"]);
});

test("earlier means before the note's day, even with a later purchase already saved", () => {
  const store = after(["2026-12-01", [item("CAFE 1KG", 1000)]], ["2026-12-10", [item("CAFE 1KG", 1900)], { cnpj: OTHER }], ["2026-12-20", [item("CAFE 1KG", 5000)]]);
  const [rise] = priceRises(draftOf(store, "2026-12-10", [item("CAFE 1KG", 2000)]), store);
  assert.deepEqual([rise.beforeCents, rise.date], [1000, "2026-12-01"]);
  assert.deepEqual(priceDifference(draftOf(store, "2026-11-30", [item("CAFE 1KG", 2000)]), store), { cents: 0, items: 0 });
});

test("the same product twice counts once, at the average price of both lines", () => {
  const store = after(["2026-12-01", [item("CAFE SERRA 1KG", 1000)]]);
  const draft = draftOf(store, "2026-12-20", [item("CAFE SERRA 1KG", 1500), item("CAFE CAMIL 1KG", 2500)]);
  const rises = priceRises(draft, store);
  assert.deepEqual(rises.map(({ nowCents, extraCents }) => [nowCents, extraCents]), [[2000, 2000]]);
  assert.deepEqual(priceDifference(draft, store), { cents: 2000, items: 1 });
});

test("a bigger pack compares by the kilo", () => {
  const store = after(["2026-12-01", [item("CAFE 500G", 2000)]]);
  assert.deepEqual(priceRises(draftOf(store, "2026-12-20", [item("CAFE 1KG", 3900)]), store), []);
  assert.deepEqual(priceDifference(draftOf(store, "2026-12-20", [item("CAFE 1KG", 3900)]), store), { cents: -100, items: 1 });
});

test("a size that changes the unit, or that the note left out, is not compared", () => {
  const store = after(["2026-12-01", [item("CAFE 500G", 2000), item("PAP HIG 12UN", 2400)]]);
  const draft = draftOf(store, "2026-12-20", [item("CAFE", 9000), item("PAP HIG", 2400)]);
  assert.deepEqual([priceRises(draft, store), priceDifference(draft, store)], [[], { cents: 0, items: 0 }]);
});

test("an older purchase with the same unit still compares when the last one came in another", () => {
  const store = after(["2026-12-01", [item("CAFE 1KG", 1000)]], ["2026-12-05", [item("CAFE", 700)]]);
  assert.equal(priceRises(draftOf(store, "2026-12-20", [item("CAFE 1KG", 2000)]), store)[0].date, "2026-12-01");
});

test("a free item neither rises nor becomes the earlier price", () => {
  const store = after(["2026-12-01", [item("CAFE 1KG", 1000)]], ["2026-12-05", [item("CAFE 1KG", 0), item("SAL 1KG", 300)]]);
  assert.equal(priceRises(draftOf(store, "2026-12-20", [item("CAFE 1KG", 2000)]), store)[0].beforeCents, 1000);
  assert.deepEqual(priceDifference(draftOf(store, "2026-12-20", [item("CAFE 1KG", 0), item("SAL 1KG", 300)]), store), { cents: 0, items: 1 });
});

test("the note's discount stays out of the comparison", () => {
  const store = after(["2026-12-01", [item("CAFE 1KG", 2000)], { discountCents: 1000 }]);
  assert.deepEqual(priceRises(draftOf(store, "2026-12-20", [item("CAFE 1KG", 2000)]), store), []);
});

test("an item renamed to a known product compares with that product", () => {
  const store = after(["2026-12-01", [item("CAFE 1KG", 1000)]]);
  const draft = draftOf(store, "2026-12-20", [item("MARATA 1KG", 2000)], { cnpj: OTHER });
  assert.deepEqual(priceRises(draft, store), []);
  draft.lines[0].name = "café";
  assert.deepEqual(priceRises(draft, store).map(({ name, productId }) => [name, productId]), [["Café", idOf(store, "Café")]]);
});

test("an item renamed to a new name keeps its own past, and opens the page that exists today", () => {
  const store = after(["2026-12-01", [item("SALG ASSADO", 1000)]]);
  const draft = draftOf(store, "2026-12-20", [item("SALG ASSADO", 2000)]);
  draft.lines[0].name = "Esfiha";
  assert.deepEqual(priceRises(draft, store).map(({ name, productId, beforeCents }) => [name, productId, beforeCents]),
    [["Esfiha", idOf(store, "Salgadinho assado"), 1000]]);
});

test("an item renamed away from a product stops comparing with it", () => {
  const store = after(["2026-12-01", [item("CAFE 1KG", 1000)]]);
  const draft = draftOf(store, "2026-12-20", [item("CAFE SERRA 1KG", 2000)], { cnpj: OTHER });
  assert.equal(priceRises(draft, store).length, 1);
  draft.lines[0].name = "Cappuccino";
  assert.deepEqual(priceRises(draft, store), []);
});

test("how long the usual pack lasts and what the item costs in 30 days", () => {
  assert.deepEqual(itemCost("coffee", sample(), TODAY), { days: 15, perMonthCents: 3380, purchases: 2, isRough: true });
  assert.deepEqual(itemCost("washing-powder", sample(), TODAY), { days: 35, perMonthCents: 2134, purchases: 1, isRough: true });
});

test("no cost without a known use, for an unknown item, or for what the stock does not count", () => {
  const store = after(["2026-12-01", [item("SALG ASSADO", 1000)]], ["2026-12-10", [item("SALG ASSADO", 1000)]]);
  assert.deepEqual([itemCost("rice", sample(), TODAY), itemCost("nothing", sample(), TODAY), itemCost(idOf(store, "Salgadinho assado"), store, TODAY)], [null, null, null]);
});

test("one big purchase does not change the usual pack, and the number is rough until enough purchases", () => {
  const coffee = (date, size, cents) => [date, [item(`CAFE ${size}`, cents)]];
  const visits = [coffee("2026-11-01", "500G", 1500), coffee("2026-11-11", "2KG", 6000), coffee("2026-12-21", "500G", 1500), coffee("2026-12-28", "500G", 2000)];
  const costs = [3, 4].map((count) => {
    const store = after(...visits.slice(0, count));
    return itemCost(idOf(store, "Café"), store, TODAY);
  });
  assert.deepEqual(costs.map(({ days, isRough }) => [days, isRough]), [[10, true], [10, false]]);
  assert.deepEqual([costs[1].purchases, costs[1].perMonthCents], [SURE_PURCHASES, Math.round(3000 / 57 * 30 * 4)]);
});

test("two brands on one day are one purchase", () => {
  const store = after(["2026-12-01", [item("CAFE SERRA 500G", 1500), item("CAFE CAMIL 500G", 2500)]], ["2026-12-21", [item("CAFE SERRA 500G", 2000), item("CAFE CAMIL 500G", 2000)]]);
  assert.deepEqual(itemCost(idOf(store, "Café"), store, TODAY), { days: 20, perMonthCents: 6000, purchases: 2, isRough: true });
});

test("Comprei counts as a purchase and keeps the last price paid", () => {
  const store = sample();
  store.markBought("coffee", addDays(TODAY, -1));
  assert.deepEqual(itemCost("coffee", store, TODAY), { days: 14, perMonthCents: Math.round(1000 / 28 * 30 * 3.38), purchases: 3, isRough: true });
});

test("a note without the pack size does not turn the pack price into a price per roll", () => {
  const store = after(["2026-11-01", [item("PAP HIG 12UN", 2400)]], ["2026-12-01", [item("PAP HIG 12UN", 2400)]]);
  const id = idOf(store, "Papel higiênico");
  assert.equal(itemCost(id, store, TODAY).perMonthCents, 2400);
  store.markBought(id, "2026-12-10");
  buy(store, "2026-12-20", [item("PAP HIG", 2400)]);
  assert.equal(itemCost(id, store, TODAY), null);
});

test("what weighs most in the month, without unknown items", () => {
  assert.deepEqual(heaviest(sample(), TODAY, 9).map(({ name, perMonthCents }) => [name, perMonthCents]),
    [["Leite integral", 14970], ["Café", 3380], ["Papel higiênico", 3271], ["Sabão em pó", 2134], ["Detergente", 1322]]);
  assert.deepEqual(heaviest(sample(), TODAY, 1), [
    { productId: "milk", name: "Leite integral", category: "Mercado", days: 12, perMonthCents: 14970, purchases: 2, isRough: true }
  ]);
});

test("an item leaves the heaviest list after the forgotten days, and Comprei brings it back", () => {
  const store = after([addDays(TODAY, -FORGOTTEN_DAYS - 10), [item("CAFE 1KG", 1000)]], [addDays(TODAY, -FORGOTTEN_DAYS), [item("CAFE 1KG", 1000)]]);
  const tomorrow = addDays(TODAY, 1);
  assert.deepEqual([names(heaviest(store, TODAY, 5)), names(heaviest(store, tomorrow, 5))], [["Café"], []]);
  store.markBought(idOf(store, "Café"), TODAY);
  assert.deepEqual(names(heaviest(store, tomorrow, 5)), ["Café"]);
});

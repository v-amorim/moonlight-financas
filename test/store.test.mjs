import assert from "node:assert/strict";
import { test } from "node:test";
import { guessCategory } from "../src/categories.js";
import { daysInMonth, runningTotals } from "../src/charts.js";
import { sampleData,sampleReceipt } from "../src/sample.js";
import { readStock } from "../src/stock.js";
import { createStore } from "../src/store.js";

const TODAY = "2026-12-29";
const MONTH = "2026-12";
const open = () => createStore(sampleData(TODAY));
const names = (list) => list.map(({ product }) => product.name);
const daysOf = (store, name) => Object.values(store.stock(TODAY)).flat().find(({ product }) => product.name === name)?.daysLeft;
const stockOf = (entries, endings = []) => readStock({
  products: [{ id: "p", name: "Café" }], endings: endings.map((date) => ({ productId: "p", date })),
  entries: entries.map(([date, amount]) => ({ productId: "p", unit: "g", date, amount }))
}, TODAY);

test("one purchase gives no end date", () => {
  assert.equal(stockOf([["2026-12-20", 500]]).home[0].daysLeft, null);
});

test("the second purchase, or the first Acabou, gives the end date", () => {
  assert.equal(stockOf([["2026-11-30", 500], ["2026-12-15", 500]]).soon[0].daysLeft, 1);
  assert.equal(stockOf([["2026-12-01", 500], ["2026-12-25", 500]], ["2026-12-11"]).soon[0].daysLeft, 6);
});

test("a bigger purchase lasts longer, and two brands on one day add up", () => {
  assert.equal(stockOf([["2026-12-09", 500], ["2026-12-19", 1000]]).home[0].daysLeft, 10);
  assert.equal(stockOf([["2026-12-09", 500], ["2026-12-19", 500], ["2026-12-19", 500]]).home[0].daysLeft, 10);
});

test("Acabou moves the item out, and undoing brings it back", () => {
  const store = open();
  assert.deepEqual(names(store.stock(TODAY).out), ["Sabão em pó"]);
  const undo = store.markOut("coffee", TODAY);
  assert.deepEqual(names(store.stock(TODAY).out).sort(), ["Café", "Sabão em pó"]);
  undo();
  assert.deepEqual(names(store.stock(TODAY).soon), ["Café", "Leite integral", "Detergente"]);
});

test("Comprei brings an item back", () => {
  const store = open();
  store.markBought("washing-powder", TODAY);
  assert.deepEqual(names(store.stock(TODAY).out), []);
  assert.equal(daysOf(store, "Sabão em pó"), 35);
});

test("a receipt asks only about names this store never used", () => {
  const store = open();
  const { lines } = store.draftReceipt(sampleReceipt(TODAY));
  assert.deepEqual(lines.filter((line) => line.isNew).map(({ name, category }) => [name, category]), [["Lâmpada led 9w", "Casa"], ["Salgadinho assado", "Lanches"]]);
});

test("saving a receipt spends what was paid, discount included, and remembers the names", () => {
  const store = open();
  const sum = () => Object.values(store.spent(MONTH)).reduce((total, cents) => total + cents, 0);
  const before = sum();
  store.saveReceipt(store.draftReceipt(sampleReceipt(TODAY)));
  assert.equal(sum() - before, 18000);
  assert.equal(store.draftReceipt(sampleReceipt(TODAY)).lines.some((line) => line.isNew), false);
  assert.equal(daysOf(store, "Lâmpada led 9w"), undefined);
});

test("a product corrected later also corrects the purchases saved under the wrong one", () => {
  const store = open();
  store.saveReceipt(store.draftReceipt(sampleReceipt(TODAY)));
  const again = store.draftReceipt({ ...sampleReceipt(TODAY), key: "second" });
  Object.assign(again.lines.find((line) => line.item.code === "202"), { name: "Pão", category: "Mercado" });
  store.saveReceipt(again);
  const lines = store.purchases().flatMap((purchase) => purchase.lines).filter((line) => line.raw === "SALG ASSADO");
  assert.deepEqual(lines.map(({ name, category }) => [name, category]), [["Pão", "Mercado"], ["Pão", "Mercado"]]);
});

test("an opened purchase corrects the product everywhere, with its stock marks", () => {
  const store = open();
  store.saveReceipt(store.draftReceipt(sampleReceipt(TODAY)));
  const { lines } = store.purchase("sample-receipt");
  const wrong = lines.findIndex((line) => line.raw === "SALG ASSADO");
  store.markOut(lines[wrong].productId, TODAY);
  store.changeLine("sample-receipt", wrong, { name: "Pão", category: "Mercado" });
  assert.deepEqual([lines[wrong].name, lines[wrong].category], ["Pão", "Mercado"]);
  assert.equal(store.findProduct("Salgadinho assado"), undefined);
  assert.ok(names(store.stock(TODAY).out).includes("Pão"));
  assert.equal(store.draftReceipt(sampleReceipt(TODAY)).lines[wrong].name, "Pão");
});

test("an opened purchase changes only the category, for a product in all its purchases and for a typed expense", () => {
  const store = open();
  store.changeLine("visit-14", 0, { name: "Café", category: "Outros" });
  const coffee = store.purchases().flatMap((purchase) => purchase.lines).filter((line) => line.name === "Café");
  assert.deepEqual(coffee.map((line) => line.category), ["Outros", "Outros"]);
  store.changeLine("expense-2", 0, { name: "", category: "Casa" });
  assert.deepEqual(store.purchase("expense-2").lines, [{ category: "Casa", cents: 4500 }]);
});

test("deleting a purchase takes out its money and stock, and undoing brings both back", () => {
  const store = open();
  const before = [store.spent(MONTH), daysOf(store, "Arroz")];
  const undo = store.removePurchase("visit-9");
  assert.equal(store.purchase("visit-9"), undefined);
  assert.equal(before[0].Mercado - store.spent(MONTH).Mercado, 5988 + 2890);
  assert.equal(daysOf(store, "Arroz"), undefined);
  undo();
  assert.deepEqual([store.spent(MONTH), daysOf(store, "Arroz")], before);
});

test("the price is per kilo, litre or unit, before the discount, with the cheapest store first", () => {
  const store = open();
  store.saveReceipt(store.draftReceipt(sampleReceipt(TODAY)));
  const coffee = store.prices("coffee");
  assert.deepEqual(coffee.entries.map(({ store: place, cents }) => [place, cents]), [["Mercado", 3580], ["Atacado", 3380], ["Mercado", 3780]]);
  assert.deepEqual(coffee.stores.map(({ store: place, cents }) => [place, cents]), [["Atacado", 3380], ["Mercado", 3780]]);
  assert.deepEqual(["milk", "toilet-paper"].map((id) => [store.prices(id).unit, store.prices(id).entries.at(-1).cents]), [["ml", 499], ["un", 191]]);
  assert.equal(store.prices("nothing"), null);
});

test("a store that reuses a code for another name asks again", () => {
  const store = open();
  const receipt = sampleReceipt(TODAY);
  receipt.items[2].name = "CHA MATE 250G";
  assert.equal(store.draftReceipt(receipt).lines[2].isNew, true);
});

test("the running total grows day by day and ends at today, without other months", () => {
  const purchases = [["2026-11-30", 900], ["2026-12-01", 100], ["2026-12-03", 50], ["2026-12-03", 25]].map(([date, totalCents]) => ({ date, totalCents }));
  assert.deepEqual(runningTotals(purchases, "2026-12-04"), [100, 100, 175, 175]);
  assert.deepEqual(["2026-12", "2027-02", "2028-02"].map(daysInMonth), [31, 28, 29]);
});

test("guesses the category from the clean name", () => {
  assert.deepEqual(["Detergente maçã", "Papel higiênico", "Lâmpada led", "Refrigerante", "Panqueca", "Feijão"].map(guessCategory),
    ["Limpeza", "Higiene", "Casa", "Lanches", "Mercado", "Mercado"]);
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { changes, fromDocuments, isSealed, toDocuments } from "../src/documents.js";
import { sampleData } from "../src/sample.js";
import { createLock, openLock, seal, unseal } from "../src/seal.js";

const TODAY = "2026-12-29";
const SALARY = { id: "salary", name: "Salário", cents: 650000 };
const PLACE = "incomes/salary";

test("only the house password opens what was sealed", async () => {
  const { key, lock } = await createLock("lua cheia é bonita");
  const sealed = await seal(key, PLACE, SALARY);
  const stored = JSON.parse(JSON.stringify(lock));
  assert.equal(await openLock("lua cheia", stored), null);
  assert.deepEqual(await unseal(await openLock("lua cheia é bonita", stored), PLACE, sealed), SALARY);
});

test("an accent typed on another keyboard opens the same house", async () => {
  const { lock } = await createLock("é".normalize("NFC"));
  assert.ok(await openLock("é".normalize("NFD"), lock));
});

test("a sealed record shows nothing, never repeats, and does not open changed or in another place", async () => {
  const { key } = await createLock("lua");
  const sealed = await seal(key, PLACE, SALARY);
  assert.deepEqual(Object.keys(sealed), ["iv", "text"]);
  assert.doesNotMatch(atob(sealed.text), /salary|650000/);
  assert.notEqual((await seal(key, PLACE, SALARY)).text, sealed.text);
  await assert.rejects(unseal(key, "incomes/other", sealed), { name: "OperationError" });
  const changed = (sealed.text[0] === "A" ? "B" : "A") + sealed.text.slice(1);
  await assert.rejects(unseal(key, PLACE, { ...sealed, text: changed }), { name: "OperationError" });
});

test("no script can read the key back", async () => {
  const { key } = await createLock("lua");
  await assert.rejects(crypto.subtle.exportKey("raw", key), { name: /^InvalidAccess/ });
});

const house = () => ({
  ...sampleData(TODAY),
  restocks: [{ id: "restock", productId: "milk", date: TODAY, amount: 1000, unit: "ml" }],
  added: ["Ovos", "Pão 1/2 kg"],
  cart: [{ name: "Ovos", date: TODAY }]
});

test("the house comes back the same from its documents", () => {
  assert.deepEqual(fromDocuments(toDocuments(house())), house());
});

test("every document has a path of two parts, and all the money is sealed", () => {
  const documents = [...toDocuments(house()).keys()];
  assert.ok(documents.every((path) => path.split("/").length === 2));
  const kinds = (paths) => [...new Set(paths.map((path) => path.split("/")[0]))].sort();
  assert.deepEqual(kinds(documents.filter(isSealed)), ["bills", "caps", "goals", "incomes"]);
  assert.deepEqual(kinds(documents.filter((path) => !isSealed(path))), ["added", "cart", "endings", "links", "products", "purchases", "restocks"]);
});

test("only the records that changed are written", () => {
  const before = toDocuments(house());
  const next = house();
  next.sealed.bills[0].cents = 190000;
  next.sealed.goals.pop();
  next.added.push("Sal");
  assert.deepEqual(changes(before, toDocuments(next)).map(([path, value]) => [path, value && (value.cents ?? value.name)]),
    [["bills/rent", 190000], ["added/Sal", "Sal"], ["goals/reserve", null]]);
});

test("a record read back with its fields in another order is not a change", () => {
  const reversed = (value) => Object.fromEntries(Object.entries(value).reverse());
  const before = toDocuments(house());
  assert.deepEqual(changes(before, new Map([...before].map(([path, value]) => [path, reversed(value)]))), []);
});

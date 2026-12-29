import assert from "node:assert/strict";
import { test } from "node:test";
import { changes, fromDocuments, isSealed, toDocuments } from "../src/documents.js";
import { sampleData } from "../src/sample.js";
import { createLock, openLock, seal, unseal } from "../src/seal.js";
import { createStore } from "../src/store.js";
import { startSync } from "../src/sync.js";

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

// Every device hears each write, its own included, as Firestore does.
function fakeCloud() {
  const stored = new Map();
  const devices = [];
  return {
    stored,
    listen(hear) {
      devices.push(hear);
      hear([...stored]);
    },
    write(list) {
      for (const [path, value] of list) {
        if (value === null) stored.delete(path);
        else stored.set(path, value);
      }
      for (const hear of devices) hear(structuredClone(list));
    }
  };
}

const EMPTY = fromDocuments(new Map());

function device(cloud, key, start = EMPTY) {
  const store = createStore(start);
  const seen = { drawn: 0, unreadable: [] };
  const { push } = startSync({ store, cloud, key, onChange: () => { seen.drawn += 1; }, onUnreadable: (path) => seen.unreadable.push(path) });
  return { store, push, seen };
}

// With nothing new to send, a push only waits for its device's queue. One device's write reaches the others, so it takes a few turns.
async function settle(...devices) {
  for (let turn = 0; turn < 4; turn++) for (const { push } of devices) await push();
}

test("a second device receives the house, and the cloud never holds money it can read", async () => {
  const cloud = fakeCloud();
  const { key } = await createLock("lua");
  const phone = device(cloud, key);
  phone.store.receive([...toDocuments(house())]);
  phone.push();
  await settle(phone);
  const computer = device(cloud, key);
  await settle(phone, computer);
  assert.deepEqual(changes(phone.store.documents(), computer.store.documents()), []);
  assert.equal(computer.seen.drawn, 1);
  assert.equal(phone.seen.drawn, 0);
  for (const [path, value] of cloud.stored) if (isSealed(path)) assert.deepEqual(Object.keys(value), ["iv", "text"]);
  assert.equal(cloud.stored.get("products/milk").name, "Leite integral");
});

test("undoing here keeps what the other device sent meanwhile", async () => {
  const cloud = fakeCloud();
  const { key } = await createLock("lua");
  const phone = device(cloud, key);
  phone.store.receive([...toDocuments(house())]);
  phone.push();
  const computer = device(cloud, key);
  await settle(phone, computer);
  const undo = phone.store.removeGoal("trip");
  phone.push();
  computer.store.saveGoal(undefined, { name: "Bicicleta", targetCents: 90000, savedCents: 0, until: "2027-06" });
  computer.push();
  await settle(phone, computer);
  undo();
  phone.push();
  await settle(phone, computer);
  for (const { store } of [phone, computer]) assert.deepEqual(store.goals().map((goal) => goal.name).sort(), ["Bicicleta", "Reserva", "Viagem"]);
});

test("quick changes to one record end in the last one, on both devices", async () => {
  const cloud = fakeCloud();
  const { key } = await createLock("lua");
  const [phone, computer] = [device(cloud, key), device(cloud, key)];
  for (const cents of [100, 200, 300]) {
    phone.store.saveCaps({ Mercado: cents });
    phone.push();
    assert.equal(phone.store.caps().Mercado, cents);
  }
  await settle(phone, computer);
  for (const { store } of [phone, computer]) assert.deepEqual(store.caps(), { Mercado: 300 });
});

test("a record sealed with another password is reported, stays in the cloud, and does not stop the rest", async () => {
  const cloud = fakeCloud();
  const [{ key }, other] = [await createLock("lua"), await createLock("sol")];
  cloud.stored.set("goals/trip", await seal(other.key, "goals/trip", { id: "trip" }));
  cloud.stored.set("caps/Mercado", await seal(key, "caps/Mercado", { key: "Mercado", cents: 100 }));
  const phone = device(cloud, key);
  await settle(phone);
  phone.push();
  await settle(phone);
  assert.deepEqual(phone.seen.unreadable, ["goals/trip"]);
  assert.deepEqual(phone.store.caps(), { Mercado: 100 });
  assert.ok(cloud.stored.has("goals/trip"));
});

test("a record read back with its fields in another order is not a change", () => {
  const reversed = (value) => Object.fromEntries(Object.entries(value).reverse());
  const before = toDocuments(house());
  assert.deepEqual(changes(before, new Map([...before].map(([path, value]) => [path, reversed(value)]))), []);
});

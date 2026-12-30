import assert from "node:assert/strict";
import { test } from "node:test";
import { guessCategory, STOCKED } from "../src/categories.js";
import { runningTotals } from "../src/charts.js";
import { addMonths, daysInMonth, dueName, longDate } from "../src/format.js";
import { balancePage, billForm } from "../src/money-pages.js";
import { fromDocuments } from "../src/documents.js";
import { billPlan, dueSoon, firstMonth, goalPlan, listBills, monthBalance, nextInYear, spendingReport } from "../src/money.js";
import { lacksItems } from "../src/purchase.js";
import { sampleData, sampleReceipt } from "../src/sample.js";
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
  assert.deepEqual(store.purchase("sample-receipt").payments, [{ method: "Cartão de Crédito", cents: 18000 }]);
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

const listed = (store, day = TODAY) => store.shoppingList(day).map(({ name, ticked }) => (ticked ? `${name} x` : name));

test("the shopping list starts from the stock, with the last size and price, plus what was typed", () => {
  const store = open();
  assert.deepEqual(listed(store), ["Sabão em pó", "Café", "Leite integral", "Detergente", "Ovos"]);
  const [powder] = store.shoppingList(TODAY);
  assert.deepEqual([powder.size, powder.cents, powder.category], [{ amount: 1600, unit: "g" }, 2490, "Limpeza"]);
  assert.equal(store.addToList("cafe", TODAY), null);
  const undo = store.addToList(" Vela ", TODAY);
  assert.deepEqual([store.shoppingList(TODAY).at(-1).name, store.shoppingList(TODAY).at(-1).category, store.shoppingList(TODAY).at(-1).cents], ["Vela", "Casa", null]);
  undo();
  assert.equal(listed(store).includes("Vela"), false);
});

test("a tick on the shopping list lasts one day: a typed item leaves, a missing one comes back", () => {
  const store = open();
  for (const name of ["Ovos", "Café"]) store.tick(name, true, TODAY);
  assert.deepEqual(listed(store), ["Sabão em pó", "Café x", "Leite integral", "Detergente", "Ovos x"]);
  assert.deepEqual(listed(store, "2026-12-30").filter((name) => /Ovos|Café/.test(name)), ["Café"]);
  store.addToList("Ovos", "2026-12-30");
  assert.ok(listed(store, "2026-12-30").includes("Ovos"));
});

const onlineNote = (items, more = {}) => ({
  key: "42261200000000000191550010000012341000056782", store: { name: "Loja Exemplo", cnpj: "00000000000191" }, issuedAt: `${TODAY}T00:00:00-03:00`,
  items: items.map(([name, totalCents], i) => ({ name, code: `7000${i}`, quantity: 1, unit: "UN", unitPrice: totalCents / 100, totalCents })),
  totalCents: items.reduce((sum, [, cents]) => sum + cents, 0), freightCents: 0, discountCents: 0, taxCents: 0, gapCents: 0, ...more
});

test("an online note names its items by the advert, and only what the house stocks is cleaned", () => {
  const { lines } = open().draftReceipt(onlineNote([["Memória RAM Exemplo Fúria, 32GB (2x16GB), DDR5", 1000], ["Organizador de gaveta Exemplo - Branco", 1000], ["Sabão em pó Exemplo 1,6kg", 1000], ["CAFE 500G", 1000], ["CABO HDMI EXEMPLO, 2M", 1000]]));
  assert.deepEqual(lines.map(({ name, category, size }) => [name, category, size?.amount ?? null]), [
    ["Memória RAM Exemplo Fúria", "Eletrônicos", null], ["Organizador de gaveta Exemplo", "Outros", null], ["Sabão em pó Exemplo", "Limpeza", 1600], ["Café", "Mercado", 500], ["Cabo hdmi exemplo", "Eletrônicos", null]]);
});

test("an online note spreads the freight over its items, and keeps the item's own price", () => {
  const store = open();
  const note = onlineNote([["SSD Exemplo, 1TB", 30000], ["Teclado Exemplo", 10000]], { totalCents: 42000, freightCents: 3000, discountCents: 1000 });
  store.saveReceipt(store.draftReceipt(note));
  const { lines, totalCents, freightCents, ...rest } = store.purchase(note.key);
  assert.deepEqual([totalCents, freightCents, "taxCents" in rest, "payments" in rest], [42000, 3000, false, false]);
  assert.deepEqual(lines.map(({ cents, fullCents }) => [cents, fullCents]), [[31500, 30000], [10500, 10000]]);
  assert.equal(store.spent(MONTH)["Eletrônicos"], 42000);
  assert.equal(daysOf(store, "SSD Exemplo"), undefined);
});

test("a note saved from its key alone gets its items later, counted once, and names the shop for its next key", () => {
  const store = open();
  const note = onlineNote([["SSD Exemplo, 1TB", 30000]]);
  store.saveExpense({ key: note.key, store: "Minha loja", category: "Eletrônicos", date: TODAY, cents: 29900 });
  const count = store.purchases().length;
  assert.equal(lacksItems(store.purchase(note.key)), true);
  assert.equal(store.lastFrom(`${note.key.slice(0, 14)}${"9".repeat(30)}`).store, "Minha loja");
  assert.equal(store.lastFrom("9".repeat(44)), undefined);
  store.markArrived(note.key, TODAY);
  store.saveReceipt(store.draftReceipt(note));
  assert.equal(store.purchases().length, count);
  assert.equal(lacksItems(store.purchase(note.key)), false);
  assert.equal(store.spent(MONTH)["Eletrônicos"], 30000);
  assert.equal(store.purchase(note.key).arrivedOn, TODAY);
});

test("an online note takes only its own items off the list, and leaves the shop's cart alone", () => {
  const store = open();
  store.addToList("Teclado Exemplo", TODAY);
  for (const name of ["Ovos", "Teclado Exemplo"]) store.tick(name, true, TODAY);
  store.saveReceipt(store.draftReceipt(onlineNote([["Teclado Exemplo, preto", 10000]])));
  assert.deepEqual(listed(store), ["Sabão em pó", "Café", "Leite integral", "Detergente", "Ovos x"]);
});

test("an online item corrected to a product of the house keeps its size", () => {
  const store = open();
  const draft = store.draftReceipt(onlineNote([["Grãos Torrados Exemplo 1kg", 8000]]));
  Object.assign(draft.lines[0], { name: "Café", category: "Mercado" });
  store.saveReceipt(draft);
  assert.deepEqual([store.prices("coffee").unit, store.prices("coffee").entries.at(-1).cents], ["g", 8000]);
});

test("saving the caps keeps the one of a category only a newer version knows", () => {
  const store = open();
  store.saveCaps({ ...store.caps(), Futura: 5000 });
  store.saveCaps({ Mercado: 10000 });
  assert.deepEqual(store.caps(), { Futura: 5000, Mercado: 10000 });
});

test("two shops whose CNPJ differ only in letters are not the same shop", () => {
  const store = open();
  const note = onlineNote([["Teclado Exemplo", 10000]]);
  store.saveReceipt(store.draftReceipt({ ...note, store: { name: "A", cnpj: "12ABC34501DE35" } }));
  assert.equal(store.draftReceipt({ ...note, store: { name: "B", cnpj: "12XYZ34501DE35" } }).lines[0].isNew, true);
});

test("saving a receipt takes what was bought off the shopping list and empties the cart", () => {
  const store = open();
  store.addToList("Salgadinho assado", TODAY);
  store.addToList("Vela", TODAY);
  for (const name of ["Ovos", "Sabão em pó"]) store.tick(name, true, TODAY);
  store.saveReceipt(store.draftReceipt(sampleReceipt(TODAY)));
  assert.deepEqual(listed(store), ["Sabão em pó", "Arroz", "Vela"]);
});

const billsOn = (store, today) => listBills(store.bills(), today).map(({ bill, month, paidOn }) => `${bill.name} ${month}${paidOn ? " paid" : ""}`);

test("a paid bill leaves what is due, comes back next month, and can be undone", () => {
  const store = open();
  assert.deepEqual(billsOn(store, TODAY).slice(0, 2), ["Energia 2026-12", "Internet 2026-12"]);
  const undo = store.payBill("power", MONTH, TODAY);
  assert.deepEqual([billsOn(store, TODAY)[0], billsOn(store, TODAY).at(-1)], ["Internet 2026-12", "Energia 2026-12 paid"]);
  assert.ok(billsOn(store, "2027-01-02").includes("Energia 2027-01"));
  undo();
  assert.ok(billsOn(store, "2027-01-02").includes("Energia 2026-12"), "an unpaid bill stays on the list in the next month");
  store.payBill("power", MONTH, TODAY);
  store.unpayBill("power", MONTH);
  assert.equal(billsOn(store, TODAY)[0], "Energia 2026-12");
});

test("a new bill whose day passed starts next month, and changing its value keeps what was paid", () => {
  const store = open();
  assert.equal(store.saveBill("", { name: "Gás", day: 3, cents: 9000 }, TODAY).from, "2027-01");
  assert.equal(billsOn(store, TODAY).at(-1), "Gás 2027-01");
  assert.equal(store.saveBill("", { name: "Luz", day: 31, cents: 9000 }, TODAY).from, "2026-12");
  store.saveBill("rent", { name: "Aluguel", day: 5, cents: 200000 }, TODAY);
  const rent = (today) => listBills(store.bills(), today).find(({ bill, month }) => bill.id === "rent" && month === today.slice(0, 7)).cents;
  assert.deepEqual([rent(TODAY), rent("2027-01-02")], [180000, 200000]);
});

test("the balance is income minus every bill of the month minus purchases, and an ended bill keeps what was paid", () => {
  const store = open();
  const balance = (month = MONTH) => monthBalance({ bills: store.bills(), incomes: store.incomes(), spentCents: 100000, month });
  assert.deepEqual([balance().incomeCents, balance().billCents, balance().billCount, balance().leftCents], [650000, 229150, 5, 320850]);
  store.endBill("rent");
  store.endBill("power");
  assert.deepEqual([balance().billCents, balance("2027-01").billCents], [229150 - 18740, 8430 + 9990 + 11990]);
  store.saveIncome("", { name: "Freela", cents: 50000, date: "2026-12-10", monthly: false });
  assert.deepEqual([balance().incomeCents, balance("2027-01").incomeCents, balance("2026-11").incomeCents], [700000, 650000, 0]);
});

test("a goal says how much to save per month until its last month", () => {
  const goal = { savedCents: 240000, targetCents: 600000, until: "2027-07" };
  assert.deepEqual(goalPlan(goal, TODAY), { stage: "saving", perMonthCents: 51500 });
  assert.equal(goalPlan({ ...goal, until: "2026-12" }, TODAY).perMonthCents, 360000);
  assert.equal(goalPlan({ ...goal, savedCents: 600000 }, TODAY).stage, "reached");
  assert.equal(goalPlan({ ...goal, until: "2026-11" }, TODAY).stage, "late");
});

test("the report compares both months up to the same day and shows only months with data", () => {
  const purchase = (date, category, cents) => ({ date, totalCents: cents, lines: [{ category, cents }] });
  const report = spendingReport([purchase("2026-11-05", "Mercado", 100), purchase("2026-11-20", "Mercado", 900), purchase("2026-12-02", "Mercado", 300), purchase("2026-12-03", "Casa", 50)], "2026-12-10");
  assert.deepEqual(report.totals, [{ month: "2026-11", cents: 1000 }, { month: "2026-12", cents: 350 }]);
  assert.deepEqual(report.changes, [{ category: "Mercado", cents: 300, beforeCents: 100 }, { category: "Casa", cents: 50, beforeCents: 0 }]);
  assert.equal(spendingReport([purchase("2025-01-01", "Casa", 1)], TODAY).totals.length, 6);
});

test("a due bill is named by how close it is", () => {
  assert.deepEqual(["2026-12-29", "2026-12-30", "2026-12-31", "2027-01-20", "2026-12-28", "2026-11-05"].map((date) => dueName(date, TODAY)),
    ["Hoje", "Amanhã", "Quinta", "Dia 20", "Venceu ontem", "Venceu em 5 de novembro"]);
});

test("a late bill paid this month stays with the paid ones, where it can be unmarked", () => {
  const store = open();
  store.bill("power").from = "2026-11";
  assert.equal(billsOn(store, TODAY)[0], "Energia 2026-11");
  store.payBill("power", "2026-11", TODAY);
  assert.ok(billsOn(store, TODAY).includes("Energia 2026-11 paid"));
  assert.equal(billsOn(store, "2027-01-02").includes("Energia 2026-11 paid"), false);
  assert.match(String(billForm(store.bill("power"), TODAY)), /data-unpay="power 2026-11"/);
});

test("bills due in a week include next month's and leave when paid", () => {
  const store = open();
  const soon = () => dueSoon(store.bills(), TODAY).map(({ bill, month }) => `${bill.name} ${month}`);
  assert.deepEqual(soon(), ["Energia 2026-12", "Internet 2026-12", "Aluguel 2027-01"]);
  store.payBill("rent", "2027-01", TODAY);
  assert.deepEqual(soon(), ["Energia 2026-12", "Internet 2026-12"]);
  assert.ok(billsOn(store, TODAY).includes("Aluguel 2027-01 paid"));
  store.saveBill("", { name: "Gás", day: 3, cents: 9000 }, TODAY);
  assert.deepEqual(soon().at(-1), "Gás 2027-01");
});

const withBills = (...bills) => {
  const data = sampleData(TODAY);
  data.sealed.bills = bills;
  return createStore(data);
};
const CAR_TAX = { name: "IPVA", day: 15, cents: 200000 };
const SCHOOL = { name: "Matrícula", day: 5, cents: 30000 };
const billCentsIn = (store, month) => monthBalance({ bills: store.bills(), incomes: [], spentCents: 0, month }).billCents;
const paidIn = (...months) => months.map((month) => ({ month, cents: 5000, on: `${month}-05` }));

test("a yearly bill is due once a year, and is late once", () => {
  const store = withBills();
  const { id } = store.saveBill("", { ...CAR_TAX, repeat: "year", from: "2027-01" }, TODAY);
  assert.deepEqual(billsOn(store, TODAY), ["IPVA 2027-01"]);
  assert.deepEqual(["2026-12", "2027-01", "2027-02", "2028-01"].map((month) => billCentsIn(store, month)), [0, 200000, 0, 200000]);
  assert.deepEqual(dueSoon(store.bills(), "2027-01-10").length, 1);
  assert.deepEqual(billsOn(store, "2027-12-01"), ["IPVA 2027-01", "IPVA 2028-01"]);
  assert.equal(dueSoon(store.bills(), "2027-12-01").length, 1);
  store.payBill(id, "2027-01", "2027-01-15");
  assert.deepEqual(billsOn(store, "2027-01-20"), ["IPVA 2027-01 paid"]);
  assert.deepEqual(billsOn(store, "2027-02-01"), ["IPVA 2028-01"]);
});

test("a yearly bill paid ahead shows as paid, then waits for the year after", () => {
  const store = withBills();
  const { id } = store.saveBill("", { ...CAR_TAX, repeat: "year", from: "2027-01" }, "2026-11-10");
  store.payBill(id, "2027-01", "2026-11-20");
  assert.deepEqual(billsOn(store, "2026-11-21"), ["IPVA 2027-01 paid"]);
  assert.deepEqual(billsOn(store, TODAY), ["IPVA 2028-01"]);
  assert.equal(billPlan(store.bill(id), TODAY), null);
  assert.equal(billPlan(store.bill(id), "2027-02-01").until, "2028-01");
});

test("a yearly bill says how much to set aside per month, in whole reais rounded up", () => {
  const bill = { ...CAR_TAX, repeat: "year", from: "2027-01", paid: [], ended: false };
  assert.deepEqual(billPlan({ ...bill, since: "2026-11" }, TODAY), { monthlyCents: 66700, until: "2027-01" });
  assert.deepEqual(billPlan({ ...bill, since: "2026-12" }, TODAY), { monthlyCents: 100000, until: "2027-01" });
  assert.equal(billPlan(bill, "2027-01-20"), null);
  assert.deepEqual(["2027-02-01", "2027-12-01"].map((date) => billPlan({ ...bill, since: "2026-12" }, date)), Array(2).fill({ monthlyCents: 16700, until: "2028-01" }));
  assert.equal(billPlan({ ...bill, ended: true }, TODAY), null);
  assert.equal(billPlan({ ...bill, repeat: "month" }, TODAY), null);
});

test("a yearly bill typed in after its day starts next year", () => {
  assert.deepEqual([[1, 15], [12, 15], [12, 31]].map(([number, day]) => nextInYear(number, day, TODAY)), ["2027-01", "2027-12", "2026-12"]);
});

test("the balance takes a yearly bill once, split over the months until it is due", () => {
  const store = withBills();
  const { id } = store.saveBill("", { ...CAR_TAX, repeat: "year", from: "2027-01" }, TODAY);
  const left = (month) => monthBalance({ bills: store.bills(), incomes: [], spentCents: 0, month }).leftCents;
  assert.deepEqual(["2026-12", "2027-01"].map(left), [-100000, -100000]);
  const year = Array.from({ length: 12 }, (_, i) => left(addMonths("2027-02", i)));
  assert.deepEqual([year[0], year.reduce((all, cents) => all + cents, 0)], [-16700, -200000]);
  store.saveBill(id, { ...CAR_TAX, cents: 300000 }, "2027-01-02");
  store.payBill(id, "2027-01", "2027-01-15", 310000);
  assert.equal(left("2027-01"), -160000);
  store.unpayBill(id, "2027-01");
  store.payBill(id, "2027-01", "2026-12-30");
  assert.deepEqual(["2026-12", "2027-01"].map(left), [0, -300000]);
});

test("a counted bill leaves after its last payment, keeps what was paid, and stays while one is late", () => {
  const store = withBills();
  const { id } = store.saveBill("", { ...SCHOOL, repeat: "times", times: 3, from: "2026-12" }, "2026-12-01");
  assert.deepEqual(["2026-11", "2026-12", "2027-02", "2027-03"].map((month) => billCentsIn(store, month)), [0, 30000, 30000, 0]);
  store.payBill(id, "2026-12", "2026-12-05");
  store.payBill(id, "2027-02", "2027-02-05");
  assert.deepEqual(billsOn(store, "2027-06-01"), ["Matrícula 2027-01"]);
  store.payBill(id, "2027-01", "2027-06-01", 31000);
  assert.deepEqual(billsOn(store, "2027-07-01"), []);
  assert.deepEqual(["2026-12", "2027-01", "2027-02"].map((month) => billCentsIn(store, month)), [30000, 31000, 30000]);
  assert.deepEqual(["2026-12-05", "2027-02-05", "2027-09-01"].map((date) => billPlan(store.bill(id), date)), [{ number: 1, times: 3 }, { number: 3, times: 3 }, { number: 3, times: 3 }]);
});

test("a counted bill that began before the app goes on from its number, and saving it again changes nothing", () => {
  const store = withBills();
  const bill = store.saveBill("", { ...SCHOOL, repeat: "times", times: 5, from: "2026-10" }, TODAY);
  assert.deepEqual([bill.from, bill.done, firstMonth(bill)], ["2026-12", 2, "2026-10"]);
  assert.deepEqual(billPlan(bill, TODAY), { number: 3, times: 5 });
  assert.deepEqual(["2027-02", "2027-03"].map((month) => billCentsIn(store, month)), [30000, 0]);
  const before = structuredClone(bill);
  store.saveBill(bill.id, { ...SCHOOL, repeat: "times", times: 5, from: firstMonth(bill) }, "2027-01-20");
  assert.deepEqual(store.bill(bill.id), before);
  assert.deepEqual(billsOn(store, "2027-01-20"), ["Matrícula 2026-12", "Matrícula 2027-01"], "what was late stays late");
});

test("a yearly bill whose first month passed waits for the next one", () => {
  const store = withBills();
  assert.equal(store.saveBill("", { ...CAR_TAX, repeat: "year", from: "2024-03" }, TODAY).from, "2027-03");
  assert.deepEqual(billsOn(store, TODAY), ["IPVA 2027-03"]);
});

test("changing how a bill repeats keeps what was paid and makes no past month late", () => {
  const yearly = { id: "tax", ...CAR_TAX, repeat: "year", from: "2026-01", paid: paidIn("2026-01"), ended: false };
  const monthly = { id: "gym", ...SCHOOL, from: "2026-10", paid: paidIn("2026-10", "2026-11"), ended: false };
  const store = withBills(yearly, monthly);
  store.saveBill("tax", { ...CAR_TAX, repeat: "month", from: "2026-01" }, TODAY);
  store.saveBill("gym", { ...SCHOOL, repeat: "times", times: 4, from: "2026-10" }, TODAY);
  assert.deepEqual(billsOn(store, TODAY), ["Matrícula 2026-12", "IPVA 2026-12"]);
  assert.deepEqual([billCentsIn(store, "2026-01"), billCentsIn(store, "2026-11")], [5000, 5000]);
  assert.deepEqual(billPlan(store.bill("gym"), TODAY), { number: 3, times: 4 });
  store.saveBill("gym", { ...SCHOOL, repeat: "year" }, TODAY);
  assert.deepEqual([store.bill("gym").from, "times" in store.bill("gym"), store.bill("gym").paid.length], ["2026-12", false, 2]);
});

test("paying takes a corrected value, and the last one is what to suggest", () => {
  const store = withBills();
  const { id } = store.saveBill("", { name: "Luz", day: 10, cents: 18000, varies: true, from: "2026-12" }, "2026-12-01");
  const undo = store.payBill(id, "2026-12", "2026-12-10", 21050);
  assert.deepEqual(["2026-12", "2027-01"].map((month) => billCentsIn(store, month)), [21050, 21050], "the next month expects the last value");
  undo();
  assert.deepEqual(["2026-12", "2027-01"].map((month) => billCentsIn(store, month)), [18000, 18000]);
  store.saveBill(id, { name: "Luz", day: 10, cents: 19000 }, TODAY);
  assert.equal(store.bill(id).varies, true);
  store.saveBill(id, { name: "Luz", day: 10, cents: 19000, varies: false }, TODAY);
  assert.equal(store.bill(id).varies, false);
});

test("bills saved before the repeat field stay monthly, and an older app does not break the new ones", () => {
  const old = { id: "rent", ...SCHOOL, from: "2026-11", paid: [], ended: false };
  const store = withBills(old);
  assert.deepEqual(billsOn(store, TODAY), ["Matrícula 2026-11", "Matrícula 2026-12"]);
  store.saveBill("rent", SCHOOL, TODAY);
  assert.deepEqual(billsOn(store, TODAY), ["Matrícula 2026-11", "Matrícula 2026-12"]);
  const { id } = store.saveBill("", { ...CAR_TAX, repeat: "year", from: "2027-03" }, TODAY);
  const other = createStore(fromDocuments(store.documents()));
  Object.assign(other.bill(id), { name: "IPVA do carro", day: 20, cents: 210000 });
  other.bill(id).paid.push({ month: "2027-04", cents: 210000, on: "2027-04-02" });
  assert.deepEqual(billsOn(other, "2027-05-01").filter((text) => text.startsWith("IPVA")), ["IPVA do carro 2027-03", "IPVA do carro 2028-03"]);
  assert.equal(billCentsIn(other, "2027-04"), 30000 + 210000);
});

test("an income stays within reach: a later one is listed, and one that stops repeating counts a last time", () => {
  const store = open();
  store.saveIncome("", { name: "Bônus", cents: 50000, date: "2027-01-05", monthly: false }, TODAY);
  assert.match(String(balancePage(store, TODAY)), /Bônus/);
  assert.equal(monthBalance({ bills: [], incomes: store.incomes(), spentCents: 0, month: MONTH }).incomeCents, 650000);
  const undo = store.saveIncome("salary", { name: "Salário", cents: 650000, date: "2026-12-05", monthly: false }, "2027-01-20");
  assert.equal(store.income("salary").date, "2027-01-05");
  undo();
  assert.deepEqual([store.income("salary").date, store.income("salary").monthly], ["2026-12-05", true]);
});

test("undoing an added item keeps the ticks made after it", () => {
  const store = open();
  const undo = store.addToList("Pão", TODAY);
  store.tick("Sabão em pó", true, TODAY);
  undo();
  assert.equal(listed(store)[0], "Sabão em pó x");
  assert.equal(listed(store).includes("Pão"), false);
});

test("buying on the day an item ran out brings it back, by Comprei or by receipt", () => {
  const store = open();
  store.markOut("coffee", TODAY);
  const undo = store.markBought("coffee", TODAY);
  assert.equal(names(store.stock(TODAY).out).includes("Café"), false);
  undo();
  assert.equal(names(store.stock(TODAY).out).includes("Café"), true);
  store.saveReceipt(store.draftReceipt({ ...sampleReceipt(TODAY), issuedAt: `${TODAY}T10:00:00-03:00` }));
  assert.equal(names(store.stock(TODAY).out).includes("Café"), false);
});

test("a later date is written with its month", () => {
  assert.deepEqual(["2027-01-05", "2026-12-30", "2026-12-29", "2026-12-28", "2026-12-01"].map((date) => longDate(date, TODAY)),
    ["5 de janeiro de 2027", "30 de dezembro", "Hoje", "Ontem", "1 de dezembro"]);
});

test("the running total grows day by day and ends at today, without other months", () => {
  const purchases = [["2026-11-30", 900], ["2026-12-01", 100], ["2026-12-03", 50], ["2026-12-03", 25]].map(([date, totalCents]) => ({ date, totalCents }));
  assert.deepEqual(runningTotals(purchases, "2026-12-04"), [100, 100, 175, 175]);
  assert.deepEqual(["2026-12", "2027-02", "2028-02"].map(daysInMonth), [31, 28, 29]);
});

const withCode = (code, key) => {
  const receipt = { ...sampleReceipt(TODAY), key };
  return { ...receipt, items: receipt.items.map((item) => (item.name === "SALG ASSADO" ? { ...item, code } : item)) };
};
const snackOf = (draft) => draft.lines.find((line) => line.item.name === "SALG ASSADO");
const snackLines = (store) => store.purchases().flatMap((purchase) => purchase.lines).filter((line) => line.raw === "SALG ASSADO").map((line) => line.name);

test("a store that changes an item's code still finds the product by the text, and a correction reaches both codes", () => {
  const store = open();
  const first = store.draftReceipt(withCode("202", "first"));
  Object.assign(snackOf(first), { name: "Pão", category: "Mercado" });
  store.saveReceipt(first);
  const second = store.draftReceipt(withCode("999", "second"));
  assert.deepEqual([snackOf(second).isNew, snackOf(second).name], [false, "Pão"]);
  Object.assign(snackOf(second), { name: "Esfiha", category: "Lanches" });
  store.saveReceipt(second);
  assert.deepEqual(snackLines(store), ["Esfiha", "Esfiha"]);
  assert.equal(snackOf(store.draftReceipt(withCode("202", "third"))).name, "Esfiha");
  const elsewhere = withCode("999", "fourth");
  elsewhere.store = { name: "Outro", cnpj: "22.222.222/0001-00" };
  assert.equal(snackOf(store.draftReceipt(elsewhere)).isNew, true);
});

test("one text under two codes can be two products, and then a third code asks", () => {
  const store = open();
  const receipt = withCode("202", "first");
  receipt.items.push({ ...receipt.items.find((item) => item.code === "202"), code: "203" });
  const draft = store.draftReceipt(receipt);
  draft.lines.filter((line) => line.item.name === "SALG ASSADO").forEach((line, i) => Object.assign(line, { name: ["Pão", "Esfiha"][i] }));
  store.saveReceipt(draft);
  assert.deepEqual(snackLines(store), ["Pão", "Esfiha"]);
  assert.equal(snackOf(store.draftReceipt(withCode("203", "x"))).name, "Esfiha");
  assert.equal(snackOf(store.draftReceipt(withCode("204", "y"))).isNew, true);
  store.changeLine("first", draft.lines.length - 1, { name: "Coxinha", category: "Lanches" });
  assert.deepEqual(snackLines(store), ["Pão", "Coxinha"]);
});

test("keeps the new categories out of the stock", () => {
  assert.deepEqual(["Saúde", "Transporte", "Educação", "Lazer", "Roupas", "Pets"].filter((name) => STOCKED.has(name)), []);
});

test("guesses the category from the clean name", () => {
  assert.deepEqual(["Detergente maçã", "Papel higiênico", "Lâmpada led", "Refrigerante", "Panqueca", "Feijão"].map((name) => guessCategory(name)),
    ["Limpeza", "Higiene", "Casa", "Lanches", "Mercado", "Mercado"]);
});

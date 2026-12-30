import assert from "node:assert/strict";
import { test } from "node:test";
import { addMonths } from "../src/format.js";
import { balanceSpent, creditCents, installmentsOf, invoiceMonth, invoicesIn, methodKind, splitIn, upcoming } from "../src/installments.js";
import { sampleData, sampleReceipt } from "../src/sample.js";
import { createStore } from "../src/store.js";

const TODAY = "2026-12-29";
const MONTH = "2026-12";
const CREDIT = "Cartão de Crédito";
const buy = (totalCents, payments, rest) => ({
  id: "p", store: "Loja", date: "2026-12-10", totalCents, lines: [{ category: "Casa", cents: totalCents }],
  ...(payments && { payments: payments.map(([method, cents]) => ({ method, cents })) }), ...rest
});
const inTimes = (count, first = MONTH) => ({ installments: { count, first } });
const spentIn = (store, month) => Object.values(store.spent(month)).reduce((all, cents) => all + cents, 0);

test("every label of the official list, and of the invoice reader, has its kind", () => {
  const labels = {
    credit: [CREDIT, "CARTAO DE CREDITO", "Crédito Loja", "Cartão da Loja (Private Label), Crediário Digital, Outros Crediários"],
    debit: ["Cartão de Débito", "cartao de debito"],
    cash: ["Dinheiro"],
    pix: ["Pix", "Pagamento Instantâneo (PIX)", "Pagamento Instantâneo (PIX) - Dinâmico", "Pagamento Instantâneo (PIX) - Estático", "Pagamento Instantâneo (PIX) - Automático"],
    meal: ["Vale Alimentação", "Vale Refeição", "VALE-REFEICAO"],
    boleto: ["Boleto", "Boleto Bancário"],
    other: [
      "Cheque", "Vale Presente", "Vale Combustível", "Duplicata Mercantil", "Depósito Bancário", "Transferência", "TED (Transferência Eletrônica Disponível)",
      "Programa de fidelidade, Cashback, Crédito Virtual", "Crédito em Loja", "Pagamento Eletrônico não Informado", "TEF - 'Book Transfer'", "Sem Pagamento", "Pagamento Posterior", "Outros", ""
    ]
  };
  for (const [kind, list] of Object.entries(labels)) for (const label of list) assert.equal(methodKind(label), kind, label);
});

test("the credit part leaves out the other payments and the cash given back as change", () => {
  assert.equal(creditCents(buy(41050, [[CREDIT, 40000], ["Dinheiro", 2000]])), 40000);
  assert.equal(creditCents(buy(5000, [[CREDIT, 2000], [CREDIT, 3000]])), 5000);
  assert.equal(creditCents(buy(5000, [["Pix", 5000]])), 0);
  assert.equal(creditCents(buy(5000)), 0);
  assert.equal(creditCents(buy(5000, null, inTimes(2))), 5000);
});

test("installments are whole cents that add up, cross the year and start in the month given", () => {
  assert.deepEqual(installmentsOf(buy(10000, [[CREDIT, 10000]], inTimes(3))), [
    { month: "2026-12", number: 1, count: 3, cents: 3334 }, { month: "2027-01", number: 2, count: 3, cents: 3333 }, { month: "2027-02", number: 3, count: 3, cents: 3333 }
  ]);
  for (const [cents, count] of [[1, 3], [9999, 7], [349900, 12], [100001, 24]]) {
    const parts = installmentsOf(buy(cents, null, inTimes(count, "2027-01")));
    assert.deepEqual([parts.length, parts[0].month, parts.reduce((all, part) => all + part.cents, 0)], [count, "2027-01", cents]);
  }
  assert.deepEqual(installmentsOf(buy(500, [[CREDIT, 500]])), [{ month: MONTH, number: 1, count: 1, cents: 500 }]);
  assert.deepEqual(installmentsOf(buy(500, [["Pix", 500]])), []);
});

test("the balance takes the month's installment, the rest in full, and keeps meal vouchers apart", () => {
  const fridge = buy(300000, [[CREDIT, 300000]], { date: "2026-10-05", ...inTimes(10, "2026-11") });
  const mixed = buy(12000, [["Vale Alimentação", 5000], [CREDIT, 6000], ["Dinheiro", 2000]], inTimes(2, "2027-01"));
  const purchases = [fridge, mixed, buy(700, [["Pix", 700]])];
  assert.deepEqual(balanceSpent(purchases, "2026-10"), { spentCents: 0, mealCents: 0 });
  assert.deepEqual(balanceSpent(purchases, MONTH), { spentCents: 30000 + 1000 + 700, mealCents: 5000 });
  assert.deepEqual(balanceSpent(purchases, "2027-01"), { spentCents: 33000, mealCents: 0 });
  assert.deepEqual(balanceSpent(purchases, "2027-09"), { spentCents: 0, mealCents: 0 });
});

test("a purchase falls in the invoice open on its day, named by the month it is due", () => {
  const [late, early, last] = [{ closes: 25, due: 2 }, { closes: 8, due: 15 }, { closes: 31, due: 10 }];
  for (const [card, date, month] of [
    [late, "2026-12-25", "2027-01"], [late, "2026-12-26", "2027-02"], [early, "2026-12-08", "2026-12"], [early, "2026-12-09", "2027-01"],
    [last, "2027-02-28", "2027-03"], [last, "2026-12-31", "2027-01"]
  ]) assert.equal(invoiceMonth(card, date), month, `${card.closes} ${date}`);
});

test("the balance takes a card's purchase in the month of its invoice, and a removed card goes back to the month of the purchase", () => {
  const store = createStore(sampleData(TODAY));
  store.saveCard(undefined, { name: "Azul", closes: 8, due: 15 });
  const [card] = store.cards();
  const before = [MONTH, "2027-01"].map((month) => balanceSpent(store.purchases(), month, store.cards()).spentCents);
  store.saveExpense({ store: "Loja", category: "Casa", date: "2026-12-20", cents: 9000, card: card.id });
  store.saveReceipt({ ...store.draftReceipt(sampleReceipt(TODAY)), card: card.id, installments: { count: 3, first: MONTH } });
  const spent = (month) => balanceSpent(store.purchases(), month, store.cards()).spentCents;
  assert.deepEqual([MONTH, "2027-01"].map(spent), [before[0], before[1] + 9000 + 6000]);
  const [invoice] = invoicesIn(store.purchases(), "2027-01", store.cards());
  assert.deepEqual([invoice.card, invoice.date, invoice.cents, invoice.entries.map(({ number, count }) => [number, count])], [card, "2027-01-15", 15000, [[1, 3], [1, 1]]]);
  assert.deepEqual(splitIn(store.purchases(), "2027-01", store.cards()), []);
  const undo = store.removeCard(card.id);
  assert.equal(spent(MONTH), before[0] + 9000 + 6000);
  undo();
  assert.equal(spent(MONTH), before[0]);
});

test("a saved purchase takes a card, changes it, loses it, and each step can be undone", () => {
  const store = createStore(sampleData(TODAY));
  store.saveCard(undefined, { name: "Azul", closes: 8, due: 15 });
  const [{ id }] = store.cards();
  const spent = (month) => balanceSpent(store.purchases(), month, store.cards()).spentCents;
  const saved = store.saveExpense({ store: "Loja", category: "Casa", date: "2026-12-20", cents: 9000 });
  const [now, ahead] = [spent(MONTH), spent("2027-01")];
  const undo = store.setCard(saved, id);
  assert.deepEqual([spent(MONTH), spent("2027-01")], [now - 9000, ahead + 9000]);
  store.setCard(saved, null);
  assert.equal("card" in store.purchase(saved), false);
  store.setCard(saved, id);
  undo();
  assert.deepEqual([spent(MONTH), spent("2027-01")], [now, ahead]);
});

test("only a purchase that may have been paid with a card asks for one", () => {
  const store = createStore(sampleData(TODAY));
  const expense = { store: "Loja", category: "Casa", date: TODAY, cents: 1000 };
  const typed = store.saveExpense(expense);
  assert.deepEqual([store.takesCard(typed), store.takesPayment(typed)], [false, true], "no note says how a typed expense was paid");
  store.saveCard(undefined, { name: "Azul", closes: 8, due: 15 });
  const [{ id: card }] = store.cards();
  const boleto = store.saveExpense({ ...expense, payment: {} });
  const note = (key, method) => store.saveReceipt(store.draftReceipt({ ...sampleReceipt(TODAY), key, payments: [{ method, cents: 18000 }] }));
  note("credit", CREDIT);
  note("pix", "Pix");
  assert.deepEqual([typed, "credit", "pix", boleto, "nobody"].map(store.takesCard), [false, true, false, false, false]);
  assert.deepEqual([typed, "credit", "pix", boleto, "nobody"].map(store.takesPayment), [true, false, false, false, false]);
  store.setCard("pix", card);
  assert.equal(store.takesCard("pix"), true, "a card already chosen can be taken away");
});

test("a typed expense changes how it was paid, keeps only the newest way, and each step can be undone", () => {
  const store = createStore(sampleData(TODAY));
  store.saveCard(undefined, { name: "Azul", closes: 8, due: 15 });
  const [{ id: card }] = store.cards();
  const id = store.saveExpense({ store: "Feira", category: "Mercado", date: "2026-12-20", cents: 9000, cash: true });
  const spent = () => balanceSpent(store.purchases(), MONTH, store.cards()).spentCents;
  const ways = () => ["card", "voucher", "cash", "installments"].filter((name) => name in store.purchase(id));
  const inCash = spent();
  assert.deepEqual(ways(), ["cash"]);
  store.setPayment(id, { card });
  store.setInstallments(id, 3, MONTH);
  assert.deepEqual([ways(), spent()], [["card", "installments"], inCash - 9000]);
  const undo = store.setPayment(id, { cash: true });
  assert.deepEqual([ways(), spent()], [["cash"], inCash], "cash leaves the balance on its own day, at once");
  undo();
  assert.deepEqual(ways(), ["card", "installments"]);
  store.setPayment(id, {});
  assert.deepEqual([ways(), spent()], [[], inCash]);
});

test("one time leaves no installments behind", () => {
  const store = createStore(sampleData(TODAY));
  const before = store.documents();
  store.setInstallments("expense-10", 3, MONTH);
  store.setInstallments("expense-10", 1, MONTH);
  assert.deepEqual(store.documents(), before);
});

test("each month ahead lists the purchases behind its total", () => {
  const fridge = buy(300000, [[CREDIT, 300000]], inTimes(3, "2026-11"));
  const phone = buy(10000, [[CREDIT, 10000]], inTimes(2, "2027-01"));
  assert.deepEqual(upcoming([fridge, phone, buy(700)], MONTH, 3), [
    { month: "2027-01", cents: 105000, entries: [{ purchase: fridge, number: 3, count: 3, cents: 100000 }, { purchase: phone, number: 1, count: 2, cents: 5000 }] },
    { month: "2027-02", cents: 5000, entries: [{ purchase: phone, number: 2, count: 2, cents: 5000 }] },
    { month: "2027-03", cents: 0, entries: [] }
  ]);
});

test("purchases without payments or installments count exactly as before", () => {
  const store = createStore(sampleData(TODAY));
  const months = Array.from({ length: 5 }, (_, i) => addMonths(MONTH, i - 3));
  assert.ok(spentIn(store, MONTH) > 0 && spentIn(store, "2026-11") > 0);
  for (const month of months) assert.deepEqual(balanceSpent(store.purchases(), month), { spentCents: spentIn(store, month), mealCents: 0 });
  assert.ok(upcoming(store.purchases(), MONTH, 12).every(({ cents }) => cents === 0));
});

test("installments change the balance and not the month's spending, and can be undone", () => {
  const store = createStore(sampleData(TODAY));
  const [spent, before] = [store.spent(MONTH), store.documents()];
  const undo = store.setInstallments("expense-10", 10, "2027-01");
  assert.deepEqual(store.purchase("expense-10").installments, { count: 10, first: "2027-01" });
  assert.deepEqual(store.spent(MONTH), spent);
  assert.equal(balanceSpent(store.purchases(), MONTH).spentCents, spentIn(store, MONTH) - 21000);
  assert.equal(balanceSpent(store.purchases(), "2027-10").spentCents, 2100);
  undo();
  assert.deepEqual(store.documents(), before);
});

test("an expense and a receipt are saved with their installments, and without the field when there are none", () => {
  const store = createStore({ ...sampleData(TODAY), purchases: [] });
  const expense = { store: "Loja", category: "Casa", date: TODAY, cents: 1000 };
  store.saveExpense(expense);
  assert.equal("installments" in store.purchases()[0], false);
  store.saveExpense({ ...expense, installments: { count: 2, first: "2027-01" } });
  store.saveReceipt({ ...store.draftReceipt(sampleReceipt(TODAY)), installments: { count: 3, first: "2027-01" } });
  store.saveReceipt(store.draftReceipt({ ...sampleReceipt(TODAY), key: "plain" }));
  assert.deepEqual(store.purchase("sample-receipt").installments, { count: 3, first: "2027-01" });
  assert.equal("installments" in store.purchase("plain"), false);
  assert.equal(upcoming(store.purchases(), MONTH, 1)[0].cents, 500 + 6000);
});

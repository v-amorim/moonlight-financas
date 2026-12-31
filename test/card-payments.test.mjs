import assert from "node:assert/strict";
import { test } from "node:test";
import { balancePage, savedPage } from "../src/money-pages.js";
import { committed, dailyPlan, isReserve, monthBalance, monthsCovered } from "../src/money.js";
import { sampleData, sampleReceipt } from "../src/sample.js";
import { createStore } from "../src/store.js";

const TODAY = "2026-12-29";
const [NOVEMBER, MONTH, JANUARY] = ["2026-11", "2026-12", "2027-01"];
const entry = (date, cents, text) => ({ id: `${date}${cents}`, date, cents, kind: cents < 0 ? "debit" : "credit", type: "", text });
const file = (kind, number, ...entries) => ({ kind, bank: "260", number, currency: "BRL", balanceCents: null, balanceDate: null, entries });
const paid = (date, cents) => entry(date, -cents, "Pagamento de fatura");
const account = (...entries) => file("checking", "1234", ...entries);

function house(...cards) {
  const store = createStore({ ...sampleData(TODAY), purchases: [] });
  for (const [name, closes, due] of cards) store.saveCard(undefined, { name, closes, due });
  const ids = store.cards().map(({ id }) => id);
  return {
    store, ids,
    spend: (date, cents, rest) => store.saveExpense({ store: "Loja", category: "Casa", date, cents, ...rest }),
    send: (...statements) => store.saveStatement({ statements, decisions: [] }),
    unknown: (...months) => months.map(store.unknownCardCents)
  };
}

const centsOf = (text) => Number(text.replace(/\D/g, ""));
const GOES = { in: 1, take: 1, out: -1, put: -1 };

// The same balance, told three times on the page: the line that closes it, the sum above it and the list below.
function drawnBalance(store, today = TODAY) {
  const drawn = String(balancePage(store, today));
  const [, label, value] = drawn.match(/class="closing"><span>([^<]*)<\/span><b class="num">R\$ ([\d.,]+)/);
  const add = (found) => [...found].reduce((all, [, kind, cents]) => all + GOES[kind] * centsOf(cents), 0);
  return {
    drawn, label, left: centsOf(value) * (label.startsWith("Falta") ? -1 : 1),
    summed: add(drawn.matchAll(/class="flow (\w+)"><svg.*?<\/svg>[^<]*<\/span><b class="num">([\d.,]+)/g)),
    listed: add(drawn.matchAll(/class="flow (\w+) num">[^\d]*([\d.,]+)/g)),
    perDay: centsOf(drawn.match(/<small>R\$<\/small>([\d.]+)/)[1])
  };
}

test("the balance, the sum and the list always say the same, whatever moved the money", () => {
  const { store, ids, spend, send } = house(["Azul", 1, 10], ["Verde", 25, 2]);
  const agrees = (step) => {
    const { left, summed, listed } = drawnBalance(store);
    assert.deepEqual([summed, listed], [left, left], step);
    return left;
  };
  agrees("the sample house");
  spend("2026-11-20", 30001, { card: ids[0], installments: { count: 3 } });
  spend("2026-12-05", 20000, { installments: { count: 3 } });
  spend("2026-12-06", 5000, {});
  agrees("invoices, installments and a plain purchase");
  send(account(paid("2026-12-03", 150000)));
  agrees("an invoice nobody knows");
  store.saveIncome(undefined, { name: "Vale alimentação", cents: 60000, date: "2026-12-05", monthly: true }, TODAY, 41230);
  spend("2026-12-07", 4000, { voucher: store.vouchers()[0].id });
  assert.match(drawnBalance(store).drawn, /fora R\$ 40,00 pagos com vale/);
  agrees("a voucher");
  store.saveBill(undefined, { name: "IPVA", day: 15, cents: 180000, repeat: "year", from: "2027-02" }, TODAY);
  store.saveIncome(undefined, { name: "Freela", cents: 90000, date: "2027-01-05", monthly: false }, TODAY);
  assert.match(drawnBalance(store).drawn, /Para guardar[\s\S]*Entra em 5 de janeiro/);
  const before = agrees("a yearly bill and an income still to come");
  store.saveBox("", { name: "Viagem" }, { cents: 500000, date: "2026-11-30" });
  store.saveMove({ box: store.boxes()[0].id,kind: "take", cents: 400000, date: "2026-12-10" });
  assert.equal(agrees("more out of a box than into it") - before, 400000);
  assert.match(drawnBalance(store).drawn, /Resgatou/);
  spend("2026-12-08", 9000000, {});
  assert.ok(agrees("spent past what came in") < 0);
  const { label, perDay } = drawnBalance(store);
  assert.deepEqual([label, perDay], ["Falta em dezembro", 0]);
});

test("what is left is split over the days to come, today included, in whole reais", () => {
  const plan = (cents, today) => { const { days, perDayCents } = dailyPlan(cents, today); return [days, perDayCents]; };
  assert.deepEqual(plan(343755, "2026-12-17"), [15, 22900]);
  assert.deepEqual(plan(343755, "2026-12-31"), [1, 343700], "the last day has the whole of it");
  assert.deepEqual(plan(99, "2026-12-31"), [1, 0]);
  assert.deepEqual([plan(0, TODAY), plan(-5000, TODAY)], [[3, 0], [3, 0]]);
  assert.match(drawnBalance(house().store, "2026-12-31").drawn, /por dia, só hoje/);
});

test("the next month's line counts each bill, invoice and installment once", () => {
  const { store, ids, spend } = house(["Azul", 1, 10]);
  const january = () => committed({ bills: store.bills(), purchases: store.purchases(), cards: store.cards(), unknownCents: store.unknownCardCents(JANUARY), month: JANUARY });
  const { billCents } = january();
  assert.equal(billCents, monthBalance({ bills: store.bills(), incomes: [], spentCents: 0, month: JANUARY }).billCents);
  spend("2026-12-05", 30000, { card: ids[0], installments: { count: 3 } });
  spend("2026-12-06", 20000, { installments: { count: 2 } });
  spend("2026-12-07", 7000, {});
  assert.deepEqual(january(), { billCents, invoiceCents: 10000, splitCents: 10000, totalCents: billCents + 20000 });
  assert.match(drawnBalance(store).drawn, /Comprometido em janeiro<small>Contas [\d.,]+, faturas 100,00 e parcelas 100,00</);
});

test("a small yearly bill never sets aside more than it costs", () => {
  const bill = { id: "fee", name: "Anuidade", day: 10, cents: 5000, repeat: "year", from: "2027-12", since: MONTH, paid: [] };
  assert.equal(committed({ bills: [bill], purchases: [], cards: [], month: "2027-12" }).billCents, 0);
});

test("the reserve says how many months it covers, once three months have purchases", () => {
  const { store, spend } = house();
  const cover = () => String(savedPage(store, TODAY)).match(/Cobre [^<]*/g);
  spend("2026-11-05", 100000);
  spend("2026-10-05", 200000);
  assert.equal(cover(), null);
  spend("2026-09-05", 300000);
  const { billCents } = monthBalance({ bills: store.bills(), incomes: [], spentCents: 0, month: MONTH });
  const months = Math.floor(5000000 / (200000 + billCents)) / 10;
  assert.deepEqual(cover(), [`Cobre ${months.toLocaleString("pt-BR")} ${months < 2 ? "mês" : "meses"} de despesas`], "only the reserve, not the trip");
  const purchases = store.purchases();
  const yearly = { id: "ipva", name: "IPVA", day: 15, cents: 120000, repeat: "year", from: JANUARY, since: MONTH, paid: [] };
  assert.deepEqual(["2026-12-29", "2027-01-20"].map((today) => monthsCovered(300000, { bills: [yearly], purchases: [...purchases, { date: "2026-12-05", totalCents: 300000 }] }, today)), [1.4, 1.4], "a yearly bill weighs the same in every month");
  assert.deepEqual(["Fundo de Emergência", "Reserva", "Reservado", "Viagem"].map((name) => isReserve({ name })), [true, true, false, false]);
});

test("an invoice the app knows nothing of leaves the balance, in the month it was due", () => {
  const { store, send, unknown } = house();
  const before = drawnBalance(store).left;
  send(account(paid("2026-12-03", 150000), paid("2026-12-15", 65300)));
  assert.deepEqual([unknown(MONTH, JANUARY), before - drawnBalance(store).left], [[215300, 0], 215300]);
  assert.match(String(balancePage(store, TODAY)), /Fatura paga/);
  const early = house(["Azul", 25, 2]);
  early.send(account(paid("2026-12-30", 50000)));
  assert.deepEqual(early.unknown(MONTH, JANUARY), [0, 50000], "paid days before it was due");
});

test("a purchase on a card explains its invoice once, however the invoice was paid", () => {
  const parts = house(["Azul", 1, 10]);
  parts.spend("2026-10-20", 100000, { card: parts.ids[0] });
  parts.send(account(paid("2026-11-10", 40000), paid("2026-11-28", 60000)));
  assert.deepEqual(parts.unknown(NOVEMBER, MONTH), [0, 0], "in two payments, the second near the next invoice");
  const late = house(["Azul", 1, 5], ["Verde", 1, 12]);
  late.spend("2026-10-20", 50000, { card: late.ids[0] });
  late.send(account(paid("2026-11-10", 50000)));
  assert.deepEqual(late.unknown(NOVEMBER, MONTH), [0, 0], "late, near another card's day");
  const other = house(["Azul", 25, 2], ["Verde", 8, 15]);
  other.spend("2026-12-10", 20000, { card: other.ids[0] });
  other.spend("2026-12-10", 7000, { card: other.ids[1] });
  other.send(account(paid("2026-12-30", 50000)));
  assert.deepEqual(other.unknown(JANUARY), [30000], "another card's invoice, weeks away, explains nothing");
  const note = house();
  note.store.saveReceipt(note.store.draftReceipt({ ...sampleReceipt(TODAY), issuedAt: "2026-11-20T10:00:00-03:00", payments: [{ method: "Cartão de Crédito", cents: 18000 }] }));
  note.send(account(paid("2026-12-10", 50000)));
  assert.deepEqual(note.unknown(MONTH), [32000], "a note paid with credit, with no card chosen");
});

test("the card's own file explains the payment, with or without the line that says it was received", () => {
  for (const received of [[], [entry("2026-12-10", 90000, "Pagamento recebido")]]) {
    const { send, unknown } = house();
    send(account(paid("2026-12-10", 90000)), file("card", "9876", entry("2026-11-20", -60000, "LOJA AZUL"), entry("2026-12-12", -5000, "LOJA VERDE"), ...received));
    assert.deepEqual(unknown(MONTH), [30000]);
  }
});

test("an expense with no payment told, which the statement does not show, was on the card and counts once", () => {
  const { store, spend, send, unknown } = house();
  spend("2026-12-05", 20000);
  spend("2026-12-06", 7000);
  spend("2026-12-07", 3000, { payment: {} });
  spend("2026-11-30", 1000);
  spend("2026-12-11", 500);
  send(account(entry("2026-12-01", -100, "Compra no débito - PADARIA"), entry("2026-12-06", -7000, "Compra no débito - LOJA"), paid("2026-12-10", 90000)));
  assert.deepEqual(unknown(MONTH), [70000]);
  store.saveStatement({ statements: [file("checking", "5678", entry("2026-12-05", -20000, "Compra no débito - LOJA"))], decisions: [] });
  assert.deepEqual(unknown(MONTH), [90000], "the other person's account paid it");

  const two = house();
  two.spend("2026-12-05", 10000);
  two.spend("2026-12-06", 30000);
  two.send(account(entry("2026-12-01", -100, "Compra no débito - PADARIA"), paid("2026-12-10", 10000), paid("2026-12-11", 30000)));
  assert.deepEqual(two.unknown(MONTH), [0], "each payment takes only what it needs");
});

test("an expense paid in cash is never part of an invoice, marked when typed or later", () => {
  const { store, spend, send, unknown } = house();
  spend("2026-12-05", 20000, { cash: true });
  const later = spend("2026-12-06", 7000);
  send(account(entry("2026-12-01", -100, "Compra no débito - PADARIA"), paid("2026-12-10", 90000)));
  assert.deepEqual(unknown(MONTH), [83000]);
  store.setPayment(later, { cash: true });
  assert.deepEqual(unknown(MONTH), [90000]);
});

test("a withdrawal and what was paid with it leave the balance once", () => {
  const { store, spend, send } = house();
  const total = () => Object.values(store.spent(MONTH)).reduce((all, cents) => all + cents, 0);
  send(account(entry("2026-12-05", -20000, "Saque em dinheiro - BANCO24HORAS")));
  assert.equal(total(), 20000, "what nobody typed was still spent");
  spend("2026-12-04", 1000, { cash: true });
  assert.equal(total(), 21000, "cash from before the withdrawal did not come from it");
  spend("2026-12-05", 4200, { cash: true });
  spend("2026-12-06", 3000);
  assert.equal(total(), 24000, "only what was paid in cash comes off it");
  const note = store.draftReceipt({ ...sampleReceipt(TODAY), issuedAt: "2026-12-07T10:00:00-03:00", payments: [{ method: "Dinheiro", cents: 18000 }] });
  store.saveReceipt(note);
  assert.equal(total(), 1000 + 4200 + 3000 + 18000, "past the withdrawal, the cash counts by itself");
});

test("two records of one purchase explain an invoice as one", () => {
  const { store, spend, send, unknown } = house();
  spend("2026-12-05", 10000);
  spend("2026-12-05", 10000);
  const [pair] = store.duplicates();
  store.answerDuplicate(pair, true);
  send(account(entry("2026-12-01", -100, "Compra no débito - PADARIA"), paid("2026-12-10", 50000)));
  assert.deepEqual(unknown(MONTH), [40000]);
});

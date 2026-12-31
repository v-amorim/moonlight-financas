import assert from "node:assert/strict";
import { test } from "node:test";
import { guessCategory, STOCKED } from "../src/categories.js";
import { estimateYield } from "../src/cdi.js";
import { runningTotals, splitArea } from "../src/charts.js";
import { addMonths, daysInMonth, dueName, longDate, onDay } from "../src/format.js";
import { balancePage, billForm } from "../src/money-pages.js";
import { fromDocuments, isSealed } from "../src/documents.js";
import { decide } from "../src/matching.js";
import { readHistory } from "../src/history.js";
import { aboveAverage, billPlan, dueSoon, firstMonth, goalPlan, listBills, monthBalance, nextInYear, nextPayments, spendingReport } from "../src/money.js";
import { balanceSpent } from "../src/installments.js";
import { withOwner } from "../src/people.js";
import { lacksItems } from "../src/purchase.js";
import { sampleData, sampleReceipt } from "../src/sample.js";
import { isFromBank, pixIdOf } from "../src/statements.js";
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

const line = (id, date, cents, text) => ({ id, date, cents, kind: cents < 0 ? "debit" : "credit", type: "", text });
const statement = (...entries) => ({ statements: [{ kind: "checking", bank: "260", number: "1234", currency: "BRL", balanceCents: null, balanceDate: null, entries }], decisions: [] });
const fromBank = (store) => store.purchases().filter(({ id }) => isFromBank(id));

test("a statement adds only what the app did not know, and a file sent twice adds nothing", () => {
  const store = open();
  const before = store.spent(MONTH);
  const file = statement(line("1", "2026-12-26", -6200, "Compra no débito - FARMACIA"), line("2", "2026-12-20", -15000, "Compra no débito - POSTO AVENIDA"), line("3", "2026-12-21", 5000, "Pix recebido - ANA SOUZA"));
  assert.deepEqual(store.statement(file).rows.map(({ status }) => status), ["matched", "new", "income"]);
  assert.equal(fromBank(store).length, 0);
  store.saveStatement(file);
  store.saveStatement(structuredClone(file));
  assert.deepEqual(fromBank(store).map(({ store: name, totalCents, lines }) => [name, totalCents, lines[0].category]), [["Posto Avenida", 15000, "Transporte"]]);
  assert.equal(store.spent(MONTH).Transporte, 15000);
  assert.equal(store.spent(MONTH).Higiene, before.Higiene);
  assert.deepEqual(store.incomes().slice(1).map(({ name, cents }) => [name, cents]), [["Ana Souza", 5000]]);
});

test("a Pix from one person of the house to the other is neither expense nor income once both statements are in", () => {
  const pix = (way, name) => `Transferência ${way} pelo Pix - ${name} - •••.123.456-•• - NU PAGAMENTOS - IP (0260) Agência: 1 Conta: 1234567-8`;
  const [sent, received] = [statement(line("1", "2026-12-20", -50000, pix("enviada", "ANA SOUZA LIMA"))), statement(line("9", "2026-12-20", 50000, pix("recebida", "Davi Rocha Prado")))];
  received.statements[0].number = "9876";
  const counted = (store) => [fromBank(store).length, store.incomes().filter(({ id }) => isFromBank(id)).length, store.statement().rows.map(({ status }) => status)];

  const named = open();
  for (const name of ["Ana", "Davi"]) named.savePerson("", { name });
  named.saveStatement(structuredClone(sent));
  assert.deepEqual(counted(named), [0, 0, ["ask"]], "one statement alone asks, and counts nothing meanwhile");
  named.saveStatement(structuredClone(received));
  assert.deepEqual(counted(named), [0, 0, ["transfer", "transfer"]]);

  const unnamed = open();
  unnamed.saveStatement(structuredClone(sent));
  unnamed.saveStatement(structuredClone(received));
  assert.deepEqual(counted(unnamed), [0, 0, ["ask", "ask"]], "with no name written, it asks and counts nothing meanwhile");

  const told = open();
  told.saveStatement(structuredClone(sent));
  told.removePurchase(fromBank(told)[0].id);
  assert.deepEqual(counted(told), [0, 0, ["transfer"]]);
  told.saveStatement(structuredClone(received));
  assert.deepEqual(counted(told), [0, 0, ["transfer", "transfer"]], "said before the other statement came");

  const sorted = open();
  sorted.saveStatement(structuredClone(sent));
  sorted.changeLine(fromBank(sorted)[0].id, 0, { category: "Lazer" });
  for (const name of ["Ana", "Davi"]) sorted.savePerson("", { name });
  assert.deepEqual(counted(sorted), [1, 0, ["new"]], "a category given earlier is an answer");
  sorted.saveStatement(structuredClone(received));
  assert.deepEqual(counted(sorted), [0, 0, ["transfer", "transfer"]], "a category given earlier does not keep it an expense");
});

test("what was saved as Lanches shows its new name, and goes back to the records under the first one", () => {
  const saved = new Map([
    ["caps/Lanches", { key: "Lanches", cents: 25000 }], ["products/p", { id: "p", name: "Bombom", category: "Lanches" }],
    ["purchases/n", { id: "n", store: "Lanches", date: TODAY, totalCents: 900, lines: [{ category: "Lanches", cents: 900 }] }],
    ["purchases/s", { id: "s", store: "Lanches da Praça", date: TODAY, totalCents: 100, lines: [{ category: "Lanches", cents: 100 }] }]
  ]);
  const store = createStore(fromDocuments(saved));
  assert.deepEqual([store.caps(), store.spent(MONTH)], [{ "Comidas e lanches": 25000 }, { "Comidas e lanches": 1000 }]);
  assert.deepEqual([store.products()[0].category, store.purchase("n").store, store.purchase("s").store], ["Comidas e lanches", "Comidas e lanches", "Lanches da Praça"]);
  assert.deepEqual(store.documents(), saved);
});

test("the statement knows a shop of ready food by its name", () => {
  const store = open();
  const shops = ["DIVINOSCHOCO", "DOCERIA DA ANA", "ACAI DO PORTO", "HAMBURGUERIA SOL"];
  store.saveStatement(statement(...shops.map((name, i) => line(String(i), "2026-12-26", -1000 - i, `Compra no débito - ${name}`))));
  assert.deepEqual(fromBank(store).map(({ lines }) => lines[0].category), shops.map(() => "Comidas e lanches"));
});

test("a note that comes after the statement takes the place of the bank's expense", () => {
  const store = open();
  store.saveStatement(statement(line("1", "2026-12-28", -18000, "Compra no débito - MERCADO")));
  assert.equal(fromBank(store).length, 1);
  store.saveReceipt(store.draftReceipt(sampleReceipt(TODAY)));
  assert.equal(fromBank(store).length, 0);
});

test("the statement marks an open bill as paid on the bank's day, and undoing opens it again", () => {
  const store = open();
  const paid = () => store.bill("power").paid;
  const undo = store.saveStatement(statement(line("1", "2026-12-29", -18740, "Pagamento de conta - ENERGIA")));
  assert.deepEqual(paid(), [{ month: MONTH, cents: 18740, on: "2026-12-29" }]);
  assert.equal(fromBank(store).length, 0);
  undo();
  assert.deepEqual(paid(), []);
});

test("an expense of the bank changes category, teaches the next one of that shop, and can be removed", () => {
  const store = open();
  store.saveStatement(statement(line("1", "2026-12-20", -15000, "Compra no débito - LOJA ZULU"), line("2", "2026-12-22", -9900, "Compra no débito - LOJA ZULU")));
  const [last, first] = fromBank(store);
  store.changeLine(first.id, 0, { category: "Casa" });
  assert.deepEqual(fromBank(store).map(({ lines }) => lines[0].category), ["Casa", "Casa"]);
  const undo = store.removePurchase(last.id);
  assert.deepEqual(fromBank(store).map(({ id }) => id), [first.id]);
  undo();
  assert.equal(fromBank(store).length, 2);
});

test("a question is counted only after the answer", () => {
  const store = open();
  store.saveExpense({ store: "Sapataria Lua", category: "Roupas", date: "2026-12-20", cents: 20000 });
  store.saveStatement(statement(line("1", "2026-12-20", -20000, "Compra no débito - OUTRA PESSOA")));
  const [asked] = store.statement().rows;
  assert.equal(asked.status, "ask");
  assert.equal(fromBank(store).length, 0);
  const undo = store.answer(decide(asked, { status: "new" }));
  assert.equal(fromBank(store).length, 1);
  undo();
  store.answer(decide(asked, asked.candidates[0]));
  assert.equal(store.statement().rows[0].status, "matched");
  assert.equal(fromBank(store).length, 0);
});

test("nothing of a statement is readable outside the house, and a masked CPF never becomes a name", () => {
  const store = open();
  store.saveStatement(statement(line("1", "2026-12-20", -5000, "Transferência enviada pelo Pix - ANA SOUZA - •••.123.456-•• - NU PAGAMENTOS - IP Agência: 1 Conta: 98765-4")));
  const [bought] = fromBank(store);
  assert.equal(bought.store, "Ana Souza");
  store.changeLine(bought.id, 0, { category: "Casa" });
  const readable = [...store.documents()].filter(([path]) => !isSealed(path));
  assert.doesNotMatch(JSON.stringify(readable), /souza|98765|123\.456/i);
  assert.equal(readable.filter(([path]) => path.startsWith("purchases/")).length, sampleData(TODAY).purchases.length);
});

test("a Pix leaves the house sealed, is found by its transaction, matches the bank's line and can be removed", () => {
  const store = open();
  const id = "E18236120202612151432AbCdEf12345";
  store.saveExpense({ payment: { id }, store: "Loja Exemplo", category: "Outros", date: "2026-12-15", cents: 4250 });
  const readable = [...store.documents()].filter(([path]) => !isSealed(path));
  assert.doesNotMatch(JSON.stringify(readable), /Loja Exemplo/);
  assert.doesNotMatch([...store.documents().keys()].join(), /E1823612/);
  const other = createStore(fromDocuments(store.documents()));
  assert.equal(other.purchase(pixIdOf(id)).totalCents, 4250);
  assert.equal(store.spent(MONTH).Outros, 4250);
  store.saveStatement(statement(line("1", "2026-12-15", -4250, "Transferência enviada pelo Pix - LOJA EXEMPLO")));
  assert.deepEqual([fromBank(store).length, store.spent(MONTH).Outros], [0, 4250]);
  store.changeLine(pixIdOf(id), 0, { category: "Casa" });
  assert.equal(store.spent(MONTH).Casa, 4250);
  const undo = store.removePurchase(pixIdOf(id));
  assert.equal(store.purchase(pixIdOf(id)), undefined);
  undo();
  assert.equal(store.purchase(pixIdOf(id)).totalCents, 4250);
});

const PIX = { id: "E18236120202612291432AbCdEf12345" };
const NOTE_CENTS = sampleReceipt(TODAY).totalCents;
const savePix = (store, more = {}) => store.saveExpense({ payment: PIX, store: "Mercado Exemplo", category: "Outros", date: TODAY, cents: NOTE_CENTS, ...more });
const saveNote = (store) => store.saveReceipt(store.draftReceipt(sampleReceipt(TODAY)));
const totalOf = (store) => Object.values(store.spent(MONTH)).reduce((sum, cents) => sum + cents, 0);

test("a note and the Pix that paid it count once after the answer, in either order, and can be separated", () => {
  for (const [first, second, asked] of [[savePix, saveNote, "sample-receipt"], [saveNote, savePix, pixIdOf(PIX.id)]]) {
    const store = open();
    const [spent, count] = [totalOf(store), store.purchases().length];
    first(store);
    second(store);
    assert.equal(totalOf(store), spent + 2 * NOTE_CENTS);
    const undo = store.answerDuplicate(store.duplicateOf(asked), true);
    const joined = () => [totalOf(store) - spent, store.purchases().length - count, store.joinedTo("sample-receipt").map(({ id }) => id)];
    assert.deepEqual(joined(), [NOTE_CENTS, 1, [pixIdOf(PIX.id)]]);
    assert.equal(store.duplicateOf(asked), undefined);
    assert.ok(store.purchase(pixIdOf(PIX.id)));
    undo();
    assert.deepEqual(joined(), [2 * NOTE_CENTS, 2, []]);
    store.answerDuplicate(store.duplicateOf(asked), true);
    store.separate("sample-receipt");
    assert.deepEqual([...joined(), store.duplicateOf(asked)], [2 * NOTE_CENTS, 2, [], undefined]);
  }
});

test("a joined purchase reaches the other device sealed, explains one line of the bank, and is deleted whole", () => {
  const store = open();
  const spent = totalOf(store);
  savePix(store);
  saveNote(store);
  store.answerDuplicate(store.duplicateOf("sample-receipt"), true);
  assert.equal(totalOf(createStore(fromDocuments(store.documents()))), spent + NOTE_CENTS);
  store.saveStatement(statement(line("1", TODAY, -NOTE_CENTS, "Transferência enviada pelo Pix - MERCADO EXEMPLO")));
  assert.deepEqual([fromBank(store).length, totalOf(store)], [0, spent + NOTE_CENTS]);
  const undo = store.removePurchase("sample-receipt");
  assert.deepEqual([store.purchase("sample-receipt"), store.purchase(pixIdOf(PIX.id))], [undefined, undefined]);
  undo();
  assert.equal(totalOf(store), spent + NOTE_CENTS);
});

test("a Pix that paid a bill counts only in the bill, asked once the bill is paid, until the payment is taken back", () => {
  const store = open();
  const spent = totalOf(store);
  savePix(store, { store: "Companhia Exemplo", cents: 18740 });
  assert.equal(store.duplicates().length, 0);
  store.payBill("power", MONTH, TODAY);
  const [pair] = store.duplicates();
  assert.deepEqual(pair.records.map(({ kind, name }) => [kind, name]), [["purchase", "Companhia Exemplo"], ["bill", "Energia"]]);
  const undo = store.answerDuplicate(pair, true);
  assert.deepEqual([totalOf(store), store.duplicates().length, store.purchases().some(({ id }) => id === pixIdOf(PIX.id))], [spent, 0, false]);
  undo();
  assert.deepEqual([totalOf(store), store.duplicates().length], [spent + 18740, 1]);
  store.answerDuplicate(pair, true);
  store.saveStatement(statement(line("1", TODAY, -18740, "Transferência enviada pelo Pix - COMPANHIA EXEMPLO")));
  assert.deepEqual([totalOf(store), fromBank(store).length, store.bill("power").paid.length], [spent, 0, 1]);
  store.unpayBill("power", MONTH);
  assert.equal(totalOf(store), spent + 18740);
});

test("two Pix of one value, shop and day are two purchases", () => {
  const store = open();
  const other = { id: `${PIX.id.slice(0, -1)}6` };
  savePix(store);
  savePix(store, { payment: other });
  assert.equal(store.duplicateOf(pixIdOf(other.id)), undefined);
});

test("a Pix of another value or day is not asked about", () => {
  for (const more of [{ cents: NOTE_CENTS + 1 }, { date: "2026-12-20" }]) {
    const store = open();
    savePix(store, more);
    saveNote(store);
    assert.equal(store.duplicateOf("sample-receipt"), undefined);
  }
});

test("a bank slip offers every bill that goes on, the likeliest first, and changes the value of the chosen one", () => {
  const store = open();
  const offered = (slip) => nextPayments(store.bills(), slip, TODAY).map(({ bill, date }) => `${bill.name} ${date}`);
  assert.deepEqual(offered({ cents: 18745, date: "2027-01-10" }), ["Água 2027-01-10", "Aluguel 2027-01-05", "Academia 2027-01-15", "Internet 2026-12-31", "Energia 2026-12-30"]);
  assert.equal(offered({ cents: 9990, date: "2027-01-10" })[0], "Academia 2027-01-15");
  const undo = store.setBillCents("power", 18745);
  assert.equal(store.bill("power").cents, 18745);
  undo();
  assert.equal(store.bill("power").cents, 18740);
  store.endBill("power");
  assert.equal(offered({ cents: 18745, date: TODAY }).length, 4);
});

const OLD = `Descrição,Qtd. Comercial,Unid. Comercial,Valor Unit.,Valor do Desconto,Valor Líquido do Item,NomeEmitente,Ano,Mes,DataEmissao
"CAFE 500G, TORRADO",2.0,UN,10.5,1.0,20.0,LOJA EXEMPLO LTDA,2025,2,2025-02-12 19:55:24
OVOS 12UN,1.0,UN,9.9,0.0,9.9,LOJA EXEMPLO LTDA,2025,2,2025-02-12 19:55:24
OVOS 12UN,1.0,UN,9.9,0.0,9.9,LOJA EXEMPLO LTDA,2025,3,2025-03-01 10:00:00
`;
const OLD_WITH_CODE = `Cód. Produto,Descrição,Qtd. Comercial,Unid. Comercial,Valor Líquido do Item,Valor Unit.,Valor do Desconto,NomeEmitente,DataEmissao\r\n123,BANANA,1.25,KG,8.74,6.99,0.0,OUTRA LOJA,2025-03-09 11:26:55\r\n`;

test("the old extractor's files become purchases once, and leave the list, the cart and the stock alone", () => {
  const receipts = readHistory([OLD, OLD_WITH_CODE]);
  assert.deepEqual(receipts.map(({ totalCents, discountCents, items }) => [totalCents, discountCents, items.length]), [[2990, 100, 2], [990, 0, 1], [874, 0, 1]]);
  assert.deepEqual([receipts[0].items[0].name, receipts[2].items[0].code], ["CAFE 500G, TORRADO", "123"]);
  const store = open();
  store.tick("Ovos", true, TODAY);
  const [list, before] = [store.shoppingList(TODAY), store.purchases().length];
  const { count, undo } = store.saveHistory(receipts);
  assert.deepEqual([count, store.purchases().length], [3, before + 3]);
  assert.deepEqual(store.shoppingList(TODAY).map(({ name, ticked }) => [name, ticked]), list.map(({ name, ticked }) => [name, ticked]));
  assert.equal(names(store.stock(TODAY).home).includes("Banana"), false);
  assert.equal(store.saveHistory(readHistory([OLD])).count, 0);
  undo();
  assert.equal(store.purchases().length, before);
  for (const text of ["", "a,b\n1,2", OLD.replace("2.0,UN", "x,UN")]) assert.throws(() => readHistory([text]), { code: "not-invoice" });
});

test("spending above the average shows after three months, compared up to the same day", () => {
  const spend = (date, cents, category = "Comidas e lanches") => ({ id: date + category, store: "Loja", date, totalCents: cents, lines: [{ category, cents }] });
  const usual = [spend("2026-09-05", 6000), spend("2026-10-05", 8000), spend("2026-11-05", 7000), spend("2026-11-30", 90000)];
  const seen = (...purchases) => aboveAverage(purchases, "2026-12-17").map(({ category, cents, averageCents }) => [category, cents, averageCents]);
  assert.deepEqual(seen(...usual, spend("2026-12-10", 10700)), [["Comidas e lanches", 10700, 7000]]);
  assert.deepEqual(seen(...usual.slice(1), spend("2026-12-10", 10700)), [], "two months are not enough");
  assert.deepEqual(seen(...usual, spend("2026-12-10", 8900)), [], "a small difference");
  assert.deepEqual(seen(...usual, spend("2026-12-10", 50000, "Lazer")), [], "nothing to compare with");
  assert.deepEqual(seen(...usual, spend("2026-12-20", 50000)), [], "a later day");
});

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
  assert.deepEqual(lines.filter((line) => line.isNew).map(({ name, category }) => [name, category]), [["Lâmpada led 9w", "Casa"], ["Salgadinho assado", "Comidas e lanches"]]);
});

test("a product saved with the note's short words gets its full name, and what a person wrote stays", () => {
  const item = (code, name) => ({ name, code, quantity: 1, unit: "UN", unitPrice: 10, totalCents: 1000 });
  const old = [["PAPEL HIG MILI 20MT", "Papel hig mili 20mt", "Mercado"], ["AMENDOIM TORR C SAL", "Amendoim torr c sal", "Lazer"], ["ARROZ PARB CAMIL", "Arroz parb camil", "Mercado"], ["BISC RECH TRAKINAS", "Lanche da Lia", "Mercado"]];
  const store = open();
  const items = old.map(([raw], i) => item(`90${i}`, raw));
  store.saveReceipt(store.draftReceipt({ ...sampleReceipt(TODAY), payments: [], discountCents: 0, totalCents: 4000, items }));
  const { lines } = store.purchase("sample-receipt");
  lines.forEach((line, i) => store.changeLine("sample-receipt", i, { name: old[i][1], category: old[i][2] }));

  const again = createStore(fromDocuments(store.documents()));
  const shown = again.purchase("sample-receipt").lines.map(({ name, category }) => [name, category]);
  assert.deepEqual(shown, [["Papel higiênico Mili", "Higiene"], ["Amendoim torrado com sal", "Lazer"], ["Arroz parb camil", "Mercado"], ["Lanche da Lia", "Mercado"]]);
  for (const line of again.purchase("sample-receipt").lines) assert.equal(again.products().find(({ id }) => id === line.productId).name, line.name);
  assert.deepEqual(again.documents(), createStore(fromDocuments(again.documents())).documents(), "a second reading changes nothing");
});

test("a name a person typed is never rewritten, even when the note says the same", () => {
  const typed = [["Coca-Cola", "COCA COLA 2L"], ["Arroz 5kg", "ARROZ 5KG"], ["Pão de Queijo", "PAO DE QUEIJO"]];
  const products = typed.map(([name], i) => ({ id: `${i}`, name, category: "Mercado" }));
  const links = Object.fromEntries(typed.map(([, raw], i) => [`x ${i}`, { raw, productId: `${i}` }]));
  const house = createStore({ ...fromDocuments(new Map()), products, links });
  assert.deepEqual(fromDocuments(house.documents()).products.map(({ name }) => name), typed.map(([name]) => name));
});

test("saying whose an expense is keeps the answer that it is not another purchase", () => {
  const store = open();
  store.savePerson("", { name: "Ana" });
  store.saveExpense({ store: "Livraria Cultura", category: "Lazer", date: TODAY, cents: 5000 });
  store.saveStatement(statement(line("1", TODAY, -5000, "PADARIA AURORA")));
  const [row] = store.statement().rows;
  assert.equal(row.status, "ask");
  store.answer(decide(row, { status: "new" }));
  store.setOwner(fromBank(store)[0].id, store.people()[0].id);
  assert.deepEqual(store.statement().rows.map(({ status }) => status), ["new"]);
});

test("two products never end with one name", () => {
  const house = fromDocuments(new Map());
  const products = [{ id: "a", name: "Papel hig mili", category: "Higiene" }, { id: "b", name: "Papel hig mili 20mt", category: "Higiene" }];
  const links = { "x 1": { raw: "PAPEL HIG MILI", productId: "a" }, "x 2": { raw: "PAPEL HIG MILI 20MT", productId: "b" } };
  const names = createStore(fromDocuments(createStore({ ...house, products, links }).documents())).products().map(({ name }) => name);
  assert.deepEqual(names.sort(), ["Papel hig mili 20mt", "Papel higiênico Mili"]);
});

test("a count glued to the unit is left out, in a new note and in one already saved", () => {
  const store = open();
  const note = { ...sampleReceipt(TODAY), payments: [], discountCents: 0, totalCents: 4824, items: [
    { name: "CASTANHA GRANEL", code: "9001", quantity: 0.164, unit: "KG0001", unitPrice: 129.88, totalCents: 2130 },
    { name: "SUCO LUAR LATA", code: "9002", quantity: 6, unit: "UN0006", unitPrice: 4.49, totalCents: 2694 }
  ] };
  const linesOf = (from) => from.purchase("sample-receipt").lines.map(({ soldBy, amount, unit }) => [soldBy, amount, unit]);
  const right = [["KG", 164, "g"], ["UN", 6, "un"]];
  store.saveReceipt(store.draftReceipt(note));
  assert.deepEqual(linesOf(store), right);

  const documents = store.documents();
  const [path, saved] = [...documents].find(([, value]) => value.id === "sample-receipt");
  const wrong = [["KG0001", 0.164], ["UN0006", 6]];
  documents.set(path, { ...saved, lines: saved.lines.map((line, i) => ({ ...line, soldBy: wrong[i][0], amount: wrong[i][1], unit: "un" })) });
  assert.deepEqual(linesOf(createStore(fromDocuments(documents))), right);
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

const leftWith = (store, month = MONTH) => monthBalance({ bills: [], incomes: [], moves: store.moves(), spentCents: 0, month }).leftCents;
const openBox = (store, name, cents = 0) => {
  store.saveBox("", { name }, { cents, date: "2026-12-01" });
  return store.boxes().at(-1).id;
};

test("a box holds its starting value and its moves, and only what is put or taken changes the month's balance", () => {
  const store = open();
  const id = openBox(store, "Viagem", 240000);
  assert.equal(leftWith(store), 0);
  store.saveMove({ box: id, kind: "put", cents: 30000, date: "2026-12-05" });
  store.saveMove({ box: id, kind: "yield", cents: 1820, date: "2026-12-10" });
  const undo = store.saveMove({ box: id, kind: "take", cents: 15000, date: "2026-12-10" });
  assert.deepEqual([store.box(id).cents, store.box(id).yieldCents, leftWith(store), leftWith(store, "2027-01")], [256820, 1820, -15000, 0]);
  assert.deepEqual([store.box(id).moves.length, store.box(id).moves.at(-1).kind], [4, "start"]);
  undo();
  assert.deepEqual([store.box(id).cents, leftWith(store)], [271820, -30000]);
  const restore = store.removeBox(id);
  assert.deepEqual([store.boxes(), leftWith(store)], [[], -30000], "a past month stays as it was");
  restore();
  assert.equal(store.box(id).cents, 271820);
});

test("a move already saved is corrected in its place or removed, and undoing brings it back", () => {
  const store = open();
  const id = openBox(store, "Viagem", 10000);
  store.saveMove({ box: id, kind: "put", cents: 30000, date: "2026-12-05" });
  const [move, start] = store.box(id).moves;
  const undo = store.saveMove({ id: move.id, kind: "take", cents: 4000, date: "2026-12-06" });
  assert.deepEqual(store.box(id).moves[0], { id: move.id, box: id, kind: "take", cents: 4000, date: "2026-12-06" });
  assert.deepEqual([store.box(id).cents, leftWith(store)], [6000, 4000]);
  undo();
  assert.deepEqual([store.box(id).cents, leftWith(store)], [40000, -30000]);
  store.saveMove({ id: start.id, kind: "start", cents: 20000, date: start.date });
  assert.deepEqual([store.box(id).cents, leftWith(store)], [50000, -30000]);
  const restore = store.removeMove(move.id);
  assert.deepEqual([store.box(id).cents, store.box(id).moves.length, leftWith(store)], [20000, 1, 0]);
  restore();
  assert.equal(store.box(id).cents, 50000);
});

test("boxes and their moves reach the other device sealed, and two devices' moves add up", () => {
  const store = open();
  const id = openBox(store, "Presentes", 5000);
  assert.doesNotMatch(JSON.stringify([...store.documents()].filter(([path]) => !isSealed(path))), /Presentes/);
  const other = createStore(fromDocuments(store.documents()));
  store.saveMove({ box: id, kind: "put", cents: 1000, date: TODAY });
  other.saveMove({ box: id, kind: "put", cents: 200, date: TODAY });
  store.receive([...other.documents()].filter(([path]) => path.startsWith("moves/")));
  assert.equal(store.box(id).cents, 6200);
});

test("a goal adds up its boxes, a box serves one goal, and a goal without boxes keeps the typed value", () => {
  const store = open();
  const [first, second] = [openBox(store, "Azul", 10000), openBox(store, "Verde", 5000)];
  const saved = () => ["trip", "reserve"].map((id) => store.goal(id).savedCents);
  const link = (id, boxIds) => store.saveGoal(id, { name: "Meta" }, boxIds);
  link("trip", [first, second]);
  assert.deepEqual(saved(), [15000, 500000]);
  const undo = link("reserve", [second]);
  assert.deepEqual(saved(), [10000, 5000]);
  undo();
  assert.deepEqual(saved(), [15000, 500000]);
  link("trip", []);
  assert.deepEqual(saved(), [240000, 500000]);
  store.saveGoal("", { name: "Nova", savedCents: 0, targetCents: 90000, until: "2027-07" }, [first]);
  assert.equal(store.goals().at(-1).savedCents, 10000);
});

const invested = (id, date, cents) => line(id, date, cents, cents < 0 ? "Aplicação RDB" : "Resgate RDB");
const asked = (store) => store.statement().rows.filter(({ status }) => status === "ask");

test("the statement asks which box the money went to, counts the answer once, and does not ask again after none", () => {
  const store = open();
  const id = openBox(store, "Viagem", 10000);
  const file = statement(invested("1", "2026-12-05", -30000), invested("2", "2026-12-10", 5000), invested("3", "2026-12-01", -700));
  store.saveStatement(file);
  assert.deepEqual([asked(store).length, store.box(id).cents, leftWith(store)], [2, 10000, -25700], "the money left the month before anyone says which box, and the day the box was typed in is already in its value");
  const [put, take] = asked(store);
  const undo = store.answer(decide(put, put.candidates[0]));
  assert.deepEqual([store.box(id).cents, leftWith(store), asked(store).length], [40000, -25700, 1]);
  store.saveStatement(structuredClone(file));
  assert.equal(store.box(id).cents, 40000);
  store.answer(decide(take, { status: "transfer" }));
  assert.deepEqual([store.box(id).cents, asked(store).length], [40000, 0]);
  store.saveMove({ box: id, kind: "put", cents: 30000, date: "2026-12-06" });
  assert.equal(store.box(id).cents, 40000, "typed after the answer");
  store.removeBox(id);
  assert.equal(leftWith(store), -25700);
  undo();
  assert.equal(createStore(fromDocuments(store.documents())).statement().rows.length, 3);
});

test("a move the bank told changes its box or leaves the boxes, and the statement does not ask again", () => {
  const store = open();
  const [trip, gifts] = [openBox(store, "Viagem"), openBox(store, "Presentes")];
  store.saveBox("", { name: "Nova" }, { cents: 0, date: TODAY });
  store.saveStatement(statement(invested("1", "2026-12-05", -30000)));
  const [line] = asked(store);
  store.answer(decide(line, line.candidates[0]));
  const { id } = store.box(trip).moves[0];
  const held = () => [store.box(trip).cents, store.box(gifts).cents, leftWith(store), asked(store).length];
  assert.deepEqual([store.bankMove(id).box, store.bankMove(id).boxes.map(({ name }) => name)], [trip, ["Viagem", "Presentes"]], "a box typed in later is not offered");
  const undo = store.changeBox(id, gifts);
  assert.deepEqual(held(), [0, 30000, -30000, 0]);
  undo();
  assert.deepEqual(held(), [30000, 0, -30000, 0]);
  store.changeBox(id);
  assert.deepEqual(held(), [0, 0, -30000, 0], "in no box, but still set aside");
});

test("money invested in a house with no box leaves the month's balance", () => {
  const store = open();
  store.saveStatement(statement(invested("1", "2026-12-05", -400000), invested("2", "2026-12-20", 214007)));
  assert.deepEqual([leftWith(store), leftWith(store, "2027-01")], [-185993, 0]);
});

test("a move typed by hand explains one line of the bank, and a house with no box is not asked", () => {
  const store = open();
  store.saveStatement(statement(invested("1", "2026-12-05", -30000), invested("2", "2026-12-07", -30000), invested("3", "2026-12-08", 30000)));
  assert.equal(asked(store).length, 0);
  const id = openBox(store, "Viagem");
  store.saveMove({ box: id, kind: "put", cents: 30000, date: "2026-12-05" });
  assert.deepEqual(asked(store).map(({ entry }) => entry.id), ["2", "3"]);
  assert.equal(store.box(id).cents, 30000);
});

test("the CDI estimate grows each working day from the last known value, follows the moves, and restarts at a noted yield", () => {
  const days = { "2026-11-30": 5, "2026-12-01": 1, "2026-12-02": 1, "2026-12-04": 1, "2026-12-07": 1 };
  const box = (cdi, ...moves) => ({ cdi, since: "2026-12-01", moves: moves.map(([kind, cents, date]) => ({ kind, cents, date })) });
  const start = ["start", 100000, "2026-12-01"];
  const earned = (each, today = "2026-12-03") => estimateYield(each, days, today);
  assert.deepEqual([earned(box(100, start)), earned(box(50, start)), earned(box(undefined, start))], [2010, 1002, 0]);
  assert.equal(earned(box(100, start), "2026-12-01"), 0, "today's rate only counts tomorrow");
  assert.equal(earned(box(100, start, ["put", 100000, "2026-12-02"])), 1000 + 2010);
  assert.equal(earned(box(100, start, ["take", 100000, "2026-12-02"])), 1000 + 10);
  assert.equal(earned(box(100, start, ["put", 50000, "2026-12-03"])), 2010, "money put today has earned nothing");
  assert.equal(earned(box(100, start, ["yield", 2010, "2026-12-03"]), "2026-12-05"), 1020);
  assert.equal(earned({ cdi: 100, moves: [] }), 0);
});

const FOOD = { name: "Vale alimentação", cents: 60000, date: "2026-12-05", monthly: true };
const addVoucher = (store, fields = {}, balance = 41230) => {
  store.saveIncome("", { ...FOOD, ...fields }, TODAY, balance);
  return store.vouchers().at(-1).id;
};
const holds = (store, today = TODAY) => store.vouchers().map((voucher) => store.voucherCents(voucher, today));
const mealNote = (key, method, day = TODAY) => ({ ...sampleReceipt(TODAY), key, issuedAt: `${day}T10:00:00-03:00`, payments: [{ method, cents: 18000 }] });

test("a voucher stays out of the balance and of the statement, starts at the typed value and gains its value each month", () => {
  const store = open();
  const id = addVoucher(store);
  assert.deepEqual(holds(store), [41230]);
  assert.deepEqual([holds(store, "2027-01-04"), holds(store, "2027-01-05"), holds(store, "2027-02-28")], [[41230], [101230], [161230]]);
  assert.equal(monthBalance({ bills: [], incomes: store.incomes(), spentCents: 0, month: MONTH }).incomeCents, 650000);
  assert.deepEqual(store.statement(statement(line("1", "2026-12-05", 60000, "Pix recebido - VALE ALIMENTACAO"))).rows.map(({ record }) => record), [null]);
  store.saveIncome(id, { ...FOOD, cents: 80000 }, "2027-01-10", 101230);
  assert.deepEqual([holds(store, "2027-01-10"), holds(store, "2027-02-05")], [[101230], [181230]], "a new value leaves the past alone");
});

test("a voucher credited today or used today still shows the value typed today", () => {
  const store = open();
  store.saveReceipt(store.draftReceipt(mealNote("note", "Vale Alimentação")));
  addVoucher(store, { date: TODAY }, 50000);
  assert.deepEqual(holds(store), [50000]);
});

test("a note takes its value from the only voucher of its kind, and with two it waits for the choice", () => {
  const store = open();
  const first = addVoucher(store, {}, 50000);
  store.saveReceipt(store.draftReceipt(mealNote("note", "Vale Alimentação")));
  store.saveReceipt(store.draftReceipt(mealNote("lunch", "Vale Refeição")));
  assert.deepEqual([holds(store), store.vouchersFor(store.purchase("note")).length], [[32000], 1]);
  store.saveReceipt(store.draftReceipt(mealNote("late", "Vale Alimentação", "2026-12-20")));
  assert.deepEqual(holds(store), [32000], "a note from before the typed value was already in it");
  const second = addVoucher(store, { owner: "ana" }, 10000);
  store.saveReceipt(store.draftReceipt(mealNote("other", "Vale Alimentação")));
  assert.deepEqual(store.vouchersFor(store.purchase("other")).map(({ id }) => id), [first, second]);
  const before = holds(store);
  const undo = store.setVoucher("other", second);
  assert.deepEqual(holds(store), [before[0], before[1] - 18000]);
  undo();
  assert.deepEqual(holds(store), before);
});

test("an expense typed as paid with a voucher leaves the balance alone and comes off the voucher", () => {
  const store = open();
  const voucher = addVoucher(store, { name: "Vale refeição" }, 30000);
  const spent = () => balanceSpent(store.purchases(), MONTH, []);
  const before = spent();
  const id = store.saveExpense({ store: "Restaurante", category: "Comidas e lanches", date: TODAY, cents: 4500, voucher });
  assert.deepEqual(holds(store), [25500]);
  assert.deepEqual(spent(), { ...before, mealCents: before.mealCents + 4500 });
  store.setPayment(id, { cash: true })();
  assert.deepEqual([holds(store), store.takesPayment(id)], [[25500], true]);
  store.removeIncome(voucher);
  assert.deepEqual(spent(), { ...before, mealCents: before.mealCents + 4500 }, "it never came out of the account");
});

test("a purchase says whose it is when saved or later, and so does an expense from the statement", () => {
  const store = open();
  store.savePerson("", { name: "Ana" });
  const [{ id: ana }] = store.people();
  const typed = store.saveExpense({ store: "Feira", category: "Mercado", date: TODAY, cents: 4200, owner: ana });
  const pix = store.saveExpense({ store: "Loja", category: "Casa", date: TODAY, cents: 1000, payment: { id: "E1" }, owner: ana });
  store.saveReceipt({ ...store.draftReceipt({ ...sampleReceipt(TODAY), key: "note" }), owner: ana });
  assert.deepEqual([typed, pix, "note"].map((id) => store.purchase(id).owner), Array(3).fill(ana));
  const undo = store.setOwner(typed, undefined);
  assert.equal("owner" in store.purchase(typed), false);
  undo();
  assert.equal(store.purchase(typed).owner, ana);
  store.saveStatement(statement(line("1", TODAY, -7700, "Compra no débito - PADARIA")));
  const bank = store.purchases().find(({ id }) => id.startsWith("banco-"));
  const told = () => [store.purchase(bank.id).owner, store.purchase(bank.id).lines[0].category];
  store.changeLine(bank.id, 0, { category: "Lazer" });
  store.setOwner(bank.id, ana);
  assert.deepEqual(told(), [ana, "Lazer"], "the owner keeps the category");
  store.changeLine(bank.id, 0, { category: "Mercado" });
  assert.deepEqual(told(), [ana, "Mercado"], "the category keeps the owner");
  store.setOwner(bank.id, undefined);
  assert.deepEqual(told(), [undefined, "Mercado"]);
});

test("an item belongs to a person or to the house, sealed, and goes back to the house when the person is deleted", () => {
  const store = open();
  assert.equal(withOwner(store, store.income("salary"), "dia 5"), "dia 5");
  store.savePerson("", { name: "Ana" });
  const [{ id }] = store.people();
  assert.equal(withOwner(store, store.income("salary"), "dia 5"), "Da casa, dia 5");
  store.saveIncome("salary", { ...store.income("salary"), owner: id }, TODAY);
  assert.equal(withOwner(store, store.income("salary"), "dia 5"), "Ana, dia 5");
  assert.doesNotMatch(JSON.stringify([...store.documents()].filter(([path]) => !isSealed(path))), /Ana/);
  const undo = store.removePerson(id);
  assert.equal(withOwner(store, store.income("salary"), ""), "");
  undo();
  store.saveIncome("salary", { ...store.income("salary"), owner: undefined }, TODAY);
  assert.equal("owner" in store.income("salary"), false);
  const bill = { name: "Gás", day: 3, cents: 9000 };
  const { id: gas } = store.saveBill("", { ...bill, owner: id }, TODAY);
  assert.equal(store.bill(gas).owner, id);
  store.saveBill(gas, { ...bill, owner: undefined }, TODAY);
  assert.equal("owner" in store.bill(gas), false);
});

test("the report splits the month up to today by category and by person, and shows only months with data", () => {
  const purchase = (date, category, cents, owner) => ({ date, totalCents: cents, lines: [{ category, cents }], ...(owner && { owner }) });
  const report = spendingReport([purchase("2026-11-05", "Mercado", 1000), purchase("2026-12-03", "Casa", 50), purchase("2026-12-02", "Mercado", 300, "ana"), purchase("2026-12-11", "Casa", 900)], "2026-12-10");
  assert.deepEqual(report.totals, [{ month: "2026-11", cents: 1000 }, { month: "2026-12", cents: 1250 }]);
  assert.deepEqual(report.categories, [{ category: "Mercado", cents: 300 }, { category: "Casa", cents: 50 }]);
  assert.equal(report.byOwner.ana, 300);
  assert.equal(spendingReport([purchase("2025-01-01", "Casa", 1)], TODAY).totals.length, 6);
});

test("the blocks share the whole frame in proportion to what each category cost", () => {
  const frame = { width: 342, height: 380 };
  const twelve = [90000, 45000, 30000, 21000, 13000, 8000, 5000, 3000, 1200, 500, 90, 1];
  for (const values of [[700], [700, 1], [500, 500], twelve, Array(12).fill(100)]) {
    const total = values.reduce((all, cents) => all + cents, 0);
    const blocks = splitArea(values.map((cents) => ({ cents })), frame);
    assert.deepEqual(blocks.map(({ cents }) => cents), values);
    for (const { cents, x, y, width, height } of blocks) {
      assert.ok(Math.abs(width * height - cents / total * frame.width * frame.height) < 1e-6, `${cents} of ${total}`);
      assert.ok(x >= 0 && y >= 0 && x + width <= frame.width + 1e-9 && y + height <= frame.height + 1e-9, `${cents} leaves the frame`);
    }
    assert.ok(Math.abs(blocks.reduce((all, { width, height }) => all + width * height, 0) - frame.width * frame.height) < 1e-6);
    const apart = (a, b) => a.x + a.width <= b.x + 1e-9 || b.x + b.width <= a.x + 1e-9 || a.y + a.height <= b.y + 1e-9 || b.y + b.height <= a.y + 1e-9;
    assert.ok(blocks.every((a, i) => blocks.slice(i + 1).every((b) => apart(a, b))), "two blocks overlap");
  }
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
  assert.match(String(billForm(store.bill("power"), TODAY, store)), /data-unpay="power 2026-11"/);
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
  assert.deepEqual(["2026-12-29", "2026-12-28", "2026-12-01"].map((date) => onDay(date, TODAY)), ["hoje", "ontem", "em 1 de dezembro"]);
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
  Object.assign(snackOf(second), { name: "Esfiha", category: "Comidas e lanches" });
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
  store.changeLine("first", draft.lines.length - 1, { name: "Coxinha", category: "Comidas e lanches" });
  assert.deepEqual(snackLines(store), ["Pão", "Coxinha"]);
});

test("keeps the new categories out of the stock", () => {
  assert.deepEqual(["Saúde", "Transporte", "Educação", "Lazer", "Roupas", "Pets"].filter((name) => STOCKED.has(name)), []);
});

test("guesses the category from the clean name", () => {
  assert.deepEqual(["Detergente maçã", "Papel higiênico", "Lâmpada led", "Refrigerante", "Panqueca", "Feijão"].map((name) => guessCategory(name)),
    ["Limpeza", "Higiene", "Casa", "Comidas e lanches", "Mercado", "Mercado"]);
});

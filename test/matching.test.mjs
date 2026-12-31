import assert from "node:assert/strict";
import { test } from "node:test";
import { addDays } from "../src/format.js";
import {
  ACCOUNT_LATE_DAYS, BILL_DAYS, CARD_LATE_DAYS, compareNames, decide, decideDuplicate, EARLY_DAYS, INCOME_DAYS, INSTALLMENT_DRIFT_DAYS, MIN_ACCOUNT_DIGITS,
  NAME_FLOOR, NEAR_DAYS, NEAR_SHARE, ONLINE_EARLY_DAYS, readInstallment, reconcile, REFUND_DAYS, ROUND_CENTS
} from "../src/matching.js";

const DAY = "2026-12-10";
const ONLINE_KEY = `35261212345678000190${"55"}${"0".repeat(22)}`;
let ids = 0;
const line = (date, cents, text, id = `fit-${ids++}`) => ({ id, date, cents, kind: cents < 0 ? "debit" : "credit", type: "", text });
const checking = (...entries) => ({ kind: "checking", bank: "0260", number: "1234567", entries });
const other = (...entries) => ({ kind: "checking", bank: "0341", number: "7654321", entries });
const card = (...entries) => ({ kind: "card", bank: "0260", number: "card-1", entries });
const note = (id, store, date, totalCents) => ({ id, store, date, totalCents, lines: [{ link: "12345678:1", category: "Mercado", cents: totalCents }] });
const typed = (id, store, date, totalCents, category = "Comidas e lanches") => ({ id, store, date, totalCents, lines: [{ category, cents: totalCents }] });
const bill = (id, name, on, cents) => ({ id, name, day: 10, cents, from: "2026-01", ended: false, paid: [{ month: on.slice(0, 7), cents, on }] });
const income = (id, name, date, cents, monthly = false) => ({ id, name, date, cents, monthly });
const run = (accounts, rest = {}) => reconcile({ accounts: [accounts].flat(), ...rest });
const short = ({ status, reason, record }) => [status, reason ?? record?.id].filter(Boolean).join(" ");
const outcome = (accounts, rest) => run(accounts, rest).rows.map(short);
const options = (row) => row.candidates.map(({ status, record, entry }) => `${status} ${record?.id ?? entry?.text ?? ""}`.trim());

test("a note and a line of equal value and near date become one expense", () => {
  assert.deepEqual(outcome(checking(line(DAY, -18990, "COMPRA CARTAO DEB MERCADO CENTRAL SP")), { purchases: [note("n", "Mercado Central Ltda", DAY, 18990)] }), ["matched n"]);
});

test("an expense nothing explains is new, and a credit nothing explains is an income", () => {
  assert.deepEqual(outcome(checking(line(DAY, -1990, "COMPRA DEB POSTO SHELL"), line(DAY, 5000, "PIX RECEBIDO JOAO SILVA")), { purchases: [note("n", "Mercado", DAY, 1991)] }), ["new", "income"]);
});

test("the date window ends where the bank or the card stops posting late", () => {
  const at = (account, days) => outcome(account(line(addDays(DAY, days), -18990, "MERCADO CENTRAL")), { purchases: [note("n", "Mercado Central", DAY, 18990)] })[0];
  assert.deepEqual([-EARLY_DAYS - 1, -EARLY_DAYS, ACCOUNT_LATE_DAYS, ACCOUNT_LATE_DAYS + 1].map((days) => at(checking, days)), ["new", "matched n", "matched n", "new"]);
  assert.deepEqual([CARD_LATE_DAYS, CARD_LATE_DAYS + 1].map((days) => at(card, days)), ["matched n", "new"]);
});

test("an online note may come days after the charge", () => {
  const at = (days) => outcome(card(line(addDays(DAY, -days), -18990, "LOJA AURORA")), { purchases: [note(ONLINE_KEY, "Aurora", DAY, 18990)] })[0];
  assert.deepEqual([ONLINE_EARLY_DAYS, ONLINE_EARLY_DAYS + 1].map(at), [`matched ${ONLINE_KEY}`, "new"]);
});

test("a name that does not agree needs a nearer date, and a round value asks", () => {
  const at = (days, cents) => outcome(card(line(addDays(DAY, days), -cents, "POSTO SHELL")), { purchases: [note("n", "Padaria Aurora", DAY, cents)] })[0];
  assert.equal(at(NEAR_DAYS, 18990), "matched n");
  assert.equal(at(NEAR_DAYS + 1, 18990), "ask far-date");
  assert.equal(at(0, ROUND_CENTS * 10), "ask names-differ");
  assert.equal(at(0, ROUND_CENTS * 10 + 1), "matched n");
});

test("a typed expense without a store matches by value and day only", () => {
  const at = (days) => outcome(card(line(addDays(DAY, days), -4500, "PADARIA AURORA")), { purchases: [typed("t", "Comidas e lanches", DAY, 4500)] })[0];
  assert.deepEqual([NEAR_DAYS, NEAR_DAYS + 1].map(at), ["matched t", "ask far-date"]);
});

test("store names survive accents, truncation and the payment company's prefix", () => {
  const same = [
    ["Padaria Pão Quente", "PADARIA PAO QUEN"], ["Supermercados BH", "SUPERMERCADOSBH CENTRO"], ["José da Silva", "PAG*JoseDaSilva"], ["Restaurante Bom Sabor Ltda", "MP *RESTAURANTEBOMSAB"],
    ["Auto Posto Três Irmãos", "POSTO TRES IRMAOS SAO P"], ["Padaria", "PADARIA AURORA"], ["C&A Modas", "C&A MODAS SA"], ["Luz", "CONTA DE LUZ"]
  ];
  const different = [["Drogaria São João", "DROGARIA SAO PAULO"], ["Padaria Aurora", "PADARIA CENTRAL"], ["Santa Maria", "SANTA CLARA"], ["Água", "PARAGUAIA MODAS"]];
  assert.deepEqual(same.filter(([a, b]) => compareNames(a, b) !== "agrees"), []);
  assert.deepEqual(different.filter(([a, b]) => compareNames(a, b) !== "differs"), []);
  assert.deepEqual(["PIX ENVIADO", "COMPRA NO DEBITO 12/10"].map((text) => compareNames("Padaria", text)), ["unknown", "unknown"]);
});

test("the name floor sits at three shared letters in five", () => {
  assert.equal(NAME_FLOOR, 0.6);
  assert.equal(compareNames("abcdef ghij", "abcdef wxyz"), "agrees");
  assert.equal(compareNames("abcd efg", "abcd vwx"), "differs");
});

test("a cut word counts from four letters, and a word inside another from five", () => {
  assert.deepEqual([compareNames("Farmabem", "FARM"), compareNames("Farmabem", "FAR")], ["agrees", "differs"]);
  assert.deepEqual([compareNames("Silva", "JOSESILVA"), compareNames("Lima", "JOSELIMA")], ["agrees", "differs"]);
});

test("equal values on near days pair by store, not by the order of the lines", () => {
  const purchases = [note("bakery", "Padaria Aurora", DAY, 2590), note("fuel", "Posto Shell", DAY, 2590)];
  assert.deepEqual(outcome(checking(line(DAY, -2590, "POSTO SHELL"), line(DAY, -2590, "PADARIA AURORA")), { purchases }), ["matched fuel", "matched bakery"]);
});

test("the pairs are the best for all lines together, not the best for the first one", () => {
  const purchases = [note("first", "Padaria Aurora", "2026-12-08", 1290), note("second", "Padaria Aurora", "2026-12-10", 1290)];
  const lines = [line("2026-12-10", -1290, "PADARIA AURORA"), line("2026-12-12", -1290, "PADARIA AURORA")];
  assert.deepEqual(outcome(checking(...lines), { purchases }), ["matched first", "matched second"]);
});

test("one note and two lines of the same store leave the second line as an expense", () => {
  const lines = [line(DAY, -890, "CAFE AURORA"), line(addDays(DAY, 1), -890, "CAFE AURORA")];
  assert.deepEqual(outcome(checking(...lines), { purchases: [note("n", "Café Aurora", DAY, 890)] }), ["matched n", "new"]);
});

test("one record that two stores could explain asks on both lines, and one answer settles both", () => {
  const accounts = [card(line(DAY, -4590, "LOJA ALFA"), line(DAY, -4590, "LOJA BETA"))];
  const purchases = [typed("t", "Comidas e lanches", DAY, 4590)];
  const { rows } = run(accounts, { purchases });
  assert.deepEqual(rows.map(short), ["ask several-lines", "ask several-lines"]);
  assert.deepEqual(options(rows[1]), ["matched t"]);
  assert.deepEqual(outcome(accounts, { purchases, decisions: [decide(rows[1], rows[1].candidates[0])] }), ["new", "matched t"]);
  assert.deepEqual(outcome(accounts, { purchases, decisions: [decide(rows[1], { status: "new" })] }), ["matched t", "new"]);
});

test("one line that two records could explain asks, nearest date first", () => {
  const purchases = [typed("far", "Comidas e lanches", addDays(DAY, -1), 4590), typed("near", "Casa", DAY, 4590, "Casa")];
  const [row] = run(card(line(DAY, -4590, "LOJA ALFA")), { purchases }).rows;
  assert.equal(short(row), "ask several-records");
  assert.deepEqual(options(row), ["matched near", "matched far"]);
});

test("a stranger never takes the record from the line whose name agrees", () => {
  const purchases = [typed("bakery", "Padaria Aurora", DAY, 3390), typed("fuel", "Posto Shell", addDays(DAY, -3), 3390)];
  const lines = [line(DAY, -3390, "PADARIA AURORA"), line(addDays(DAY, 1), -3390, "LIVRARIA CULTURA")];
  assert.deepEqual(outcome(checking(...lines), { purchases }), ["matched bakery", "new"]);
});

test("an installment is read from the text, and a date is not an installment", () => {
  const read = (text, kind = "card") => { const found = readInstallment(text, kind, DAY); return found && `${found.number}/${found.count}`; };
  assert.deepEqual(["LOJA PARC 02/10", "Loja - Parcela 2/10", "LOJA PARCELA 2 DE 10", "LOJA 2/10", "LOJA PARC02/10"].map((text) => read(text)), Array(5).fill("2/10"));
  assert.deepEqual(["LOJA 09/12", "LOJA 10/2", "LOJA 1/1", "LOJA 01/02/2026", "LOJA"].map((text) => read(text)), Array(5).fill(null));
  assert.equal(read("COMPRA 02/10 LOJA", "checking"), null);
  assert.deepEqual([read("LOJA 03/12"), read("LOJA 02/12")], [null, "2/12"]);
});

test("every installment of a purchase points to the note with the full value", () => {
  const purchases = [note("tv", "Loja Aurora", "2026-10-10", 100000)];
  const lines = [line("2026-10-12", -33334, "LOJA AURORA PARC 01/03"), line("2026-11-12", -33333, "LOJA AURORA PARC 02/03"), line("2026-12-12", -33333, "LOJA AURORA PARC 03/03")];
  const { rows } = run(card(...lines), { purchases });
  assert.deepEqual(rows.map(short), ["matched tv", "matched tv", "matched tv"]);
  assert.deepEqual(rows.map(({ installment }) => installment.number), [1, 2, 3]);
  assert.deepEqual(outcome(card(lines[2]), { purchases }), ["matched tv"]);
  assert.deepEqual(outcome(card(line("2026-12-12", -33331, "OUTRA PARC 03/03")), { purchases }), ["new"]);
});

test("a bank that keeps the purchase date on every installment still matches", () => {
  const lines = [1, 2, 3].map((number) => line("2026-10-11", -5000, `LOJA AURORA ${number}/3`));
  assert.deepEqual(outcome(card(...lines), { purchases: [note("n", "Aurora", "2026-10-10", 15000)] }), ["matched n", "matched n", "matched n"]);
});

test("an installment may drift half a month and no more", () => {
  const at = (days) => outcome(card(line(addDays("2026-11-10", days), -5000, "LOJA AURORA 2/3")), { purchases: [note("n", "Aurora", "2026-10-10", 15000)] })[0];
  assert.deepEqual([INSTALLMENT_DRIFT_DAYS, INSTALLMENT_DRIFT_DAYS + 1].map(at), ["matched n", "new"]);
});

test("two equal purchases in installments keep one note each", () => {
  const purchases = [note("a", "Loja Aurora", "2026-10-10", 30000), note("b", "Loja Aurora", "2026-10-10", 30000)];
  const lines = ["2026-10-10", "2026-11-10"].flatMap((date, i) => [1, 2].map(() => line(date, -10000, `LOJA AURORA PARC ${i + 1}/3`)));
  const found = outcome(card(...lines), { purchases });
  assert.deepEqual([...found].sort(), ["matched a", "matched a", "matched b", "matched b"]);
});

test("the answer about one installment holds for the next ones, even without the first file", () => {
  const purchases = [note("n", "Comercial XYZ", "2026-10-10", 30000)];
  const [row] = run(card(line("2026-11-14", -10000, "MARKET ALFA 2/3")), { purchases }).rows;
  assert.equal(short(row), "ask far-date");
  const next = card(line("2026-12-14", -10000, "MARKET ALFA 3/3"));
  assert.deepEqual(outcome(next, { purchases, decisions: [decide(row, row.candidates[0])] }), ["matched n"]);
  assert.deepEqual(outcome(next, { purchases, decisions: [decide(row, { status: "new" })] }), ["new"]);
});

test("a transfer between the house's accounts is seen from both sides", () => {
  const pair = (out, back, people) => outcome([checking(line(DAY, -50000, out)), other(line(DAY, 50000, back))], { people });
  assert.deepEqual(pair("PIX ENVIADO ANA SOUZA", "PIX RECEBIDO ANA SOUZA"), ["transfer", "transfer"]);
  assert.deepEqual(pair("PIX ENVIADO LEO SOUZA", "PIX RECEBIDO", ["Leo Souza"]), ["transfer", "transfer"]);
  assert.deepEqual(pair("PIX ENVIADO ANA SOUZA", "PIX RECEBIDO LEO LIMA", ["Leo", "Ana"]), ["transfer", "transfer"]);
  assert.deepEqual(pair("PIX ENVIADO ANA SOUZA", "PIX RECEBIDO RUI LIMA", ["Leo", "Ana"]), ["ask maybe-transfer", "ask maybe-transfer"], "one first name proves nothing");
  assert.deepEqual(pair("TED Conta: 765432-1", "TED RECEBIDA"), ["transfer", "transfer"]);
  assert.deepEqual(pair("TRANSF ENTRE CONTAS", "TRANSF ENTRE CONTAS"), ["transfer", "transfer"]);
});

test("with one file only, a transfer that starts with the name of someone of the house asks", () => {
  const alone = (cents, text, more = {}) => outcome(checking(line(DAY, cents, text)), { people: ["Ana", "Davi"], ...more });
  assert.deepEqual(alone(-15000, "Pix enviado - DAVI LIMA"), ["ask maybe-transfer"]);
  assert.deepEqual(alone(300000, "Pix recebido - ANA SOUZA"), ["ask maybe-transfer"]);
  assert.deepEqual(alone(-15000, "Pix enviado - LEO DAVI LIMA"), ["new"]);
  assert.deepEqual(alone(-15000, "Pix enviado - DAVI LIMA", { people: [] }), ["new"]);
  assert.deepEqual(alone(-15000, "COMPRA DEB ANA MODAS"), ["new"]);
  assert.deepEqual(alone(-15000, "Pix enviado - ANA BURGUER LTDA"), ["new"]);
  const friend = checking(line(DAY, -9000, "Pix enviado - ANA PAULA REIS"), line(addDays(DAY, 9), -9000, "Pix enviado - ANA PAULA REIS"));
  const first = decide(run(friend, { people: ["Ana"] }).rows[0], { status: "new" });
  assert.deepEqual(outcome(friend, { people: ["Ana"], decisions: [first] }), ["new", "new"], "a full name is asked once");
  const accounts = checking(line(DAY, -15000, "Pix enviado - DAVI LIMA"));
  const [row] = run(accounts, { people: ["Davi"] }).rows;
  assert.deepEqual(alone(-15000, "Pix enviado - DAVI LIMA", { decisions: [decide(row, { status: "new" })] }), ["new"]);
  assert.deepEqual(alone(-15000, "Pix enviado - DAVI LIMA", { decisions: [decide(row, row.candidates[0])] }), ["transfer"]);
});

test("paying a friend while another person is paid the same value asks instead of vanishing", () => {
  const accounts = [checking(line(DAY, -20000, "PIX ENVIADO LEO SOUZA")), other(line(DAY, 20000, "PIX RECEBIDO ANA SOUZA"))];
  const { rows } = run(accounts);
  assert.deepEqual(rows.map(short), ["ask maybe-transfer", "ask maybe-transfer"]);
  assert.deepEqual(outcome(accounts, { decisions: [decide(rows[0], { status: "new" })] }), ["new", "income"]);
  assert.deepEqual(outcome(accounts, { decisions: [decide(rows[1], rows[1].candidates[0])] }), ["transfer", "transfer"]);
  assert.deepEqual(outcome([checking(line(DAY, -20000, "PIX ENVIADO")), other(line(DAY, 20000, "PIX RECEBIDO"))]), ["ask maybe-transfer", "ask maybe-transfer"]);
});

test("a transfer lands within the bank's delay, and the account number needs five digits", () => {
  const at = (days) => outcome([checking(line(DAY, -50000, "TED ANA SOUZA")), other(line(addDays(DAY, days), 50000, "TED ANA SOUZA"))]);
  assert.deepEqual([ACCOUNT_LATE_DAYS, ACCOUNT_LATE_DAYS + 1].map(at), [["transfer", "transfer"], ["new", "income"]]);
  const numbered = (number) => outcome([checking(line(DAY, -50000, `PIX ENVIADO ${number}`)), { ...other(line(DAY, 50000, "PIX RECEBIDO")), number }])[0];
  assert.deepEqual([MIN_ACCOUNT_DIGITS, MIN_ACCOUNT_DIGITS - 1].map((size) => numbered("98765".slice(0, size))), ["transfer", "ask maybe-transfer"]);
});

test("a purchase and a deposit of equal value are not a transfer", () => {
  assert.deepEqual(outcome([checking(line(DAY, -50000, "COMPRA DEB LOJA AURORA")), other(line(DAY, 50000, "PIX RECEBIDO"))]), ["new", "income"]);
});

test("money put aside and taken back is a transfer, and its yield is an income", () => {
  assert.deepEqual(outcome(checking(line(DAY, -50000, "Aplicação RDB"), line(DAY, 30000, "Resgate RDB"), line(DAY, 120, "RENDIMENTO POUPANCA"))), ["transfer", "transfer", "income"]);
});

test("a card bill payment is not an expense in checking nor an income on the card", () => {
  const { rows } = run([checking(line(DAY, -234567, "Pagamento de fatura")), card(line(addDays(DAY, 1), 234567, "Pagamento recebido"))]);
  assert.deepEqual(rows.map(short), ["card-payment", "card-payment"]);
  assert.deepEqual(rows.map(({ counterpart }) => counterpart), [rows[1].key, rows[0].key]);
  assert.deepEqual(outcome(checking(line(DAY, -234567, "PAGTO CARTAO VISA"))), ["card-payment"]);
  assert.deepEqual(outcome([checking(line(DAY, -234567, "PAGAMENTO BOLETO NU PAGAMENTOS SA")), card(line(DAY, 234567, "Pagamento recebido"))]), ["card-payment", "card-payment"]);
});

test("a phone bill is an expense, and an unclear line equal to the card payment asks", () => {
  assert.deepEqual(outcome(checking(line(DAY, -8990, "PAGAMENTO FATURA VIVO"))), ["new"]);
  assert.deepEqual(outcome(checking(line(DAY, -8990, "PAGAMENTO FATURA VIVO")), { bills: [bill("phone", "Vivo", DAY, 8990)] }), ["matched phone"]);
  assert.deepEqual(outcome(checking(line(DAY, -8990, "PAGTO FATURA CARTAO RIACHUELO"))), ["ask maybe-card-payment"]);
  assert.deepEqual(outcome([checking(line(DAY, -50000, "PIX ENVIADO LEO SOUZA")), card(line(DAY, 50000, "Pagamento recebido"))]), ["ask maybe-card-payment", "card-payment"]);
});

test("a card tracked as a bill comes with the payment, so the house can leave it out", () => {
  const [row] = run(checking(line(DAY, -234567, "Pagamento de fatura")), { bills: [bill("card", "Cartão Nubank", DAY, 234567)] }).rows;
  assert.equal(short(row), "card-payment card");
});

test("a refund points to the purchase it cancels", () => {
  const at = (days) => run(card(line(DAY, -15990, "LOJA AURORA"), line(addDays(DAY, days), 15990, "ESTORNO LOJA AURORA"))).rows;
  const rows = at(REFUND_DAYS);
  assert.deepEqual(rows.map(short), ["new", "refund"]);
  assert.deepEqual([rows[1].counterpart, rows[0].refundedBy], [rows[0].key, rows[1].key]);
  assert.equal(at(REFUND_DAYS + 1)[1].counterpart, null);
  assert.equal(at(-1)[1].counterpart, null);
});

test("a refunded purchase keeps its note, and a refund of installments has the full value", () => {
  const entries = [line(DAY, -5000, "LOJA AURORA PARC 1/3"), line(addDays(DAY, 9), 15000, "ESTORNO LOJA AURORA")];
  const { rows } = run(card(...entries), { purchases: [note("n", "Loja Aurora", DAY, 15000)] });
  assert.deepEqual(rows.map(short), ["matched n", "refund"]);
  assert.equal(rows[0].refundedBy, rows[1].key);
});

test("a card credit without a reason asks, unless the same store charged the same value", () => {
  assert.deepEqual(outcome(card(line(DAY, -15990, "LOJA AURORA"), line(addDays(DAY, 5), 15990, "LOJA AURORA"))), ["new", "refund"]);
  assert.deepEqual(outcome(card(line(DAY, -15990, "LOJA AURORA"), line(addDays(DAY, 5), 15990, "CREDITO DIVERSO"))), ["new", "ask unknown-credit"]);
  assert.deepEqual(outcome(card(line(DAY, 1500, "BONUS"))), ["ask unknown-credit"]);
});

test("money that comes back from the person who was paid asks", () => {
  assert.deepEqual(outcome(checking(line(DAY, -5000, "PIX ENVIADO LEO SOUZA"), line(addDays(DAY, 2), 5000, "PIX RECEBIDO LEO SOUZA"))), ["new", "ask maybe-refund"]);
});

test("money the house gives back asks, with what it had received", () => {
  const { rows } = run(checking(line(DAY, 5000, "PIX RECEBIDO RUI LIMA"), line(addDays(DAY, 1), -5000, "PIX DEVOLVIDO")));
  assert.deepEqual(rows.map(short), ["income", "ask maybe-refund"]);
  assert.deepEqual(options(rows[1]), ["refund PIX RECEBIDO RUI LIMA"]);
});

test("a paid bill matches near the day it was marked, on both sides", () => {
  const at = (days) => outcome(checking(line(addDays(DAY, days), -18743, "CONTA DE LUZ")), { bills: [bill("power", "Luz", DAY, 18743)] })[0];
  assert.deepEqual([-BILL_DAYS - 1, -BILL_DAYS, BILL_DAYS, BILL_DAYS + 1].map(at), ["new", "matched power", "matched power", "new"]);
});

test("a close value asks when the name agrees or a boleto may be the bill", () => {
  const at = (cents, text) => outcome(checking(line(DAY, -cents, text)), { bills: [bill("power", "Luz", DAY, 8000)] })[0];
  const edge = Math.round(8000 / (1 - NEAR_SHARE));
  assert.deepEqual([at(edge, "CONTA DE LUZ"), at(edge + 1, "CONTA DE LUZ")], ["ask value-differs", "new"]);
  assert.deepEqual([at(8743, "PAGAMENTO DE BOLETO ENEL"), at(8743, "COMPRA DEB ENEL")], ["ask value-differs", "new"]);
  assert.deepEqual(outcome(card(line(DAY, -11000, "RESTAURANTE AURORA")), { purchases: [note("n", "Restaurante Aurora", DAY, 10000)] }), ["ask value-differs"]);
});

test("a repeated bill asks once, then keeps the bank text the person confirmed", () => {
  const rent = { ...bill("rent", "Aluguel", DAY, 150000), paid: ["2026-11", "2026-12"].map((month) => ({ month, cents: 150000, on: `${month}-10` })) };
  const [first] = run(checking(line("2026-11-10", -150000, "PIX ENVIADO LEO SOUZA")), { bills: [rent] }).rows;
  assert.equal(short(first), "ask names-differ");
  const december = (text) => outcome(checking(line(DAY, -150000, text)), { bills: [rent], decisions: [decide(first, first.candidates[0])] })[0];
  assert.deepEqual([december("PIX ENVIADO LEO SOUZA"), december("PIX ENVIADO RUI LIMA")], ["matched rent", "ask names-differ"]);
});

test("a monthly income matches each month within the payday window", () => {
  const at = (days) => run(checking(line(addDays("2026-12-05", days), 650000, "SALARIO EMPRESA X")), { incomes: [income("pay", "Salário", "2026-09-05", 650000, true)] }).rows[0].record?.month;
  assert.deepEqual([-INCOME_DAYS - 1, -INCOME_DAYS, INCOME_DAYS, INCOME_DAYS + 1].map(at), [undefined, "2026-12", "2026-12", undefined]);
});

test("a note, a typed expense, a receipt and a paid bill of one purchase ask to become one", () => {
  const purchases = [typed("typed", "Mercado", DAY, 18990, "Mercado"), note("note", "Mercado Central", DAY, 18990), typed("pix", "Mercado Central Ltda", DAY, 18990)];
  const accounts = checking(line(DAY, -18990, "PIX ENVIADO MERCADO CENTRAL"));
  const { rows, duplicates } = run(accounts, { purchases });
  assert.equal(rows[0].status, "matched");
  assert.equal(duplicates.length, 2);
  const again = run(accounts, { purchases, decisions: duplicates.map((pair) => decideDuplicate(pair, true)) });
  assert.deepEqual([again.rows.map(short), again.rows[0].record.same.sort(), again.duplicates], [["matched note"], ["purchase:pix", "purchase:typed"], []]);
  assert.deepEqual(run(accounts, { purchases, decisions: duplicates.map((pair) => decideDuplicate(pair, false)) }).duplicates.length, 0);
});

test("two records of one purchase are asked without a statement, and two real purchases are not", () => {
  const pairs = (purchases, rest) => run([], { purchases, ...rest }).duplicates.length;
  assert.equal(pairs([note("n", "Mercado Central", DAY, 18990), typed("t", "Mercado", addDays(DAY, 1), 18990)]), 1);
  assert.equal(pairs([typed("t", "Luz", DAY, 18743)], { bills: [bill("power", "Luz", addDays(DAY, 5), 18743)] }), 1);
  assert.equal(pairs([note("a", "Padaria", DAY, 890), note("b", "Padaria", DAY, 890)]), 0);
  assert.equal(pairs([typed("a", "Padaria", DAY, 890), typed("b", "Padaria", addDays(DAY, 1), 890)]), 0);
  assert.equal(pairs([note("n", "Mercado Central", DAY, 18990), typed("t", "Mercado", addDays(DAY, ACCOUNT_LATE_DAYS + 1), 18990)]), 0);
});

test("two records that each have their own line are two purchases", () => {
  const purchases = [note("n", "Padaria Aurora", DAY, 890), typed("t", "Padaria", DAY, 890)];
  const { rows, duplicates } = run(checking(line(DAY, -890, "PADARIA AURORA"), line(DAY, -890, "PADARIA AURORA")), { purchases });
  assert.deepEqual([rows.map(({ status }) => status), duplicates.length], [["matched", "matched"], 0]);
});

test("the same or an overlapping file adds no line, even when the bank changes the ids", () => {
  const day = (number) => `2026-12-${String(number).padStart(2, "0")}`;
  const file = (prefix, from, to) => checking(...Array.from({ length: to - from + 1 }, (_, i) => [1, 2].map((copy) => line(day(from + i), -500, "PASSAGEM", `${prefix}${from + i}-${copy}`))).flat());
  assert.equal(run([file("a", 1, 10), file("a", 1, 10)]).rows.length, 20);
  assert.equal(run([file("a", 1, 10), file("b", 1, 10)]).rows.length, 20);
  assert.equal(run([file("a", 1, 10), file("b", 5, 15)]).rows.length, 30);
});

test("files that touch on one day keep equal purchases with different ids", () => {
  const files = [checking(line("2026-12-01", -100, "X", "1"), line(DAY, -890, "CAFE", "2")), checking(line(DAY, -890, "CAFE", "3"), line("2026-12-20", -100, "Y", "4"))];
  assert.equal(run(files).rows.length, 4);
  files[1].entries[0].id = "2";
  assert.equal(run(files).rows.length, 3);
});

test("an id a bank repeats for another entry does not hide it", () => {
  assert.equal(run([checking(line("2026-11-05", -5590, "NETFLIX", "1")), checking(line("2026-12-05", -5590, "NETFLIX", "1"))]).rows.length, 2);
});

test("an answer survives another import, a new id or a new text", () => {
  const purchases = [note("n", "Padaria Aurora", DAY, 5000)];
  const entry = line(DAY, -5000, "POSTO SHELL", "one");
  const [row] = run(checking(entry), { purchases }).rows;
  const later = line("2026-12-20", -700, "CAFE");
  for (const [choice, expected] of [[row.candidates[0], "matched n"], [{ status: "new" }, "new"]]) {
    const decisions = [JSON.parse(JSON.stringify(decide(row, choice)))];
    assert.equal(outcome([checking(entry), checking(entry, later)], { purchases, decisions })[0], expected);
    assert.equal(outcome(checking({ ...entry, id: "two" }, later), { purchases, decisions })[0], expected);
    assert.equal(outcome(checking({ ...entry, text: "POSTO SHELL SAO PAULO" }, later), { purchases, decisions })[0], expected);
  }
});

test("a new note reopens a line answered as new, and a deleted one frees its line", () => {
  const purchases = [note("n", "Padaria Aurora", DAY, 5000)];
  const accounts = checking(line(DAY, -5000, "POSTO SHELL"));
  const [row] = run(accounts, { purchases }).rows;
  const isNew = [decide(row, { status: "new" })];
  assert.deepEqual(outcome(accounts, { purchases: [...purchases, note("late", "Posto Shell", DAY, 5000)], decisions: isNew }), ["matched late"]);
  assert.deepEqual(outcome(accounts, { decisions: [decide(row, row.candidates[0])] }), ["new"]);
});

test("the last answer wins", () => {
  const purchases = [note("n", "Padaria Aurora", DAY, 5000)];
  const accounts = checking(line(DAY, -5000, "POSTO SHELL"));
  const [row] = run(accounts, { purchases }).rows;
  assert.deepEqual(outcome(accounts, { purchases, decisions: [decide(row, { status: "new" }), decide(row, row.candidates[0])] }), ["matched n"]);
});

test("the input stays as it came, and the order of the lines does not change the answer", () => {
  const purchases = Array.from({ length: 30 }, (_, i) => note(`n${i}`, "Metrô", addDays(DAY, i % 10), 500));
  const lines = purchases.map(({ date }) => line(addDays(date, 1), -500, "METRO SP"));
  const input = structuredClone({ accounts: [checking(...lines)], purchases });
  const matched = (list) => run(checking(...list), { purchases }).rows.filter(({ status }) => status === "matched").length;
  assert.deepEqual([matched(lines), matched([...lines].reverse())], [30, 30]);
  reconcile(input);
  assert.deepEqual(input, { accounts: [checking(...lines)], purchases });
});

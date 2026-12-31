import { unknownPayments } from "./card-payments.js";
import { guessCategory } from "./categories.js";
import { daysBetween } from "./format.js";
import { cashCents } from "./installments.js";
import { ACCOUNT_LATE_DAYS, compareNames, reconcile, shopWords } from "./matching.js";
import { listBills } from "./money.js";
import { plain } from "./names.js";

const LONGEST_NAME = 40;
const SHOPS = [
  ["Transporte", /\b(posto|combustive\w*|uber|99app|99pop|estacionamento|pedagio|metro|onibus)\b/], ["Comidas e lanches", /\b(padaria|restaurante|lanchonete|pizzaria|ifood|rappi|burger|hamburgueria|cafe|cafeteria|bar|acai|sushi|esfiharia|churrascaria|sorveteria|gelateria|confeitaria|doceria|doces|\w*choco\w*)\b/],
  ["Mercado", /\b(\w*mercado|mercearia|atacad\w*|hortifruti|acougue|feira)\b/], ["Saúde", /\b(farmacia|drogaria|droga\w*|clinica|hospital|laboratorio)\b/], ["Pets", /\bpet\w*/]
];

export const isFromBank = (id) => id?.startsWith("banco-") ?? false;

function hashOf(text) {
  let hash = 0xcbf29ce484222325n;
  for (const byte of new TextEncoder().encode(text)) hash = BigInt.asUintN(64, (hash ^ BigInt(byte)) * 0x100000001b3n);
  return hash.toString(36);
}

// The key holds the bank's own text, and a Pix's id its bank and minute, which have no place in an address.
export const idOf = (key) => `banco-${hashOf(key)}`;
export const pixIdOf = (transaction) => `pix-${hashOf(transaction)}`;
export const isPix = (id) => id.startsWith("pix-");

function titled(words) {
  const text = words.join(" ").toLowerCase().replace(/(^|\s)(\S)/g, (_, space, letter) => space + letter.toUpperCase());
  return text.slice(0, LONGEST_NAME).trim();
}

export const nameOfEntry = ({ text }) => titled(shopWords(text)) || titled(text.split(/\s+/).filter((word) => !/\d/.test(word))) || "Banco";

function categoryOf(row, name, decisions, purchases) {
  const taught = decisions.filter(({ category }) => category);
  const own = taught.findLast(({ entry }) => entry.key === row.key) ?? taught.findLast(({ entry }) => compareNames(entry.text, row.entry.text) === "agrees");
  return own ? own.category : guessShop(name, purchases, row.entry.text);
}

// The category this shop had before, or the one its name suggests.
export function guessShop(name, purchases, text = name) {
  const known = purchases.find(({ store, lines }) => !lines[0].productId && compareNames(store, text) === "agrees");
  return known?.lines[0].category ?? SHOPS.find(([, words]) => words.test(plain(name)))?.[0] ?? guessCategory(name, "Outros");
}

// A bill nobody marked as paid is still the same money as the line that paid it.
function withOpenBills(bills, statements) {
  const last = statements.flatMap(({ entries }) => entries.map(({ date }) => date)).sort().at(-1);
  const open = last ? listBills(bills, last).filter(({ paidOn }) => !paidOn) : [];
  return bills.map((bill) => ({ ...bill, paid: [...bill.paid, ...open.filter((due) => due.bill.id === bill.id).map(({ month, cents, date }) => ({ month, cents, on: date }))] }));
}

export const isBankExpense = ({ status, refundedBy }) => status === "new" && !refundedBy;
export const isBankIncome = ({ status, record }) => status === "income" && !record;

const kindOfMove = ({ cents }) => (cents < 0 ? "put" : "take");
const moveOf = ({ key, entry }, box) => ({ id: idOf(key), box, kind: kindOfMove(entry), cents: Math.abs(entry.cents), date: entry.date });

// The bank says money was invested or taken back, and only the person knows which box. A move typed by hand explains its line.
function readBoxes(rows, boxes, moves) {
  const free = new Set(moves);
  function claim({ entry, box }) {
    const away = (move) => Math.abs(daysBetween(move.date, entry.date));
    const [typed] = [...free].filter((move) => move.kind === kindOfMove(entry) && move.cents === Math.abs(entry.cents) && (!box || move.box === box) && away(move) <= ACCOUNT_LATE_DAYS)
      .sort((a, b) => away(a) - away(b));
    return typed && free.delete(typed);
  }
  const found = rows.filter((row) => row.status === "box" && !claim(row))
    .map((row) => moveOf(row, row.box));
  // What a box held when it was typed in already counts the moves up to that day.
  const able = ({ entry }) => boxes.filter(({ since }) => since < entry.date);
  // Money set aside left the month even when no box of the house holds it.
  const loose = rows.filter((row) => row.status === "transfer" && row.isInvestment && !claim(row));
  const asked = new Set(loose.filter((row) => !row.isAnswered && able(row).length > 0));
  return {
    found: [...found, ...loose.map((row) => moveOf(row, null))],
    rows: rows.map((row) => (asked.has(row) ? { ...row, status: "ask", reason: "which-box", candidates: able(row).map(({ id }) => ({ status: "box", box: id })) } : row))
  };
}

const isWithdrawal = ({ kind, entry }) => kind !== "card" && /\bsaques?\b/.test(plain(entry.text)) && !/\bcompras?\b/.test(plain(entry.text));

// What is left of each withdrawal after the expenses paid in cash from that day on, the newest withdrawal first.
function cashLeft(rows, purchases) {
  const matched = new Set(rows.flatMap(({ record }) => (record ? [record.key, ...(record.same ?? [])] : [])));
  const left = new Map(rows.filter((row) => isBankExpense(row) && isWithdrawal(row)).sort((a, b) => b.entry.date.localeCompare(a.entry.date)).map((row) => [row, Math.abs(row.entry.cents)]));
  const spent = purchases.filter((purchase) => cashCents(purchase) > 0 && !matched.has(`purchase:${purchase.id}`)).sort((a, b) => a.date.localeCompare(b.date));
  for (const purchase of spent) {
    let cents = cashCents(purchase);
    for (const [row, held] of left) {
      if (row.entry.date > purchase.date) continue;
      const part = Math.min(cents, held);
      left.set(row, held - part);
      cents -= part;
    }
  }
  return left;
}

// What the bank tells is never copied into a record: a note that comes later explains its line, and the expense leaves by itself.
export function readStatements({ statements, decisions, purchases, bills, incomes, boxes = [], moves = [], people = [], cards = [], settled = new Set() }) {
  const { rows: read, duplicates, joined } = reconcile({ accounts: statements, purchases, bills: withOpenBills(bills, statements), incomes, decisions, people: people.map(({ name }) => name) });
  const { rows, found } = readBoxes(read, boxes, moves);
  const byKey = new Map(purchases.map((purchase) => [`purchase:${purchase.id}`, purchase]));
  const paidBills = new Set(bills.flatMap(({ id, paid }) => paid.map(({ month }) => `bill:${id}:${month}`)));
  const paysBill = ({ same }) => same.some((key) => paidBills.has(key));
  const purchasesIn = ({ same }) => same.map((key) => byKey.get(key)).filter(Boolean);
  // Two Pix have two transactions, so they are never one purchase. A bill nobody marked as paid is not a second expense yet.
  const isQuestion = ({ records: [first, second] }) => (second.kind === "bill"
    ? paidBills.has(second.key) && !first.isNote && !paysBill(first)
    : !(isPix(first.id) && isPix(second.id)));
  // A paid bill already counts, so no purchase joined to it does.
  const hidden = new Set(joined.flatMap((record) => [...(paysBill(record) ? [record.id] : []), ...purchasesIn(record).map(({ id }) => id)]));
  const isSettled = joined.filter((record) => purchasesIn(record).some(({ id }) => settled.has(id))).map(({ id }) => id);
  const left = cashLeft(rows, purchases.filter(({ id }) => !hidden.has(id)));
  return {
    rows,
    moves: found,
    unknownPayments: unknownPayments({ rows, purchases: purchases.filter(({ id }) => !hidden.has(id)), settled: new Set([...settled, ...isSettled]), cards }),
    duplicates: duplicates.filter(isQuestion),
    // The purchases one expense stands for, under the id of the one that is shown and counted.
    joined: new Map(joined.map((record) => [record.id, purchasesIn(record)])),
    hidden,
    purchases: rows.filter((row) => isBankExpense(row) && left.get(row) !== 0).map((row) => {
      const [name, cents] = [nameOfEntry(row.entry), left.get(row) ?? Math.abs(row.entry.cents)];
      return { id: idOf(row.key), store: name, date: row.entry.date, totalCents: cents, ...(row.owner && { owner: row.owner }), lines: [{ category: categoryOf(row, name, decisions, purchases), cents }] };
    }),
    incomes: rows.filter(isBankIncome).map(({ key, entry }) => ({ id: idOf(key), name: nameOfEntry(entry), date: entry.date, cents: entry.cents, monthly: false }))
  };
}

export const rowOf = (rows, id) => rows.find(({ key }) => idOf(key) === id);

const mark = ({ date, cents, text }) => `${date}|${cents}|${text}`;

// The rows of one file. Another file may already have brought some of them.
export function rowsIn(rows, statements) {
  const own = new Set(statements.flatMap(({ entries }) => entries.map(mark)));
  return rows.filter(({ entry }) => own.has(mark(entry)));
}

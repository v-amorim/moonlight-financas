import { isOnlineKey } from "../worker/src/nfce.js";
import { addMonths, dateIn, daysBetween, monthOf, monthsBetween } from "./format.js";
import { plain } from "./names.js";

export const EARLY_DAYS = 1;
export const ACCOUNT_LATE_DAYS = 3;
export const CARD_LATE_DAYS = 7;
export const ONLINE_EARLY_DAYS = 10;
export const BILL_DAYS = 7;
export const INCOME_DAYS = 5;
export const NEAR_DAYS = 1;
export const REFUND_DAYS = 90;
export const INSTALLMENT_DRIFT_DAYS = 15;
export const NAME_FLOOR = 0.6;
export const MIN_STEM = 4;
export const MIN_INNER = 5;
export const MIN_ACCOUNT_DIGITS = 5;
export const ROUND_CENTS = 500;
export const NEAR_SHARE = 0.2;

// One step of name evidence outweighs any distance in days, and two strangers never beat one pair whose names agree.
const TIER = 2 * REFUND_DAYS + 1;
const UNMATCHED = 3 * TIER;
const NAME_COST = { agrees: 0, unknown: TIER, differs: 2 * TIER };
const IMPOSSIBLE = 1e9;

const wordSet = (text) => new Set(text.split(/\s+/));
const NOISE = wordSet(`a o e de do da dos das em no na com para por pelo pela sa me mei epp eireli ltda cia comercio comercial servicos br bra brasil www
  compra compras cartao debito credito deb cred aut automatico automatica pix ted doc tev transf transferencia enviada enviado recebida recebido
  env rec qr qrs qrcode code pagamento pagto pgto pag pagseguro mp mercadopago ifd ec boleto titulo conta agencia fatura
  parc parcela estorno estornada estornado devolucao devolvido devolvida reembolso cancelamento cancelada cancelado efetuado efetuada realizado realizada`);
const BANK = wordSet(`visa master mastercard elo amex hipercard banco bco nu nubank pagamentos ip itau itaucard unibanco bradesco santander caixa economica federal cef
  inter bb c6 fat card cart aplicacao aplic resgate rdb cdb poupanca rende facil investimento investimentos entre contas mesma titularidade`);
const GENERIC = wordSet(`padaria mercado supermercado supermercados mercearia restaurante lanchonete posto farmacia drogaria bar cafe loja lojas hotel acougue
  hortifruti pizzaria atacado atacadista auto clinica escola academia`);

const PURCHASE = /\bcompras?\b/;
const REFUND = /\b(estorn\w*|devol\w*|reembols\w*|cancel\w*|chargeback)\b/;
const PAYMENT = /\b(pagamento|pagto|pgto)\b/;
const CARD = /\b(cartao|cart|card)\b/;
const CARD_BILL = /\b(fatura|fat)\b/;
const BOLETO = /\b(boleto|titulo)\b/;
const TRANSFER = /\b(pix|ted|doc|tev|transf\w*|poupanca)\b/;
const INVESTMENT = /\b(aplicacao|aplic|resgate|rdb|cdb|poupanca|rende facil|investimentos?)\b/;
const COMPANY = /\b(ltda|eireli|epp|mei?)\b/;
const OWN = /\b(mesma titularidade|entre contas)\b/;

export function nameWords(text) {
  return plain(text.replace(/([a-z])([A-Z])/g, "$1 $2")).replace(/&/g, "").replace(/\bmercado pago\b/g, " ").replace(/\bmercado ?livre\b/g, "meli")
    .split(/[^a-z0-9]+/).filter((word) => word.length > 1 && !/^\d+$/.test(word) && !NOISE.has(word));
}

const ownerWords = (text) => nameWords(text).filter((word) => !BANK.has(word));

// The words of an entry that name somebody, as the bank wrote them. A piece with a digit or a mask may be a CPF or an account.
export const shopWords = (text) => text.split(/[\s*/-]+/).filter((word) => /^[^\d•]+$/.test(word) && ownerWords(word).length > 0);

const covers = (other, word) => other === word
  || (other.length >= MIN_STEM && word.startsWith(other))
  || (word.length >= MIN_STEM && other.startsWith(word))
  || (word.length >= MIN_INNER && other.includes(word));

const letters = (words) => words.reduce((sum, word) => sum + word.length, 0);
const coverage = (words, others) => letters(words.filter((word) => others.some((other) => covers(other, word)))) / letters(words);

function sameJoined(a, b) {
  const [short, long] = [a.join(""), b.join("")].sort((x, y) => x.length - y.length);
  return (short.length >= MIN_STEM && long.startsWith(short)) || (short.length >= MIN_INNER && long.includes(short));
}

// "unknown" when one side names nobody, which is weaker evidence than a match and stronger than a mismatch.
export function compareNames(a, b) {
  const [wordsA, wordsB] = [nameWords(a), nameWords(b)];
  if (!wordsA.length || !wordsB.length) return "unknown";
  if (sameJoined(wordsA, wordsB)) return "agrees";
  const [ownA, ownB] = [wordsA, wordsB].map((words) => words.filter((word) => !GENERIC.has(word)));
  if (!ownA.length || !ownB.length) {
    const [short, long] = ownA.length ? [wordsB, wordsA] : [wordsA, wordsB];
    return short.every((word) => long.includes(word)) ? "agrees" : "differs";
  }
  return Math.max(coverage(ownA, wordsB), coverage(ownB, wordsA)) >= NAME_FLOOR ? "agrees" : "differs";
}

// People of one family share a surname, so every word of the shorter name must be there.
function samePerson(a, b) {
  const [short, long] = [ownerWords(a), ownerWords(b)].sort((x, y) => x.length - y.length);
  return short.length > 1 && coverage(short, long) === 1;
}

export function readInstallment(text, kind, date) {
  const labelled = plain(text).match(/parc(?:ela)?[ .]*(\d{1,2}) *(?:\/|de) *(\d{1,2})(?!\d)/);
  const bare = kind === "card" ? text.match(/(?:^|[\s(-])(\d{1,2})\/(\d{1,2})(?![\d/])/) : null;
  const found = labelled ?? bare;
  if (!found) return null;
  const [number, count] = [Number(found[1]), Number(found[2])];
  if (count < 2 || number < 1 || number > count) return null;
  const isDate = !labelled && count <= 12 && Math.abs(daysBetween(dateIn(`${date.slice(0, 4)}-${String(count).padStart(2, "0")}`, number), date)) <= CARD_LATE_DAYS;
  return isDate ? null : { number, count };
}

const shiftMonths = (date, count) => dateIn(addMonths(monthOf(date), count), Number(date.slice(8)));

// Banks put the cents that do not divide on one installment.
function isInstallmentOf(cents, count, totalCents) {
  const base = Math.floor(totalCents / count);
  return cents >= base && cents <= base + totalCents - base * count;
}

const digits = (text) => String(text ?? "").replace(/\D/g, "").replace(/^0+/, "");
const accountKey = ({ kind, bank, number }) => `${kind}:${digits(bank) || plain(String(bank ?? ""))}:${number}`;

const toLine = (account, kind, entry, key) => ({
  key, account, kind, entry, date: entry.date, cents: Math.abs(entry.cents), isDebit: entry.cents < 0,
  text: entry.text ?? "", plainText: plain(entry.text ?? ""), installment: readInstallment(entry.text ?? "", kind, entry.date)
});

const contentOf = ({ date, cents, text }) => `${date}|${cents}|${plain(text ?? "").replace(/\s+/g, " ").trim()}`;

function rangeOf(entries) {
  const dates = entries.map(({ date }) => date).sort();
  return { from: dates[0], to: dates.at(-1) };
}

// Two files that only touch on one day may each hold a different purchase of that day, so only the id can join those.
const onlyTouch = (a, b, date) => (a.from !== b.from || a.to !== b.to) && ((a.to === date && b.from === date) || (a.from === date && b.to === date));

function mergeImports(accounts) {
  const merged = new Map();
  for (const account of accounts) {
    const name = accountKey(account);
    const known = merged.get(name) ?? [];
    const range = rangeOf(account.entries);
    const claimed = new Set();
    const claim = (test) => (entry) => {
      const found = known.find((line) => !claimed.has(line) && test(line, entry));
      if (found) claimed.add(found);
      return !found;
    };
    const fresh = account.entries
      .filter(claim((line, entry) => entry.id && line.entry.id === entry.id && line.entry.date === entry.date && line.entry.cents === entry.cents))
      .filter(claim((line, entry) => line.content === contentOf(entry) && !onlyTouch(line.range, range, entry.date)));
    const all = [...known];
    for (const entry of fresh) {
      const content = contentOf(entry);
      const count = all.filter((line) => line.content === content).length + 1;
      all.push({ ...toLine(name, account.kind, entry, `${name}|${content}|${count}`), content, range });
    }
    merged.set(name, all);
  }
  return [...merged.values()].flat();
}

function sameSeries(a, b) {
  if (!a.installment || !b.installment || a.account !== b.account || a.isDebit !== b.isDebit) return false;
  const { count } = a.installment;
  if (b.installment.count !== count || a.installment.number === b.installment.number || Math.abs(a.cents - b.cents) >= count) return false;
  if (nameWords(a.text).join(" ") !== nameWords(b.text).join(" ")) return false;
  const start = (line) => shiftMonths(line.date, 1 - line.installment.number);
  return a.date === b.date || Math.abs(daysBetween(start(a), start(b))) <= INSTALLMENT_DRIFT_DAYS;
}

function attachDecisions(lines, decisions) {
  const made = decisions.filter(({ entry }) => entry).map((decision) => ({ ...decision, line: toLine(decision.entry.account, decision.entry.kind, decision.entry, decision.entry.key) })).reverse();
  const hasId = (line, { entry }) => entry.id && line.entry.id === entry.id && line.account === entry.account && line.entry.date === entry.date && line.entry.cents === entry.cents;
  const byId = (line) => made.find((decision) => hasId(line, decision));
  const byContent = (line) => made.find((decision) => decision.entry.key === line.key && !lines.some((other) => hasId(other, decision)));
  const bySeries = (line) => made.find((decision) => sameSeries(decision.line, line));
  for (const line of lines) {
    line.decision = byId(line) ?? byContent(line) ?? bySeries(line) ?? null;
    line.rejected = new Set(line.decision?.rejected ?? []);
  }
}

const isNote = ({ lines }) => lines.some((line) => line.link);

function purchaseRecords(purchases) {
  return purchases.map((purchase) => {
    const { id, store, date, totalCents, lines } = purchase;
    const named = store !== lines[0]?.category;
    return {
      key: `purchase:${id}`, kind: "purchase", id, name: store, date, cents: totalCents,
      isNote: isNote(purchase), isOnline: id.length === 44 && isOnlineKey(id), nameText: named ? store : ""
    };
  });
}

const billRecords = (bills) => bills.flatMap(({ id, name, paid }) => paid.map(({ month, cents, on }) => ({
  key: `bill:${id}:${month}`, kind: "bill", id, month, name, date: on, cents, nameText: name
})));

function incomeRecords(incomes, lines) {
  const last = lines.map(({ date }) => monthOf(date)).sort().at(-1);
  return incomes.flatMap(({ id, name, date, cents, monthly }) => {
    const first = monthOf(date);
    const count = monthly && last ? Math.max(1, monthsBetween(first, last) + 2) : 1;
    return Array.from({ length: count }, (_, i) => addMonths(first, i))
      .map((month) => ({ key: `income:${id}:${month}`, kind: "income", id, month, name, date: dateIn(month, Number(date.slice(8))), cents, nameText: name }));
  });
}

function joinRecords(records, decisions) {
  const groupOf = new Map(records.map((record) => [record.key, [record]]));
  for (const { status, records: keys } of decisions) {
    if (status !== "same" || !keys.every((key) => groupOf.has(key))) continue;
    const group = [...new Set(keys.flatMap((key) => groupOf.get(key)))];
    for (const { key } of group) groupOf.set(key, group);
  }
  return [...new Set(groupOf.values())].map((group) => {
    const main = group.find((record) => record.isNote) ?? group[0];
    return { ...main, same: group.filter((record) => record !== main).map(({ key }) => key) };
  });
}

const holds = (record, key) => record.key === key || record.same?.includes(key);
const isRejected = (line, record) => [...line.rejected].some((key) => holds(record, key));

function recordWindow(record, kind) {
  if (record.kind === "bill") return [-BILL_DAYS, BILL_DAYS];
  if (record.kind === "income") return [-INCOME_DAYS, INCOME_DAYS];
  return [record.isOnline ? -ONLINE_EARLY_DAYS : -EARLY_DAYS, kind === "card" ? CARD_LATE_DAYS : ACCOUNT_LATE_DAYS];
}

function distance(line, record, isWhole) {
  const [early, late] = recordWindow(record, line.kind);
  const days = daysBetween(record.date, line.date);
  const direct = days >= early && days <= late ? Math.abs(days) : Infinity;
  if (!isWhole || line.installment.number === 1) return direct;
  const drift = Math.abs(daysBetween(shiftMonths(record.date, line.installment.number - 1), line.date));
  return Math.min(direct, drift <= INSTALLMENT_DRIFT_DAYS ? drift : Infinity);
}

// A repeated bill or income keeps the bank text the person once confirmed for it.
const wasTaught = (line, record, decisions) => record.kind !== "purchase" && decisions.some(({ status, record: key, entry }) => entry && key && (status === "matched" || status === "income")
  && key.startsWith(`${record.kind}:${record.id}:`) && nameWords(entry.text).length > 0 && nameWords(entry.text).join(" ") === nameWords(line.text).join(" "));

const nameEvidence = (line, record, decisions) => (wasTaught(line, record, decisions) ? "agrees" : compareNames(record.nameText, line.text));

function recordEdge(unit, record, decisions) {
  const [line] = unit.lines;
  const fits = (each) => (unit.isWhole ? isInstallmentOf(each.cents, each.installment.count, record.cents) : each.cents === record.cents);
  if (!unit.lines.every(fits) || unit.lines.some((each) => isRejected(each, record))) return null;
  const all = unit.lines.map((each) => distance(each, record, unit.isWhole));
  if (all.includes(Infinity)) return null;
  const [days, name] = [Math.min(...all), nameEvidence(line, record, decisions)];
  const isFar = name !== "agrees" && days > NEAR_DAYS;
  const isCommon = name === "differs" && record.cents % ROUND_CENTS === 0;
  return { row: unit, col: record, days, name, doubt: isFar ? "far-date" : isCommon ? "names-differ" : null };
}

const costOf = (edge) => edge.days + NAME_COST[edge.name];

// Hungarian method. Every row may also stay alone, for the price of UNMATCHED.
function cheapest(rowCount, colCount, cost) {
  const width = colCount + rowCount;
  const price = (row, col) => (col > colCount ? UNMATCHED : cost(row - 1, col - 1));
  const [rowWorth, colWorth, rowAt, cameFrom] = [Array(rowCount + 1).fill(0), Array(width + 1).fill(0), Array(width + 1).fill(0), Array(width + 1).fill(0)];
  for (let start = 1; start <= rowCount; start++) {
    rowAt[0] = start;
    let col = 0;
    const [slack, seen] = [Array(width + 1).fill(Infinity), Array(width + 1).fill(false)];
    do {
      seen[col] = true;
      const row = rowAt[col];
      let [delta, next] = [Infinity, 0];
      for (let other = 1; other <= width; other++) {
        if (seen[other]) continue;
        const reduced = price(row, other) - rowWorth[row] - colWorth[other];
        if (reduced < slack[other]) [slack[other], cameFrom[other]] = [reduced, col];
        if (slack[other] < delta) [delta, next] = [slack[other], other];
      }
      for (let other = 0; other <= width; other++) {
        if (seen[other]) [rowWorth[rowAt[other]], colWorth[other]] = [rowWorth[rowAt[other]] + delta, colWorth[other] - delta];
        else slack[other] -= delta;
      }
      col = next;
    } while (rowAt[col] !== 0);
    while (col) {
      rowAt[col] = rowAt[cameFrom[col]];
      col = cameFrom[col];
    }
  }
  return rowAt.slice(1, colCount + 1).map((row) => row - 1);
}

function connected(edgesByRow, edgesByCol) {
  const seen = new Set();
  const groups = [];
  for (const first of edgesByRow.keys()) {
    if (seen.has(first) || !edgesByRow.get(first).length) continue;
    const [rows, cols] = [[first], new Set()];
    seen.add(first);
    for (const row of rows) for (const { col } of edgesByRow.get(row)) {
      cols.add(col);
      for (const { row: other } of edgesByCol.get(col)) {
        if (seen.has(other)) continue;
        seen.add(other);
        rows.push(other);
      }
    }
    groups.push({ rows, cols: [...cols] });
  }
  return groups;
}

const sameStore = (a, b) => {
  const [lineA, lineB] = [a.lines?.[0] ?? a, b.lines?.[0] ?? b];
  return lineA.account === lineB.account && (lineA.plainText === lineB.plainText || compareNames(lineA.text, lineB.text) === "agrees");
};
const sameRecordName = (a, b) => a.name === b.name || compareNames(a.nameText, b.nameText) === "agrees";

// The best pairs for all rows at once. A pair is silent only when it is sure and no different store or record could take its place.
function settle(rows, cols, edgeOf, sameRow, sameCol) {
  const edgesByRow = new Map(rows.map((row) => [row, cols.map((col) => edgeOf(row, col)).filter(Boolean)]));
  const edgesByCol = new Map();
  for (const edge of [...edgesByRow.values()].flat()) edgesByCol.set(edge.col, [...(edgesByCol.get(edge.col) ?? []), edge]);
  const find = (row, col) => edgesByRow.get(row).find((edge) => edge.col === col);
  const chosen = new Map();
  for (const group of connected(edgesByRow, edgesByCol)) {
    const table = group.rows.map((row) => new Map(edgesByRow.get(row).map((edge) => [edge.col, costOf(edge)])));
    cheapest(group.rows.length, group.cols.length, (row, col) => table[row].get(group.cols[col]) ?? IMPOSSIBLE)
      .forEach((row, col) => { if (row >= 0) chosen.set(group.rows[row], find(group.rows[row], group.cols[col])); });
  }
  const owner = new Map([...chosen.values()].map((edge) => [edge.col, edge]));

  const isClose = (edge, other, displaced, back) => {
    const moved = displaced ? (back ? costOf(back) : UNMATCHED) - costOf(displaced) : 0;
    return costOf(other) + moved - costOf(edge) < TIER;
  };
  function rival(edge) {
    const { row, col } = edge;
    const takesOther = edgesByRow.get(row).some((other) => {
      const displaced = owner.get(other.col);
      if (other.col === col || sameCol(col, other.col) || (displaced && sameRow(row, displaced.row))) return false;
      return isClose(edge, other, displaced, displaced && find(displaced.row, col));
    });
    if (takesOther) return "several-records";
    const losesTo = edgesByCol.get(col).some((other) => {
      const displaced = chosen.get(other.row);
      if (other.row === row || sameRow(row, other.row) || (displaced && sameCol(col, displaced.col))) return false;
      return isClose(edge, other, displaced, displaced && find(row, displaced.col));
    });
    return losesTo ? "several-lines" : null;
  }

  const [matched, reasons] = [new Map(), new Map()];
  for (const [row, edge] of chosen) {
    const reason = edge.doubt ?? rival(edge);
    if (reason) reasons.set(row, reason);
    else matched.set(row, edge);
  }
  const silent = new Set([...matched.values()].map(({ col }) => col));
  const doubts = new Map();
  for (const [row, edges] of edgesByRow) {
    const left = edges.filter(({ col }) => !silent.has(col)).sort((a, b) => costOf(a) - costOf(b));
    if (!matched.has(row) && left.length) doubts.set(row, { reason: reasons.get(row) ?? "several-lines", edges: left });
  }
  return { matched, doubts, silent };
}

const recordCandidate = (status) => ({ col, days, name }) => ({ status, record: col, days, name });
const entryCandidate = (status, line, { days, name }) => ({ status, counterpart: line.key, entry: line.entry, days, name });

const isCardPayment = (line) => !PURCHASE.test(line.plainText) && (CARD_BILL.test(line.plainText) || (CARD.test(line.plainText) && PAYMENT.test(line.plainText)));
const looksLikeTransfer = (line) => line.kind !== "card" && !PURCHASE.test(line.plainText) && !REFUND.test(line.plainText) && (TRANSFER.test(line.plainText) || INVESTMENT.test(line.plainText));
const isInvestment = (line) => line.kind !== "card" && INVESTMENT.test(line.plainText) && !ownerWords(line.text).length;

const namesAccount = (line, other) => {
  const number = digits(other.account.split(":")[2]);
  return number.length >= MIN_ACCOUNT_DIGITS && (line.text.match(/\d[\d.-]*/g) ?? []).some((part) => digits(part) === number);
};

// Equal value and near date also happen when one person pays a friend and another is paid, so a transfer needs a sign of whose it is.
function isOwnTransfer(debit, credit, people) {
  if (namesAccount(debit, credit) || namesAccount(credit, debit)) return true;
  const sides = [debit, credit].filter((line) => ownerWords(line.text).length);
  if (!sides.length) return [debit, credit].some((line) => OWN.test(line.plainText) || INVESTMENT.test(line.plainText));
  if (sides.length === 2 && samePerson(debit.text, credit.text)) return true;
  // A house writes first names, which are enough only when each side names another person of it.
  const [to, from] = [debit, credit].map((line) => people.findIndex((person) => ownerWords(person).length > 0 && ownerWords(person).every((word) => ownerWords(line.text).includes(word))));
  if (to >= 0 && from >= 0 && to !== from) return true;
  return sides.every((line) => people.some((person) => samePerson(person, line.text)));
}

const isSorted = ({ decision }) => Boolean(decision?.category || decision?.owner);

function startsWithName(text, person) {
  const [name, words] = [ownerWords(person), ownerWords(text)];
  return name.length > 0 && name.every((word, i) => words[i] === word);
}

function pairDays(debit, credit) {
  const days = daysBetween(debit.date, credit.date);
  return debit.cents === credit.cents && days >= -EARLY_DAYS && days <= ACCOUNT_LATE_DAYS ? Math.abs(days) : null;
}

export function reconcile({ accounts = [], purchases = [], bills = [], incomes = [], decisions = [], people = [] }) {
  const lines = mergeImports(accounts);
  attachDecisions(lines, decisions);
  const expenses = joinRecords([...purchaseRecords(purchases), ...billRecords(bills)], decisions);
  const earned = incomeRecords(incomes, lines);
  const [result, pending, taken] = [new Map(), new Map(), new Set()];

  const isOpen = (line) => !result.has(line);
  const isFree = (record) => !taken.has(record);
  const undecided = (test) => lines.filter((line) => isOpen(line) && !line.decision && test(line));
  const edgeTo = (unit, record) => recordEdge(unit, record, decisions);
  const agreesWith = (line, records) => records.some((record) => isFree(record) && edgeTo({ lines: [line] }, record)?.name === "agrees");
  function ask(line, reason, candidates) {
    const earlier = pending.get(line);
    pending.set(line, { reason: earlier?.reason ?? reason, candidates: [...(earlier?.candidates ?? []), ...candidates] });
  }
  function joinLines(status, debit, credit) {
    result.set(debit, { status, counterpart: credit.key });
    result.set(credit, { status, counterpart: debit.key });
  }

  function applyDecisions() {
    const byKey = (key) => lines.find((line) => line.key === key);
    for (const line of lines) {
      const { status, record: key, counterpart, box } = line.decision ?? {};
      if (box) {
        result.set(line, { status, box });
      } else if (key) {
        const record = [...expenses, ...earned].find((each) => holds(each, key));
        if (!record) line.decision = null;
        else if (taken.add(record)) result.set(line, { status, record });
      } else if (["transfer", "card-payment", "refund"].includes(status)) {
        result.set(line, { status, counterpart: counterpart ?? null });
        const other = byKey(counterpart);
        if (other && !other.decision && status !== "refund") result.set(other, { status, counterpart: line.key });
      }
    }
  }

  function markCardPayments() {
    const isPaid = (line) => line.kind === "card" && !line.isDebit && PAYMENT.test(line.plainText) && !REFUND.test(line.plainText);
    const isClear = (line) => isCardPayment(line) && !ownerWords(line.text).length;
    const debits = undecided((line) => line.isDebit && line.kind !== "card" && !PURCHASE.test(line.plainText));
    const known = new Set(debits.filter((line) => !isClear(line) && agreesWith(line, expenses)));
    const edgeOf = (debit, credit) => {
      const days = pairDays(debit, credit);
      if (days === null || known.has(debit)) return null;
      const isNeutral = !ownerWords(debit.text).length && !TRANSFER.test(debit.plainText);
      const name = isClear(debit) ? "agrees" : isNeutral ? "unknown" : "differs";
      return { row: debit, col: credit, days, name, doubt: name === "differs" ? "maybe-card-payment" : null };
    };
    const credits = undecided(isPaid);
    const { matched, doubts } = settle(debits, credits, edgeOf, sameStore, () => true);
    for (const [debit, { col }] of matched) joinLines("card-payment", debit, col);
    for (const [debit, { edges }] of doubts) if (!isClear(debit)) ask(debit, "maybe-card-payment", edges.map((edge) => entryCandidate("card-payment", edge.col, edge)));
    for (const line of [...debits.filter(isClear), ...credits].filter(isOpen)) result.set(line, { status: "card-payment", counterpart: null });
    for (const line of debits.filter((each) => isOpen(each) && !pending.has(each) && !known.has(each) && isCardPayment(each) && CARD.test(each.plainText))) {
      ask(line, "maybe-card-payment", [{ status: "card-payment" }]);
    }
  }

  // The house may track the card as a bill; its payment is then the same money as this line.
  function claimCardBills() {
    for (const [line, row] of result) {
      if (row.status !== "card-payment" || row.record || !line.isDebit) continue;
      const bill = expenses.find((record) => record.kind === "bill" && isFree(record) && !ownerWords(record.name).length && record.cents === line.cents && distance(line, record) < Infinity);
      if (bill && taken.add(bill)) row.record = bill;
    }
  }

  function markTransfers() {
    // The person said it only moved before the other account's file came, so its other side is still to be found.
    const told = new Set(lines.filter((line) => result.get(line)?.status === "transfer" && !result.get(line).counterpart && looksLikeTransfer(line) && !isInvestment(line)));
    const [debits, credits] = [true, false].map((isDebit) => lines.filter((line) => line.isDebit === isDebit && (told.has(line) || (isOpen(line) && (!line.decision || isSorted(line)) && looksLikeTransfer(line)))));
    const isKnown = (records) => (line) => !told.has(line) && agreesWith(line, records);
    const known = new Set([...debits.filter(isKnown(expenses)), ...credits.filter(isKnown(earned))]);
    const edgeOf = (debit, credit) => {
      const days = pairDays(debit, credit);
      if (days === null || debit.account === credit.account) return null;
      const isOwn = told.has(debit) || told.has(credit) || isOwnTransfer(debit, credit, people);
      const isContested = known.has(debit) || known.has(credit);
      // A category or an owner given to the line before the other file came does not make it an expense, and does not reopen an answer either.
      if ((isContested || isSorted(debit)) && !isOwn) return null;
      return { row: debit, col: credit, days, name: isOwn ? "agrees" : "differs", doubt: isOwn && !isContested ? null : "maybe-transfer" };
    };
    const isStranger = (line) => decisions.some(({ entry, status }) => entry && ["new", "income"].includes(status) && samePerson(entry.text, line.text));
    const sameAccount = (a, b) => a.account === b.account;
    const { matched, doubts } = settle(debits, credits, edgeOf, sameAccount, sameAccount);
    for (const [debit, { col }] of matched) joinLines("transfer", debit, col);
    for (const [debit, { edges }] of doubts) for (const edge of edges) {
      ask(debit, "maybe-transfer", [entryCandidate("transfer", edge.col, edge)]);
      ask(edge.col, "maybe-transfer", [entryCandidate("transfer", debit, edge)]);
    }
    for (const line of [...debits, ...credits].filter((each) => isOpen(each) && !pending.has(each))) {
      if (isInvestment(line)) result.set(line, { status: "transfer", counterpart: null });
      // The other account's file may never come, and a first name is shared by strangers, so it only asks, once per full name.
      else if (!line.decision && !known.has(line) && !COMPANY.test(line.plainText) && !isStranger(line) && people.some((person) => startsWithName(line.text, person))) ask(line, "maybe-transfer", [{ status: "transfer" }]);
    }
  }

  function markRefunds() {
    const isExplicit = (line) => REFUND.test(line.plainText);
    const credits = undecided((line) => !line.isDebit && (isExplicit(line) || line.kind === "card" || !agreesWith(line, earned)));
    const bought = lines.filter((line) => line.isDebit && !isExplicit(line) && !["transfer", "card-payment"].includes(result.get(line)?.status));
    const edgeOf = (credit, debit) => {
      const days = daysBetween(debit.date, credit.date);
      const isTotal = debit.installment && isInstallmentOf(debit.cents, debit.installment.count, credit.cents);
      if (credit.account !== debit.account || days < 0 || days > REFUND_DAYS || (credit.cents !== debit.cents && !isTotal)) return null;
      const name = compareNames(credit.text, debit.text);
      if (!isExplicit(credit) && credit.kind !== "card" && name !== "agrees") return null;
      const isSure = isExplicit(credit) ? name !== "differs" : name === "agrees" && credit.kind === "card";
      return { row: credit, col: debit, days, name, doubt: isSure ? null : "maybe-refund" };
    };
    const { matched, doubts } = settle(credits, bought, edgeOf, sameStore, sameStore);
    for (const [credit, { col }] of matched) result.set(credit, { status: "refund", counterpart: col.key });
    for (const credit of credits.filter(isOpen)) {
      const candidates = (doubts.get(credit)?.edges ?? []).map((edge) => entryCandidate("refund", edge.col, edge));
      if (isExplicit(credit)) result.set(credit, { status: "refund", counterpart: null });
      else if (credit.kind === "card") ask(credit, "unknown-credit", candidates.length ? candidates : [{ status: "refund" }]);
      else if (candidates.length) ask(credit, "maybe-refund", candidates);
    }
    for (const debit of undecided((line) => line.isDebit && isExplicit(line))) askReturned(debit);
  }

  // Money the house gave back, or a card payment the bank reversed.
  function askReturned(debit) {
    const received = lines.filter((line) => !line.isDebit && line.account === debit.account && line.cents === debit.cents && line.date <= debit.date && daysBetween(line.date, debit.date) <= REFUND_DAYS);
    const candidates = received.map((line) => entryCandidate("refund", line, { days: daysBetween(line.date, debit.date), name: compareNames(line.text, debit.text) }));
    ask(debit, "maybe-refund", candidates.length ? candidates : [{ status: "refund" }]);
  }

  function seriesOf(debits) {
    const groups = [];
    for (const line of debits.filter(({ installment }) => installment)) {
      const group = groups.find((each) => each.every((other) => sameSeries(other, line)));
      if (group) group.push(line);
      else groups.push([line]);
    }
    return groups.map((group) => ({ lines: group, isWhole: true }));
  }

  function matchExpenses() {
    const debits = lines.filter((line) => line.isDebit && isOpen(line));
    const free = expenses.filter(isFree);
    const series = seriesOf(debits).filter((unit) => free.some((record) => edgeTo(unit, record)));
    const inSeries = new Set(series.flatMap((unit) => unit.lines));
    const units = [...series, ...debits.filter((line) => !inSeries.has(line)).map((line) => ({ lines: [line], isWhole: false }))];
    finish(settle(units, free, edgeTo, sameStore, sameRecordName), "matched");
  }

  function matchIncomes() {
    const units = lines.filter((line) => !line.isDebit && line.kind !== "card" && isOpen(line)).map((line) => ({ lines: [line], isWhole: false }));
    finish(settle(units, earned.filter(isFree), edgeTo, sameStore, sameRecordName), "income");
  }

  function finish({ matched, doubts, silent }, status) {
    for (const [unit, edge] of matched) for (const line of unit.lines) {
      if (pending.has(line)) ask(line, "several-records", [recordCandidate(status)(edge)]);
      else result.set(line, { status, record: edge.col });
    }
    for (const [unit, { reason, edges }] of doubts) for (const line of unit.lines) ask(line, reason, edges.map(recordCandidate(status)));
    for (const record of silent) taken.add(record);
  }

  // A bill is saved with last month's value and a restaurant adds the service, so the same name with a close value is worth a question.
  function askCloseValues() {
    for (const line of lines.filter((each) => isOpen(each) && !pending.has(each) && !(each.kind === "card" && !each.isDebit))) {
      const cents = [line.cents, ...(line.installment ? [line.cents * line.installment.count] : [])];
      const candidates = (line.isDebit ? expenses : earned).filter((record) => isFree(record) && !isRejected(line, record)).flatMap((record) => {
        const isClose = cents.some((each) => Math.abs(each - record.cents) <= NEAR_SHARE * Math.max(each, record.cents));
        const [days, name] = [distance(line, record, Boolean(line.installment)), nameEvidence(line, record, decisions)];
        const isNamed = name === "agrees" || (record.kind === "bill" && BOLETO.test(line.plainText));
        return isClose && isNamed && days < Infinity ? [{ status: line.isDebit ? "matched" : "income", record, days, name }] : [];
      });
      if (candidates.length) ask(line, "value-differs", candidates.sort((a, b) => Math.abs(a.record.cents - line.cents) - Math.abs(b.record.cents - line.cents)));
    }
  }

  function toRow(line) {
    const { key, account, entry, installment } = line;
    const unexplained = { status: line.isDebit ? "new" : "income", record: null };
    const outcome = result.get(line) ?? (pending.has(line) ? { status: "ask", ...pending.get(line) } : unexplained);
    const refund = lines.find((other) => result.get(other)?.status === "refund" && result.get(other).counterpart === key);
    const isSaving = outcome.status === "transfer" && !outcome.counterpart && isInvestment(line);
    return { key, account, kind: line.kind, entry, ...(installment && { installment }), category: line.decision?.category, owner: line.decision?.owner, rejected: [...line.rejected], ...outcome, ...(isSaving && { isInvestment: true, isAnswered: Boolean(line.decision) }), ...(refund && { refundedBy: refund.key }) };
  }

  applyDecisions();
  markCardPayments();
  claimCardBills();
  markTransfers();
  markRefunds();
  matchExpenses();
  matchIncomes();
  askCloseValues();
  return { rows: lines.map(toRow), duplicates: findDuplicates(expenses, taken, decisions), joined: expenses.filter(({ same }) => same.length) };
}

// Records of different origins that may be one expense. A record a statement line already explains is a purchase of its own.
function findDuplicates(records, explained, decisions) {
  const answered = (a, b) => decisions.some(({ status, records: keys }) => status === "different" && keys.some((key) => holds(a, key)) && keys.some((key) => holds(b, key)));
  return records.flatMap((a, i) => records.slice(i + 1).flatMap((b) => {
    if (a.cents !== b.cents || (explained.has(a) && explained.has(b)) || (a.isNote && b.isNote) || (a.kind === "bill" && b.kind === "bill") || answered(a, b)) return [];
    const [days, name] = [Math.abs(daysBetween(a.date, b.date)), a.name === b.name ? "agrees" : compareNames(a.nameText, b.nameText)];
    const isTyped = a.kind === "purchase" && b.kind === "purchase" && !a.isNote && !b.isNote;
    const limit = a.kind === "bill" || b.kind === "bill" ? BILL_DAYS : a.isOnline || b.isOnline ? ONLINE_EARLY_DAYS : ACCOUNT_LATE_DAYS;
    const isLikely = isTyped ? days === 0 && name === "agrees" : days <= (name === "agrees" ? limit : NEAR_DAYS);
    return isLikely ? [{ records: [a, b], days, name }] : [];
  }));
}

const candidateKey = ({ record, counterpart }) => record?.key ?? counterpart;

// What to store when the person answers. It keeps the whole entry, so the answer holds when the bank sends the line again with another id.
export function decide(row, choice) {
  const chosen = candidateKey(choice);
  return {
    entry: { ...row.entry, key: row.key, account: row.account, kind: row.kind },
    status: choice.status, record: choice.record?.key ?? null, counterpart: choice.counterpart ?? null, ...(choice.box && { box: choice.box }),
    rejected: (row.candidates ?? []).map(candidateKey).filter((key) => key && key !== chosen)
  };
}

export const decideDuplicate = ({ records }, isSame) => ({ status: isSame ? "same" : "different", records: records.map(({ key }) => key) });

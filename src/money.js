import { movedIn } from "./boxes.js";
import { addDays, addMonths, dateIn, daysBetween, daysInMonth, monthOf, monthsBetween } from "./format.js";
import { invoicesIn, splitIn } from "./installments.js";
import { plain } from "./names.js";
import { isVoucher } from "./vouchers.js";

const isPaid = (bill, month) => bill.paid.some((payment) => payment.month === month);
const due = (bill, month) => ({ bill, month, date: dateIn(month, bill.day), cents: bill.cents, paidOn: null });
const repeatOf = (bill) => bill.repeat ?? "month";
const monthsUntil = (from, month) => Array.from({ length: Math.max(0, monthsBetween(from, month)) }, (_, i) => addMonths(from, i));
const perMonth = (cents, months) => Math.ceil(cents / months / 100) * 100;

// The month a bill began. A counted one can begin before `from`, with its first `done` payments made outside the app.
export const firstMonth = (bill) => addMonths(bill.from, -(bill.done ?? 0));

function isDue(bill, month) {
  const passed = monthsBetween(bill.from, month);
  if (passed < 0) return false;
  if (repeatOf(bill) === "year") return passed % 12 === 0;
  return repeatOf(bill) !== "times" || passed < bill.times - (bill.done ?? 0);
}

function nextUnpaid(bill, month) {
  const start = bill.from > month ? bill.from : month;
  const ahead = bill.paid.filter((payment) => payment.month >= start).length;
  return monthsUntil(start, addMonths(start, 12 * (ahead + 1))).find((next) => isDue(bill, next) && !isPaid(bill, next));
}

function monthBills(bills, month) {
  return bills.flatMap((bill) => {
    const payment = bill.paid.find((entry) => entry.month === month);
    if (payment) return [{ ...due(bill, month), cents: payment.cents, paidOn: payment.on }];
    return bill.ended || !isDue(bill, month) ? [] : [due(bill, month)];
  });
}

// First what is still due, by date, months left unpaid included; then what was paid; last the bills only due in a later month.
export function listBills(bills, today) {
  const month = monthOf(today);
  const late = bills.filter((bill) => !bill.ended).flatMap((bill) => monthsUntil(bill.from, month)
    .filter((past) => isDue(bill, past) && !isPaid(bill, past)).map((past) => due(bill, past)));
  const otherPaid = bills.flatMap((bill) => bill.paid.filter((payment) => payment.month !== month && monthOf(payment.on) === month)
    .map((payment) => ({ ...due(bill, payment.month), cents: payment.cents, paidOn: payment.on })));
  const all = [...late, ...otherPaid, ...monthBills(bills, month)];
  const paidAhead = (bill) => otherPaid.some((entry) => entry.bill === bill && entry.month > month);
  const later = bills.filter((bill) => !bill.ended && !isDue(bill, month) && !paidAhead(bill))
    .map((bill) => ({ bill, next: nextUnpaid(bill, month) })).filter(({ next }) => next);
  return [
    ...all.filter((entry) => !entry.paidOn).sort((a, b) => a.date.localeCompare(b.date)),
    ...all.filter((entry) => entry.paidOn).sort((a, b) => a.paidOn.localeCompare(b.paidOn)),
    ...later.map(({ bill, next }) => due(bill, next)).sort((a, b) => a.date.localeCompare(b.date))
  ];
}

// The next payment of every bill that goes on, first the ones a bank slip of this value and date is most likely to be.
export function nextPayments(bills, { cents, date }, today) {
  const open = listBills(bills, today).filter(({ paidOn }) => !paidOn);
  const next = (bill) => {
    const month = nextUnpaid(bill, monthOf(today));
    return open.find((entry) => entry.bill === bill) ?? (month && due(bill, month));
  };
  const distance = (entry) => (entry.cents === cents ? 0 : 1000) + Math.abs(daysBetween(entry.date, date));
  return bills.filter(({ ended }) => !ended).map(next).filter(Boolean).sort((a, b) => distance(a) - distance(b));
}

// A yearly bill is split over the months up to the one it is due in, that one included, counting from when it was typed in.
function yearShare(bill, month) {
  const passed = monthsBetween(bill.from, month);
  const until = passed <= 0 ? bill.from : addMonths(month, (12 - passed % 12) % 12);
  const yearAgo = addMonths(until, -11);
  const start = until === bill.from && bill.since > yearAgo ? bill.since : yearAgo;
  const months = monthsBetween(start, until) + 1;
  return { until, start, monthlyCents: perMonth(bill.cents, months), savedCents: Math.min(bill.cents, perMonth(bill.cents, months) * (months - 1)) };
}

// A yearly bill says how much to set aside until it is due. A counted one says which payment falls in the month of `today`.
export function billPlan(bill, today) {
  const month = monthOf(today);
  if (repeatOf(bill) === "times") {
    const number = monthsBetween(firstMonth(bill), month) + 1;
    return { number: Math.min(bill.times, Math.max(1, number)), times: bill.times };
  }
  if (repeatOf(bill) !== "year" || bill.ended || isDue(bill, month)) return null;
  const { until, start, monthlyCents } = yearShare(bill, month);
  return isPaid(bill, until) || month < start ? null : { monthlyCents, until };
}

// The next time a day of the year comes, as the month a yearly bill starts in.
export function nextInYear(number, day, today) {
  const month = `${today.slice(0, 4)}-${String(number).padStart(2, "0")}`;
  return dateIn(month, day) < today ? addMonths(month, 12) : month;
}

// Without a first month, a new bill whose day already passed starts next month, and a known one goes on from this month.
function startMonth(bill, day, today) {
  const month = monthOf(today);
  return (bill && isDue(bill, month)) || dateIn(month, day) >= today ? month : addMonths(month, 1);
}

// When a bill is due once saved. A past month nobody owed before counts as settled, so it never shows up late.
export function billSchedule(bill, { repeat = bill ? repeatOf(bill) : "month", times = bill?.times, from, day }, today) {
  const isSame = bill && repeatOf(bill) === repeat;
  const first = from ?? (isSame ? firstMonth(bill) : startMonth(bill, day, today));
  const wished = { repeat, from: first, ...(repeat === "times" && { times }), ...(repeat === "year" && { since: (isSame && bill.since) || monthOf(today) }) };
  const isOwed = (month) => bill && (isPaid(bill, month) || isDue(bill, month));
  const settled = monthsUntil(first, monthOf(today)).filter((month) => isDue(wished, month) && !isOwed(month)).at(-1);
  if (!settled) return wished;
  const next = addMonths(settled, repeat === "year" ? 12 : 1);
  return { ...wished, from: next, ...(repeat === "times" && { done: monthsBetween(first, next) }) };
}

// Unpaid bills that are late or due within a week, which can reach into next month.
export function dueSoon(bills, today) {
  const month = monthOf(today);
  const next = monthBills(bills, addMonths(month, 1));
  return [...listBills(bills, today).filter((entry) => entry.month <= month), ...next]
    .filter((entry) => !entry.paidOn && entry.date <= addDays(today, 7));
}

// A voucher pays only for food, so it never adds to what is left of the month.
export const monthIncomes = (incomes, month) => incomes.filter((income) => !isVoucher(income)).filter(({ date, monthly }) => (monthly ? monthOf(date) <= month : monthOf(date) === month));

export function monthBalance({ bills, incomes, moves = [], spentCents, unknownCents = 0, month }) {
  const { putCents, takeCents } = movedIn(moves, month);
  const own = monthBills(bills, month);
  const total = (entries) => entries.reduce((all, entry) => all + entry.cents, 0);
  const earned = monthIncomes(incomes, month);
  const [incomeCents, billCents] = [total(earned), total(own)];
  const savings = bills.map((bill) => ({ bill, ...billPlan(bill, `${month}-01`) })).filter(({ monthlyCents }) => monthlyCents);
  const savingCents = savings.reduce((all, { monthlyCents }) => all + monthlyCents, 0);
  // What the earlier months set aside pays its part of the bill. One paid before its month had nothing set aside.
  const savedCents = own.filter(({ bill, paidOn }) => repeatOf(bill) === "year" && !(paidOn && monthOf(paidOn) < month))
    .reduce((all, { bill }) => all + yearShare(bill, month).savedCents, 0);
  return {
    incomes: earned, incomeCents, billCount: own.length, paidCount: own.filter(({ paidOn }) => paidOn).length, billCents, savings, savingCents, savedCents, spentCents, putCents, takeCents,
    leftCents: incomeCents - billCents + savedCents - savingCents - spentCents - unknownCents - putCents + takeCents
  };
}

// What is left of the month over the days still to come, today included, in whole reais.
export function dailyPlan(leftCents, today) {
  const lastDay = daysInMonth(monthOf(today));
  const days = lastDay - Number(today.slice(8)) + 1;
  return { days, lastDay, perDayCents: Math.max(0, Math.floor(leftCents / days / 100) * 100) };
}

// What a month to come already has to pay, counted the way its own balance will count it.
export function committed({ bills, purchases, cards, unknownCents = 0, month }) {
  const sum = (entries) => entries.reduce((all, { cents }) => all + cents, 0);
  const balance = monthBalance({ bills, incomes: [], spentCents: 0, month });
  const billCents = balance.billCents - balance.savedCents;
  const invoiceCents = sum(invoicesIn(purchases, month, cards)) + unknownCents;
  const splitCents = sum(splitIn(purchases, month, cards));
  return { billCents, invoiceCents, splitCents, totalCents: billCents + invoiceCents + splitCents };
}

export const isReserve = ({ name }) => plain(name).split(/[^a-z]+/).some((word) => word === "reserva" || word === "emergencia");

// How many months of expenses the money covers, rounded down to a tenth. Null until the last three months all have purchases.
export function monthsCovered(cents, { bills, purchases }, today) {
  const month = monthOf(today);
  const spent = [-1, -2, -3].map((back) => purchases.filter(({ date }) => monthOf(date) === addMonths(month, back)).reduce((all, { totalCents }) => all + totalCents, 0));
  if (spent.includes(0)) return null;
  const isYearly = (bill) => repeatOf(bill) === "year";
  const { billCents } = monthBalance({ bills: bills.filter((bill) => !isYearly(bill)), incomes: [], spentCents: 0, month });
  const yearlyCents = bills.filter((bill) => isYearly(bill) && !bill.ended).reduce((all, bill) => all + bill.cents, 0);
  const monthlyCents = spent.reduce((all, each) => all + each) / 3 + billCents + yearlyCents / 12;
  return Math.floor(cents * 10 / monthlyCents) / 10;
}

// How much to save per month, in whole reais, counting from next month to the last one.
export function goalPlan({ savedCents, targetCents, until }, today) {
  const missing = targetCents - savedCents;
  if (missing <= 0) return { stage: "reached" };
  const months = monthsBetween(monthOf(today), until);
  if (months < 0) return { stage: "late" };
  return { stage: "saving", perMonthCents: perMonth(missing, Math.max(1, months)) };
}

const spentIn = (purchases, month, lastDay, keyOf = (line) => line.category) => {
  const spent = {};
  for (const purchase of purchases) {
    const { date, lines } = purchase;
    if (monthOf(date) !== month || Number(date.slice(8)) > lastDay) continue;
    for (const line of lines) {
      const key = keyOf(line, purchase);
      spent[key] = (spent[key] ?? 0) + line.cents;
    }
  }
  return spent;
};

// Below this the difference is one coffee, not a change of habit.
const LEAST_EXTRA = 2000;
const LEAST_SHARE = 0.2;

export function againstAverage(purchases, category, today) {
  const day = Number(today.slice(8));
  const [cents, ...before] = [0, -1, -2, -3].map((back) => spentIn(purchases, addMonths(monthOf(today), back), day)[category] ?? 0);
  return { category, cents, averageCents: Math.round(before.reduce((sum, value) => sum + value, 0) / before.length) };
}

// Categories that by this day of the month cost more than usual. It stays quiet until the last three months all have purchases.
export function aboveAverage(purchases, today) {
  const months = new Set(purchases.map(({ date }) => monthOf(date)));
  if (![-1, -2, -3].every((back) => months.has(addMonths(monthOf(today), back)))) return [];
  const extra = ({ cents, averageCents }) => cents - averageCents;
  return Object.keys(spentIn(purchases, monthOf(today), Number(today.slice(8)))).map((category) => againstAverage(purchases, category, today))
    .filter((entry) => entry.averageCents > 0 && extra(entry) >= Math.max(LEAST_EXTRA, entry.averageCents * LEAST_SHARE))
    .sort((a, b) => extra(b) - extra(a));
}

// Totals of up to six months, and what this month spent so far: by category, the largest first, and by the id of who spent it.
export function spendingReport(purchases, today) {
  const month = monthOf(today);
  const first = purchases.map(({ date }) => monthOf(date)).sort()[0] ?? month;
  const count = Math.min(6, Math.max(1, monthsBetween(first, month) + 1));
  const months = Array.from({ length: count }, (_, i) => addMonths(month, i - count + 1));
  const day = Number(today.slice(8));
  return {
    totals: months.map((each) => ({ month: each, cents: purchases.filter(({ date }) => monthOf(date) === each).reduce((all, { totalCents }) => all + totalCents, 0) })),
    categories: Object.entries(spentIn(purchases, month, day)).map(([category, cents]) => ({ category, cents }))
      .filter(({ cents }) => cents > 0).sort((a, b) => b.cents - a.cents),
    byOwner: spentIn(purchases, month, day, (_, { owner }) => owner)
  };
}

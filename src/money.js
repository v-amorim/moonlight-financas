import { addDays, addMonths, dateIn, monthOf, monthsBetween } from "./format.js";

const isPaid = (bill, month) => bill.paid.some((payment) => payment.month === month);
const due = (bill, month) => ({ bill, month, date: dateIn(month, bill.day), cents: bill.cents, paidOn: null });

function monthBills(bills, month) {
  return bills.flatMap((bill) => {
    const payment = bill.paid.find((entry) => entry.month === month);
    if (payment) return [{ ...due(bill, month), cents: payment.cents, paidOn: payment.on }];
    return bill.ended || bill.from > month ? [] : [due(bill, month)];
  });
}

// First what is still due, by date, months left unpaid included; then what was paid; last the bills that start in a later month.
export function listBills(bills, today) {
  const month = monthOf(today);
  const late = bills.filter((bill) => !bill.ended).flatMap((bill) => Array.from({ length: Math.max(0, monthsBetween(bill.from, month)) }, (_, i) => addMonths(bill.from, i))
    .filter((past) => !isPaid(bill, past)).map((past) => due(bill, past)));
  const otherPaid = bills.flatMap((bill) => bill.paid.filter((payment) => payment.month !== month && monthOf(payment.on) === month)
    .map((payment) => ({ ...due(bill, payment.month), cents: payment.cents, paidOn: payment.on })));
  const all = [...late, ...otherPaid, ...monthBills(bills, month)];
  return [
    ...all.filter((entry) => !entry.paidOn).sort((a, b) => a.date.localeCompare(b.date)),
    ...all.filter((entry) => entry.paidOn).sort((a, b) => a.paidOn.localeCompare(b.paidOn)),
    ...bills.filter((bill) => !bill.ended && bill.from > month && !isPaid(bill, bill.from)).map((bill) => due(bill, bill.from)).sort((a, b) => a.date.localeCompare(b.date))
  ];
}

// Unpaid bills that are late or due within a week, which can reach into next month.
export function dueSoon(bills, today) {
  const month = monthOf(today);
  const next = monthBills(bills, addMonths(month, 1));
  return [...listBills(bills, today).filter((entry) => entry.month <= month), ...next]
    .filter((entry) => !entry.paidOn && entry.date <= addDays(today, 7));
}

export const monthIncomes = (incomes, month) => incomes.filter(({ date, monthly }) => (monthly ? monthOf(date) <= month : monthOf(date) === month));

export function monthBalance({ bills, incomes, spentCents, month }) {
  const own = monthBills(bills, month);
  const total = (entries) => entries.reduce((all, entry) => all + entry.cents, 0);
  const earned = monthIncomes(incomes, month);
  const [incomeCents, billCents] = [total(earned), total(own)];
  return { incomes: earned, incomeCents, billCount: own.length, billCents, spentCents, leftCents: incomeCents - billCents - spentCents };
}

// How much to save per month, in whole reais, counting from next month to the last one.
export function goalPlan({ savedCents, targetCents, until }, today) {
  const missing = targetCents - savedCents;
  if (missing <= 0) return { stage: "reached" };
  const months = monthsBetween(monthOf(today), until);
  if (months < 0) return { stage: "late" };
  return { stage: "saving", perMonthCents: Math.ceil(missing / Math.max(1, months) / 100) * 100 };
}

const spentIn = (purchases, month, lastDay) => {
  const spent = {};
  for (const { date, lines } of purchases) {
    if (monthOf(date) !== month || Number(date.slice(8)) > lastDay) continue;
    for (const { category, cents } of lines) spent[category] = (spent[category] ?? 0) + cents;
  }
  return spent;
};

// Totals of up to six months, and each category against the month before, up to the same day in both.
export function spendingReport(purchases, today) {
  const month = monthOf(today);
  const first = purchases.map(({ date }) => monthOf(date)).sort()[0] ?? month;
  const count = Math.min(6, Math.max(1, monthsBetween(first, month) + 1));
  const months = Array.from({ length: count }, (_, i) => addMonths(month, i - count + 1));
  const day = Number(today.slice(8));
  const [now, before] = [spentIn(purchases, month, day), spentIn(purchases, addMonths(month, -1), day)];
  return {
    totals: months.map((each) => ({ month: each, cents: purchases.filter(({ date }) => monthOf(date) === each).reduce((all, { totalCents }) => all + totalCents, 0) })),
    changes: [...new Set([...Object.keys(now), ...Object.keys(before)])].map((category) => ({ category, cents: now[category] ?? 0, beforeCents: before[category] ?? 0 }))
  };
}

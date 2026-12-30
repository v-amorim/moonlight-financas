import { addMonths, dateIn, daysBetween, monthOf } from "./format.js";
import { creditCents, installmentsOf } from "./installments.js";

// From the first purchase of an invoice to the day it is paid: a month open, then about two weeks closed.
const INVOICE_DAYS = 45;
const EARLY_DAYS = 10;
const LATE_DAYS = 35;

// The month of the invoice due closest to the payment, or the payment's own when the house has no card.
function monthPaid(cards, date) {
  const near = cards.flatMap(({ due }) => [-1, 0, 1].map((ahead) => addMonths(monthOf(date), ahead)).map((month) => ({ month, days: Math.abs(daysBetween(dateIn(month, due), date)) })));
  return near.sort((a, b) => a.days - b.days)[0]?.month ?? monthOf(date);
}

// Each charge tells how far it is from a payment, or null when that payment cannot be of it.
function chargesOf(purchases, cards) {
  return purchases.flatMap((purchase) => installmentsOf(purchase, cards).map(({ month, cents }) => {
    const card = cards.find(({ id }) => id === purchase.card);
    return { cents, distance: ({ date }) => {
      if (!card) return [monthOf(date), addMonths(monthOf(date), -1)].includes(month) ? INVOICE_DAYS : null;
      const late = daysBetween(dateIn(month, card.due), date);
      return late >= -EARLY_DAYS && late <= LATE_DAYS ? Math.abs(late) : null;
    } };
  }));
}
const boughtBefore = (day, cents, isAble = () => true) => ({ cents, distance: (payment) => {
  const days = daysBetween(day, payment.date);
  return days >= 0 && days <= INVOICE_DAYS && isAble(payment) ? INVOICE_DAYS + 1 : null;
} });

// The lines of a card's own file that count as spending and are not already a purchase on a card.
function chargesInFile(rows, purchases) {
  const onCard = new Set(purchases.filter((purchase) => creditCents(purchase) > 0).map(({ id }) => id));
  const isCounted = ({ kind, status, record, refundedBy }) => kind === "card" && !refundedBy && (status === "new" || (status === "matched" && !(record.kind === "purchase" && onCard.has(record.id))));
  return rows.filter(isCounted).map(({ entry }) => boughtBefore(entry.date, -entry.cents));
}

// Expenses with no payment told that the statement of those days does not show: that account did not pay them, so the card may have.
function chargesUntold(rows, purchases) {
  const told = new Set(rows.flatMap(({ record, candidates = [] }) => [record, ...candidates.map((candidate) => candidate.record)]).filter(Boolean).flatMap(({ key, same = [] }) => [key, ...same]));
  const starts = new Map();
  for (const { account, entry } of rows) if (!(starts.get(account) < entry.date)) starts.set(account, entry.date);
  return purchases.filter((purchase) => !purchase.payments?.length && !purchase.card && !purchase.installments && !purchase.voucher && !purchase.cash && !told.has(`purchase:${purchase.id}`))
    .map(({ date, totalCents }) => boughtBefore(date, totalCents, ({ account }) => date >= starts.get(account)));
}

// What the bank says was paid on the cards beyond what the house already counts, by the month of the invoice. A charge explains only one payment.
export function unknownPayments({ rows, purchases, settled, cards }) {
  const charges = [...chargesOf(purchases, cards), ...chargesInFile(rows, purchases), ...chargesUntold(rows, purchases.filter(({ id }) => !settled.has(id)))];
  return rows.filter(({ status, kind, record, entry }) => status === "card-payment" && kind !== "card" && entry.cents < 0 && !record)
    .map(({ account, entry }) => ({ account, date: entry.date, cents: -entry.cents })).sort((a, b) => a.date.localeCompare(b.date))
    .map((payment) => {
      let left = payment.cents;
      const able = charges.map((charge) => ({ charge, away: charge.distance(payment) })).filter(({ away }) => away !== null).sort((a, b) => a.away - b.away);
      for (const { charge } of able) {
        const part = Math.min(left, charge.cents);
        charge.cents -= part;
        left -= part;
      }
      return { month: monthPaid(cards, payment.date), cents: left };
    }).filter(({ cents }) => cents > 0);
}

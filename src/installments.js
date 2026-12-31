import { addMonths, dateIn, monthOf } from "./format.js";
import { plain } from "./names.js";

// The first match wins: "Crédito em Loja" is money already paid, while "Crédito Loja" is the store's own card.
const KINDS = [
  ["other", /credito em loja|credito virtual/],
  ["meal", /alimentacao|refeicao/],
  ["pix", /\bpix\b|pagamento instantaneo/],
  ["cash", /dinheiro/],
  ["debit", /debito/],
  ["boleto", /boleto/],
  ["credit", /credito|crediario|cartao da loja|private label/]
];

const sum = (entries) => entries.reduce((all, { cents }) => all + cents, 0);
const paidBy = (kind, { payments = [] }) => sum(payments.filter(({ method }) => methodKind(method) === kind));

export function methodKind(method) {
  const label = plain(method);
  return KINDS.find(([, pattern]) => pattern.test(label))?.[0] ?? "other";
}

// Payments can add up to more than the total, because the change is left out of them.
export function creditCents(purchase) {
  if (!purchase.payments?.length) return purchase.installments || purchase.card ? purchase.totalCents : 0;
  return Math.min(paidBy("credit", purchase), purchase.totalCents);
}

export const cashCents = (purchase) => (purchase.cash ? purchase.totalCents : Math.min(paidBy("cash", purchase), purchase.totalCents));

const mealCentsOf =(purchase) => (purchase.voucher && !purchase.payments?.length ? purchase.totalCents
  : Math.min(paidBy("meal", purchase), purchase.totalCents - creditCents(purchase)));

// The month whose invoice a purchase falls in, named by when it is due. The closing day itself is still in.
export function invoiceMonth({ closes, due }, date) {
  const month = monthOf(date);
  const closing = date <= dateIn(month, closes) ? month : addMonths(month, 1);
  return due > closes ? closing : addMonths(closing, 1);
}

export function installmentsOf(purchase, cards = []) {
  const total = creditCents(purchase);
  if (!total) return [];
  const card = cards.find(({ id }) => id === purchase.card);
  const { count = 1, first: chosen = monthOf(purchase.date) } = purchase.installments ?? {};
  const first = card ? invoiceMonth(card, purchase.date) : chosen;
  const base = Math.floor(total / count);
  return Array.from({ length: count }, (_, i) => ({ month: addMonths(first, i), number: i + 1, count, cents: i ? base : total - base * (count - 1) }));
}

const installmentsIn = (purchases, month, cards) => purchases.flatMap((purchase) => installmentsOf(purchase, cards)
  .filter((installment) => installment.month === month)
  .map(({ number, count, cents }) => ({ purchase, number, count, cents })));

// Installments of a purchase whose card nobody chose.
export const splitIn = (purchases, month, cards = []) => installmentsIn(purchases, month, cards)
  .filter(({ count, purchase }) => count > 1 && !cards.some(({ id }) => id === purchase.card));

// What each card charges in the month.
export function invoicesIn(purchases, month, cards) {
  const entries = installmentsIn(purchases, month, cards);
  return cards.map((card) => {
    const own = entries.filter(({ purchase }) => purchase.card === card.id);
    return { card, date: dateIn(month, card.due), cents: sum(own), entries: own };
  });
}

// The balance counts only the month's installment; the cap and the month's spending count the whole purchase on its day.
export function balanceSpent(purchases, month, cards = []) {
  const bought = purchases.filter(({ date }) => monthOf(date) === month);
  const mealCents = bought.reduce((all, purchase) => all + mealCentsOf(purchase), 0);
  const directCents = bought.reduce((all, purchase) => all + purchase.totalCents - creditCents(purchase), 0) - mealCents;
  return { spentCents: directCents + sum(installmentsIn(purchases, month, cards)), mealCents };
}

// The month's purchases that no invoice and no installment line shows.
export function loosePurchases(purchases, month, cards) {
  const charged = installmentsIn(purchases, month, cards).filter(({ count, purchase }) => count === 1 && !cards.some(({ id }) => id === purchase.card));
  return purchases.filter((purchase) => charged.some((entry) => entry.purchase === purchase)
    || (monthOf(purchase.date) === month && purchase.totalCents > creditCents(purchase) + mealCentsOf(purchase)));
}

export function upcoming(purchases, month, count) {
  return Array.from({ length: count }, (_, i) => {
    const ahead = addMonths(month, i + 1);
    const entries = installmentsIn(purchases, ahead);
    return { month: ahead, cents: sum(entries), entries };
  });
}

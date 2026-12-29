import { addMonths, monthOf } from "./format.js";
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
  if (!purchase.payments?.length) return purchase.installments ? purchase.totalCents : 0;
  return Math.min(paidBy("credit", purchase), purchase.totalCents);
}

const mealCentsOf = (purchase) => Math.min(paidBy("meal", purchase), purchase.totalCents - creditCents(purchase));

export function installmentsOf(purchase) {
  const total = creditCents(purchase);
  if (!total) return [];
  const { count, first } = purchase.installments ?? { count: 1, first: monthOf(purchase.date) };
  const base = Math.floor(total / count);
  return Array.from({ length: count }, (_, i) => ({ month: addMonths(first, i), number: i + 1, count, cents: i ? base : total - base * (count - 1) }));
}

const installmentsIn = (purchases, month) => purchases.flatMap((purchase) => installmentsOf(purchase)
  .filter((installment) => installment.month === month)
  .map(({ number, count, cents }) => ({ purchase, number, count, cents })));

export const splitIn = (purchases, month) => installmentsIn(purchases, month).filter(({ count }) => count > 1);

// The balance counts only the month's installment; the cap and the month's spending count the whole purchase on its day.
export function balanceSpent(purchases, month) {
  const bought = purchases.filter(({ date }) => monthOf(date) === month);
  const mealCents = bought.reduce((all, purchase) => all + mealCentsOf(purchase), 0);
  const directCents = bought.reduce((all, purchase) => all + purchase.totalCents - creditCents(purchase), 0) - mealCents;
  return { spentCents: directCents + sum(installmentsIn(purchases, month)), mealCents };
}

export function upcoming(purchases, month, count) {
  return Array.from({ length: count }, (_, i) => {
    const ahead = addMonths(month, i + 1);
    const entries = installmentsIn(purchases, ahead);
    return { month: ahead, cents: sum(entries), entries };
  });
}

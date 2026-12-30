import { addMonths, dateIn, monthOf, monthsBetween } from "./format.js";
import { creditCents } from "./installments.js";
import { plain } from "./names.js";

export const OTHER_INCOME = "Outra";
const VOUCHERS = { "Vale alimentação": /alimentacao/, "Vale refeição": /refeicao/ };
export const INCOME_TYPES = ["Salário", ...Object.keys(VOUCHERS), "Bônus", "Hora extra", OTHER_INCOME];

// An income's name is its type, and any other name is one the person typed.
export const typeOf = (name) => (INCOME_TYPES.includes(name) ? name : OTHER_INCOME);
export const isVoucher = ({ name }) => name in VOUCHERS;

const paidWith = (name, { payments = [] }) => payments.filter(({ method }) => VOUCHERS[name].test(plain(method))).reduce((all, { cents }) => all + cents, 0);

// The vouchers that may have paid: any for an expense typed as paid with one, and for a note only those of the kind it names.
export function vouchersFor(purchase, vouchers) {
  if (!purchase.payments?.length) return purchase.voucher ? vouchers : [];
  return vouchers.filter(({ name }) => paidWith(name, purchase) > 0);
}

// The one that paid: the chosen one, or the only one there is.
export function voucherOf(purchase, vouchers, name) {
  const able = vouchersFor(purchase, vouchers).filter((voucher) => !name || voucher.name === name);
  return able.find(({ id }) => id === purchase.voucher) ?? (able.length === 1 && purchase.payments?.length ? able[0] : undefined);
}

function centsFrom(purchase, voucher, vouchers) {
  if (voucherOf(purchase, vouchers, voucher.name) !== voucher) return 0;
  return purchase.payments?.length ? Math.min(paidWith(voucher.name, purchase), purchase.totalCents - creditCents(purchase)) : purchase.totalCents;
}

function creditDays({ date, monthly }, today) {
  if (!monthly) return [date];
  const count = Math.max(0, monthsBetween(monthOf(date), monthOf(today)) + 1);
  return Array.from({ length: count }, (_, i) => dateIn(addMonths(monthOf(date), i), Number(date.slice(8))));
}

// What came in and went out from the day the balance was typed up to today, that day included.
function changeSince(from, voucher, { purchases, vouchers, today }) {
  const isIn = (date) => date >= from && date <= today;
  const credits = creditDays(voucher, today).filter(isIn).length * voucher.cents;
  return credits - purchases.filter(({ date }) => isIn(date)).reduce((all, purchase) => all + centsFrom(purchase, voucher, vouchers), 0);
}

export const voucherCents = (voucher, house) => (voucher.balance ? voucher.balance.cents + changeSince(voucher.balance.date, voucher, house) : 0);

// The typed balance is today's, so what this day already moved is taken off it: a new monthly value then leaves the past alone.
export const startBalance = (voucher, cents, house) => ({ date: house.today, cents: cents - changeSince(house.today, voucher, house) });

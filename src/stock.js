import { addDays, daysBetween } from "./format.js";

const SOON = 7;
export const FORGOTTEN_DAYS = 90;

export function mergeSameDay(entries) {
  const byDay = new Map();
  for (const { date, amount } of entries) byDay.set(date, (byDay.get(date) ?? 0) + amount);
  return [...byDay].map(([date, amount]) => ({ date, amount })).sort((a, b) => a.date.localeCompare(b.date));
}

// How much is used per day, from every purchase whose end is known: the day it ran out, or the next purchase.
export function usePerDay(entries, endings) {
  let amount = 0;
  let days = 0;
  entries.forEach((entry, i) => {
    const next = entries[i + 1]?.date ?? "9999";
    const end = endings.find((date) => date >= entry.date && date <= next) ?? entries[i + 1]?.date;
    if (!end) return;
    amount += entry.amount;
    days += Math.max(1, daysBetween(entry.date, end));
  });
  return days ? amount / days : null;
}

export function readStock({ products, entries, endings }, today) {
  const stock = { out: [], soon: [], home: [] };
  for (const product of products) {
    const own = entries.filter((entry) => entry.productId === product.id).sort((a, b) => a.date.localeCompare(b.date));
    if (!own.length) continue;
    const unit = own.at(-1).unit;
    const bought = mergeSameDay(own.filter((entry) => entry.unit === unit));
    const ended = endings.filter((ending) => ending.productId === product.id).map((ending) => ending.date).sort();
    const last = bought.at(-1);

    if (ended.length && ended.at(-1) >= last.date) {
      stock.out.push({ product, boughtOn: last.date, daysLeft: 0 });
      continue;
    }
    const rate = usePerDay(bought, ended);
    const daysLeft = rate === null ? null : daysBetween(today, addDays(last.date, Math.round(last.amount / rate)));
    // Something the house stopped buying is not something it lacks.
    if (daysBetween(last.date, today) > FORGOTTEN_DAYS && !(daysLeft > 0)) continue;
    stock[daysLeft !== null && daysLeft <= SOON ? "soon" : "home"].push({ product, boughtOn: last.date, daysLeft });
  }
  const byEnd = (a, b) => (a.daysLeft ?? Infinity) - (b.daysLeft ?? Infinity) || a.product.name.localeCompare(b.product.name);
  for (const list of Object.values(stock)) list.sort(byEnd);
  return stock;
}

import { STOCKED } from "./categories.js";
import { fromDocuments } from "./documents.js";
import { daysBetween } from "./format.js";
import { mergeSameDay, usePerDay } from "./stock.js";
import { createStore } from "./store.js";

export const RISE_FLOOR = 0.05;
export const SURE_PURCHASES = 4;
export const FORGOTTEN_DAYS = 90;
const MONTH_DAYS = 30;

const houseOf = (store) => fromDocuments(store.documents());
const oldestFirst = (entries) => [...entries].sort((a, b) => a.date.localeCompare(b.date));
const total = (entries, field) => entries.reduce((sum, entry) => sum + entry[field], 0);

// A note without the pack size counts the whole pack as one "un", which does not compare with a price per roll.
const measureOf = ({ unit, amount, quantity }) => (unit === "un" && amount === quantity ? "pack" : unit);
const isPriced = ({ productId, fullCents, amount }) => productId && fullCents > 0 && amount > 0;
const isAlike = (a, b) => a.productId === b.productId && measureOf(a) === measureOf(b);
const pricePer = (lines) => total(lines, "fullCents") / total(lines, "amount") * (lines[0].unit === "un" ? 1 : 1000);

// Saving into a copy applies the store's own rules for a corrected name, which also move that item's past purchases.
function savedCopy(draft, store) {
  const copy = createStore(houseOf(store));
  copy.saveReceipt(draft);
  return oldestFirst(copy.purchases());
}

// A name typed in the draft has no product yet, so its past is still under the product it had.
function currentProductId(store, name, { id, lines }, alike) {
  return store.findProduct(name)?.id ?? store.purchase(id).lines[lines.findIndex(alike)].productId;
}

function comparePrice(line, bought, earlier, store) {
  const alike = (other) => isPriced(other) && isAlike(other, line);
  const before = earlier.findLast(({ lines }) => lines.some(alike));
  if (!before) return [];
  const now = bought.lines.filter(alike);
  const beforePrice = pricePer(before.lines.filter(alike));
  const nowPrice = pricePer(now);
  return [{
    name: line.name, productId: currentProductId(store, line.name, before, alike), unit: line.unit,
    nowCents: Math.round(nowPrice), beforeCents: Math.round(beforePrice), store: before.store, date: before.date,
    extraCents: Math.round(total(now, "fullCents") * (1 - beforePrice / nowPrice))
  }];
}

function comparePrices(draft, store) {
  const purchases = savedCopy(draft, store);
  const bought = purchases.findLast(({ id }) => id === draft.receipt.key);
  const earlier = purchases.filter(({ date }) => date < bought.date);
  const priced = bought.lines.filter(isPriced);
  const distinct = priced.filter((line, i) => priced.findIndex((other) => isAlike(other, line)) === i);
  return distinct.flatMap((line) => comparePrice(line, bought, earlier, store));
}

export function priceRises(draft, store) {
  const rises = comparePrices(draft, store)
    .filter(({ nowCents, beforeCents }) => (nowCents - beforeCents) / beforeCents >= RISE_FLOOR)
    .sort((a, b) => b.extraCents - a.extraCents);
  return rises.filter(({ name }, i) => rises.findIndex((other) => other.name === name) === i);
}

export function priceDifference(draft, store) {
  const compared = comparePrices(draft, store);
  return { cents: total(compared, "extraCents"), items: new Set(compared.map(({ name }) => name)).size };
}

const linesOf = ({ id }, { purchases }, today) => oldestFirst(purchases).filter(({ date }) => date <= today)
  .flatMap(({ date, lines }) => lines.filter((line) => line.productId === id).map((line) => ({ ...line, date })));
const marksOf = ({ id }, { restocks }, today) => restocks.filter(({ productId, date }) => productId === id && date <= today);

function middleAmount(entries) {
  const amounts = entries.map(({ amount }) => amount).sort((a, b) => a - b);
  return amounts[Math.floor((amounts.length - 1) / 2)];
}

function costOf(product, house, today) {
  if (!STOCKED.has(product?.category)) return null;
  const lines = linesOf(product, house, today);
  const alike = lines.filter((line) => isAlike(line, lines.at(-1)));
  // Comprei copies the amount of a purchase, so the amount tells which measure it belongs to.
  const marks = marksOf(product, house, today).filter((mark) => alike.some(({ unit, amount }) => unit === mark.unit && amount === mark.amount));
  const bought = mergeSameDay([...alike, ...marks]);
  const endings = house.endings.filter(({ productId }) => productId === product.id).map(({ date }) => date).sort();
  const rate = usePerDay(bought, endings);
  const priced = alike.filter(isPriced);
  if (rate === null || !priced.length) return null;
  const price = pricePer(priced.filter(({ date }) => date === priced.at(-1).date));
  return {
    days: Math.max(1, Math.round(middleAmount(bought) / rate)),
    perMonthCents: Math.round(rate * MONTH_DAYS * price / (priced[0].unit === "un" ? 1 : 1000)),
    purchases: bought.length, isRough: bought.length < SURE_PURCHASES
  };
}

export function itemCost(productId, store, today) {
  const house = houseOf(store);
  return costOf(house.products.find(({ id }) => id === productId), house, today);
}

function isForgotten(product, house, today) {
  const last = oldestFirst([...linesOf(product, house, today), ...marksOf(product, house, today)]).at(-1);
  return !last || daysBetween(last.date, today) > FORGOTTEN_DAYS;
}

export function heaviest(store, today, count) {
  const house = houseOf(store);
  return house.products.filter((product) => !isForgotten(product, house, today))
    .flatMap((product) => {
      const cost = costOf(product, house, today);
      return cost ? [{ productId: product.id, name: product.name, category: product.category, ...cost }] : [];
    })
    .sort((a, b) => b.perMonthCents - a.perMonthCents || a.name.localeCompare(b.name))
    .slice(0, count);
}

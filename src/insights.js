import { STOCKED } from "./categories.js";
import { fromDocuments } from "./documents.js";
import { daysBetween } from "./format.js";
import { FORGOTTEN_DAYS, mergeSameDay, usePerDay } from "./stock.js";
import { createStore } from "./store.js";

export const RISE_FLOOR = 0.05;
export const SURE_PURCHASES = 4;
const MONTH_DAYS = 30;
const SHORT_CYCLES = { least: 2, of: 3 };
const SHOWN = 2;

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
  .flatMap(({ date, store: place, lines }) => lines.filter((line) => line.productId === id).map((line) => ({ ...line, date, place })));
const marksOf = ({ id }, { restocks }, today) => restocks.filter(({ productId, date }) => productId === id && date <= today);

const middleOf = (numbers) => [...numbers].sort((a, b) => a - b)[Math.floor((numbers.length - 1) / 2)];
const middleAmount = (entries) => middleOf(entries.map(({ amount }) => amount));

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

const packOf = ({ amount, quantity, unit }) => ({ amount: amount / quantity, unit });

// The shop whose last price beats every other shop's last price.
function cheaperShop(product, house, today) {
  const recent = linesOf(product, house, today).filter((line) => isPriced(line) && daysBetween(line.date, today) <= FORGOTTEN_DAYS);
  const last = recent.at(-1);
  const shops = [...Map.groupBy(recent.filter((line) => isAlike(line, last)), ({ place }) => place)]
    .map(([place, lines]) => ({ place, price: pricePer(lines.filter(({ date }) => date === lines.at(-1).date)) })).sort((a, b) => a.price - b.price);
  const [best, second] = shops;
  if (!second || (second.price - best.price) / second.price < RISE_FLOOR) return null;
  const size = packOf(last);
  const lessFor = (amount) => Math.round((second.price - best.price) * amount / (last.unit === "un" ? 1 : 1000));
  return { place: best.place, size, lessCents: lessFor(size.amount), savedCents: lessFor(last.amount) };
}

// How much would last until the next purchase, for what ran out before it at least twice in the last three times.
function biggerAmount(product, house, today) {
  const lines = linesOf(product, house, today);
  const last = lines.at(-1);
  if (!last || last.soldBy.toLowerCase() === "kg") return null;
  const bought = mergeSameDay(lines.filter((line) => isAlike(line, last)));
  const endings = house.endings.filter(({ productId }) => productId === product.id).map(({ date }) => date).sort();
  const cycles = bought.slice(1).map(({ date }, i) => ({ from: bought[i].date, to: date, days: daysBetween(bought[i].date, date) }));
  const ranOut = cycles.slice(-SHORT_CYCLES.of).filter(({ from, to }) => endings.some((date) => date > from && date < to));
  if (ranOut.length < SHORT_CYCLES.least) return null;
  const pack = packOf(last).amount;
  const count = Math.round(bought.at(-1).amount / pack);
  const needed = Math.ceil(usePerDay(bought, endings) * middleOf(cycles.map(({ days }) => days)) / pack);
  return needed > count ? { count, better: Math.min(needed, count * 2) } : null;
}

// Only about what is on the shopping list, the biggest saving first.
export function suggestions(store, today) {
  const house = houseOf(store);
  const products = store.shoppingList(today).map(({ name }) => store.findProduct(name)).filter(Boolean);
  const about = (read) => products.flatMap((product) => {
    const found = read(product, house, today);
    return found ? [{ productId: product.id, name: product.name, category: product.category, ...found }] : [];
  });
  return {
    shops: about(cheaperShop).sort((a, b) => b.savedCents - a.savedCents).slice(0, SHOWN),
    amounts: about(biggerAmount).slice(0, SHOWN)
  };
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

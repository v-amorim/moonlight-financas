import { guessCategory } from "./categories.js";
import { betterName, plain, soldUnit, stockAmount } from "./names.js";

// How the house becomes documents, one per record, so two devices changing different records never overwrite each other.
const byId = { id: (entry) => entry.id };
const byDay = { id: ({ productId, date }) => `${productId} ${date}` };

// A category that changed its name keeps the first one in the records, so a device with an older app still knows it.
const STORED = { "Comidas e lanches": "Lanches" };
const SHOWN = Object.fromEntries(Object.entries(STORED).map(([shown, stored]) => [stored, shown]));
const renamed = (name, names) => names[name] ?? name;
function withNames(entry, names) {
  const { category, lines, store } = entry;
  return {
    ...entry, ...(category && { category: renamed(category, names) }),
    ...(lines && { lines: lines.map((line) => ({ ...line, category: renamed(line.category, names) })) }),
    // An expense with no shop is called by its category.
    ...(store && store === lines?.[0]?.category && { store: renamed(store, names) })
  };
}
const byCategory = { ...byId, write: (entry) => withNames(entry, STORED), read: (entry) => withNames(entry, SHOWN) };

// A purchase saved before the unit was read right took what was sold by weight for a count.
function withUnits(line) {
  const soldBy = line.soldBy && soldUnit(line.soldBy);
  if (soldBy === line.soldBy) return line;
  return { ...line, soldBy, ...(plain(soldBy) === "kg" && stockAmount({ quantity: line.quantity, unit: soldBy }, null)) };
}
const purchases = { ...byCategory, read(entry) {
  const purchase = byCategory.read(entry);
  return { ...purchase, lines: purchase.lines.map(withUnits) };
} };

const LISTS = {
  products: byCategory, purchases, bills: byId, incomes: byId, goals: byId, cards: byId, restocks: byId,
  endings: byDay, statements: byId, decisions: byCategory, payments: byCategory, people: byId, boxes: byId, moves: byId,
  added: { id: (name) => name, write: (name) => ({ name }), read: ({ name }) => name },
  cart: { id: ({ name }) => name }
};
const MAPS = { links: "link", caps: "cents", codes: "item" };
export const KINDS = [...Object.keys(LISTS), ...Object.keys(MAPS)];
const SEALED = new Set(["caps", "bills", "incomes", "goals", "cards", "statements", "decisions", "payments", "people", "boxes", "moves"]);

const kindOf = (path) => path.split("/")[0];
export const isSealed = (path) => SEALED.has(kindOf(path));

// A name can hold a slash, which would split the path.
const pathOf = (kind, id) => `${kind}/${encodeURIComponent(id)}`;

export function toDocuments({ sealed, ...data }) {
  const house = { ...data, ...sealed };
  const lists = Object.entries(LISTS).flatMap(([kind, { id, write = (entry) => entry }]) =>
    house[kind].map((entry) => [pathOf(kind, id(entry)), write(entry)]));
  const maps = Object.entries(MAPS).flatMap(([kind, field]) =>
    Object.entries(house[kind]).map(([name, value]) => {
      const key = kind === "caps" ? renamed(name, STORED) : name;
      return [pathOf(kind, key), { key, [field]: value }];
    }));
  return new Map([...lists, ...maps]);
}

// A product saved while the app did not know a short word of the note gets its full name, and leaves the default category when the full name tells a better one.
function withFullNames({ products, purchases, links, ...house }) {
  const raws = new Map(products.map(({ id }) => [id, []]));
  for (const { productId, raw } of Object.values(links)) raws.get(productId)?.push(raw);
  const taken = new Set(products.map(({ name }) => plain(name)));
  const fixed = new Map();
  // In one order on every device, since only the first of two products can take a name.
  for (const { id, name, category } of [...products].sort((a, b) => a.id.localeCompare(b.id))) {
    const better = betterName(name, () => raws.get(id));
    if (!better || (plain(better) !== plain(name) && taken.has(plain(better)))) continue;
    taken.add(plain(better));
    fixed.set(id, { name: better, category: category === "Mercado" ?guessCategory(better) : category });
  }
  const fix = (entry, id) => (fixed.has(id) ? { ...entry, ...fixed.get(id) } : entry);
  return {
    ...house, links, products: products.map((product) => fix(product, product.id)),
    purchases: purchases.map((purchase) => ({ ...purchase, lines: purchase.lines.map((line) => fix(line, line.productId)) }))
  };
}

export function fromDocuments(documents) {
  const house = Object.fromEntries([...Object.keys(LISTS).map((kind) => [kind, []]), ...Object.keys(MAPS).map((kind) => [kind, {}])]);
  for (const [path, value] of documents) {
    const kind = kindOf(path);
    if (kind in MAPS) house[kind][kind === "caps" ? renamed(value.key, SHOWN) : value.key] = value[MAPS[kind]];
    else house[kind].push((LISTS[kind].read ?? ((entry) => entry))(value));
  }
  const named = withFullNames(house);
  const part = (isIn) => Object.fromEntries(Object.entries(named).filter(([kind]) => SEALED.has(kind) === isIn));
  return { ...part(false), sealed: part(true) };
}

// Firestore returns fields in its own order, so equality ignores the order.
function same(a, b) {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || !a || !b) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((key) => key in b && same(a[key], b[key]));
}

// What to write to go from one set of documents to the other. A null value deletes.
export function changes(before, after) {
  const written = [...after].filter(([path, value]) => !before.has(path) || !same(before.get(path), value));
  const deleted = [...before.keys()].filter((path) => !after.has(path)).map((path) => [path, null]);
  return [...written, ...deleted];
}

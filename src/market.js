import { cleanName, plain, stockAmount } from "./names.js";

const PER_PRICE = { un: 1, g: 1000, ml: 1000 };
const isWeighed = ({ unit }) => unit !== "un";
export const isScaleCode = (ean) => ean?.startsWith("2") ?? false;
const sum = (list, read) => list.reduce((total, entry) => total + read(entry), 0);
const divideHalfUp = (value, by) => Math.floor((2 * value + by) / (2 * by));

// A name that is only a brand cleans to nothing, so it stays as typed.
const nameKey = (name) => plain(cleanName(name).name || name.trim());

export const emptyCart = () => ({ lines: [], before: null });

const withLines = (cart, lines) => ({ lines, before: cart.lines });

const toPack = ({ quantity, labelCents = null }) => ({ amount: quantity, cents: labelCents });

function newLine({ id, name, productId = null, ean = null, quantity, unit, unitCents, promo = null, addedAt, labelCents }) {
  const line = { id, name, productId, ean, quantity, unit, unitCents, promo, addedAt };
  return isWeighed(line) ? { ...line, packs: [toPack({ quantity, labelCents })] } : line;
}

function raise(line, item) {
  const raised = { ...line, quantity: line.quantity + item.quantity, promo: item.promo ?? line.promo };
  return isWeighed(line) ? { ...raised, packs: [...line.packs, toPack(item)] } : raised;
}

const isSameProduct = (a, b) => (a.productId && b.productId ? a.productId === b.productId : nameKey(a.name) === nameKey(b.name));
const isSameEan = (a, b) => Boolean(a.ean) && a.ean === b.ean;
const isOtherEan = (a, b) => [a, b].every(({ ean }) => ean && !isScaleCode(ean)) && a.ean !== b.ean;

function joins(line, item) {
  if (line.unit !== item.unit) return false;
  if (isSameEan(line, item)) return true;
  return isSameProduct(line, item) && !isOtherEan(line, item) && line.unitCents === item.unitCents;
}

export function addItem(cart, item) {
  const known = cart.lines.find((line) => isSameEan(line, item) && joins(line, item)) ?? cart.lines.find((line) => joins(line, item));
  if (!known) {
    const line = newLine(item);
    const alike = cart.lines.find((other) => isSameProduct(other, item));
    return { cart: withLines(cart, [...cart.lines, line]), line, outcome: "added", alikeId: alike?.id ?? null, otherUnitCents: null };
  }
  const line = raise(known, item);
  return {
    cart: withLines(cart, cart.lines.map((other) => (other === known ? line : other))), line, outcome: "raised", alikeId: null,
    otherUnitCents: item.unitCents === known.unitCents ? null : item.unitCents
  };
}

export const removeLine = (cart, id) => withLines(cart, cart.lines.filter((line) => line.id !== id));

export function changeQuantity(cart, id, quantity) {
  if (quantity <= 0) return removeLine(cart, id);
  const change = (line) => ({ ...line, quantity, ...(isWeighed(line) && { packs: [toPack({ quantity })] }) });
  return withLines(cart, cart.lines.map((line) => (line.id === id ? change(line) : line)));
}

export function changeLine(cart, id, { quantity, unitCents }) {
  const next = quantity === undefined ? cart : changeQuantity(cart, id, quantity);
  return withLines(cart, next.lines.map((line) => (line.id === id ? { ...line, unitCents } : line)));
}

export const undoLast = (cart) => (cart.before ? { lines: cart.before, before: null } : cart);

const priceAt = ({ unitCents, promo }, quantity) => (promo?.kind === "club" && quantity >= promo.from ? promo.unitCents : unitCents);

function offerAt(line, quantity) {
  const { unit, unitCents, promo } = line;
  if (isWeighed(line)) return divideHalfUp(quantity * priceAt(line, quantity), PER_PRICE[unit]);
  if (promo?.kind === "take-pay") return (quantity - Math.floor(quantity / promo.take) * (promo.take - promo.pay)) * unitCents;
  if (promo?.kind === "second-off") {
    const pairs = Math.floor(quantity / 2);
    return (quantity - pairs) * unitCents + pairs * divideHalfUp(unitCents * (100 - promo.percent), 100);
  }
  return quantity * priceAt(line, quantity);
}

export function lineCents(line) {
  if (!isWeighed(line)) return offerAt(line, line.quantity);
  const price = priceAt(line, line.quantity);
  return sum(line.packs, ({ amount, cents }) => cents ?? divideHalfUp(amount * price, PER_PRICE[line.unit]));
}

export const cartTotal = (cart) => sum(cart.lines, lineCents);

const isIn = (lines, wanted) => lines.some((line) => isSameProduct(line, wanted));

// A ticked item was put in the cart by hand.
export const missing = (list, cart) => list.filter((item) => !item.ticked && !isIn(cart.lines, item));

export function forgotten(stock, cart, list = []) {
  const taken = [...cart.lines, ...list];
  return [...stock.out, ...stock.soon].filter(({ product }) => !isIn(taken, { productId: product.id, name: product.name }));
}

function hasCheckDigit(code) {
  const digits = [...code].map(Number).reverse();
  return sum(digits.map((digit, i) => digit * (i % 2 ? 3 : 1)), (value) => value) % 10 === 0;
}

const isEan = (code) => /^[1-9]\d{12}$/.test(code) && hasCheckDigit(code);
export const readProduct = (text) => (/^(\d{8}|\d{13})$/.test(text) && hasCheckDigit(text) ? { ean: text } : null);
const withoutZeros = (code) => code.replace(/^0+/, "");

// The code comes right after the 2 and the value right before the check digit. What is between them is the store's own filler.
export function readWeighedCode(ean, { codeDigits, valueDigits, holds }) {
  if (!isEan(ean) || !isScaleCode(ean)) return null;
  const value = Number(ean.slice(12 - valueDigits, 12));
  return { code: ean.slice(1, 1 + codeDigits), ...(holds === "price" ? { cents: value } : { grams: value }) };
}

const SAME_NAME = 0.85;
const ALIKE_NAME = 0.45;
const SHORTENED_WORD = 0.6;
const SHORTEST_WORD = 3;
const LINKING_WORDS = new Set(["a", "da", "de", "do", "e", "em", "para"]);

function shortens(short, long) {
  if (short.length < SHORTEST_WORD || short.length >= long.length || short[0] !== long[0]) return false;
  let at = 0;
  for (const letter of long) if (letter === short[at]) at++;
  return at === short.length;
}

function readWords(name) {
  const { size } = cleanName(name);
  return { size, words: nameKey(name).split(" ").filter((word) => !LINKING_WORDS.has(word)) };
}

const isOtherSize = (a, b) => Boolean(a.size && b.size) && (a.size.unit !== b.size.unit || a.size.amount !== b.size.amount);

// A word left without a match on each side is a flavour or a kind, so those names are never surely the same.
function compareWords(a, b) {
  const left = [...b.words];
  const without = (words, matches) => words.filter((word) => {
    const at = left.findIndex((candidate) => matches(word, candidate));
    if (at >= 0) left.splice(at, 1);
    return at < 0;
  });
  const inexact = without(a.words, (word, candidate) => word === candidate);
  const unmatched = without(inexact, (word, candidate) => shortens(word, candidate) || shortens(candidate, word));
  const sized = a.size && b.size ? 1 : 0;
  const otherSize = isOtherSize(a, b);
  const shared = a.words.length - inexact.length + (inexact.length - unmatched.length) * SHORTENED_WORD + (otherSize ? 0 : sized);
  const score = 2 * shared / (a.words.length + b.words.length + 2 * sized);
  return { score, alike: score >= ALIKE_NAME, same: score >= SAME_NAME && !otherSize && !(unmatched.length && left.length) };
}

export const compareNames = (one, other) => compareWords(readWords(one), readWords(other));

const CENT_SLACK = 1;
const SCALE_SLACK = 10;
const LINKED = 10000;

function groupBy(list, keyOf, join) {
  const groups = new Map();
  list.forEach((entry, i) => {
    const key = keyOf(entry) ?? i;
    groups.set(key, groups.has(key) ? join(groups.get(key), entry) : entry);
  });
  return [...groups.values()];
}

const joinEntries = (a, b) => ({
  ...a, quantity: a.quantity + b.quantity, cents: a.cents + b.cents, unitCents: a.unitCents === b.unitCents ? a.unitCents : null,
  ...Object.fromEntries(["ids", "codes", "names", "read", "parts"].map((key) => [key, [...a[key], ...b[key]]]))
});

const productKey = ({ productId, unit, unitCents, promo = null }) => (productId && unitCents !== null ? JSON.stringify([productId, unit, unitCents, promo]) : null);

const readBought = (cart) => groupBy(cart.lines.map((line) => ({
  ids: [line.id], codes: line.ean ? [line.ean] : [], names: [line.name], read: [readWords(line.name)], productId: line.productId, promo: line.promo,
  quantity: line.quantity, unit: line.unit, unitCents: line.unitCents, cents: lineCents(line),
  parts: isWeighed(line) ? line.packs.map(({ amount }) => amount) : [line.quantity]
})), productKey, joinEntries);

function readCharged(items, productOf) {
  const charges = items.map((item, i) => {
    const { amount, unit } = stockAmount(item, null);
    const perUnit = stockAmount({ quantity: 1, unit: item.unit }, null).amount;
    return {
      ids: [i], codes: item.code ? [item.code] : [], names: [item.name], read: [readWords(item.name)], productId: productOf(item) ?? null,
      quantity: amount, unit, unitCents: Math.round(item.unitPrice * 100 * PER_PRICE[unit] / perUnit), cents: item.totalCents, parts: [amount]
    };
  });
  const byCode = groupBy(charges, ({ codes, names, unit }) => JSON.stringify([codes, plain(names[0]), unit]), joinEntries);
  return groupBy(byCode, productKey, joinEntries);
}

function readLink(line, charge, layout) {
  const known = line.codes.map((ean) => (layout && readWeighedCode(ean, layout)?.code) || ean);
  if (known.some((code) => charge.codes.some((other) => withoutZeros(code) === withoutZeros(other)))) return "same";
  if (line.productId && charge.productId) return line.productId === charge.productId ? "same" : "other";
  const areEans = (codes) => codes.some((code) => isEan(code) && !isScaleCode(code));
  return areEans(line.codes) && areEans(charge.codes) ? "other" : null;
}

function bestName(line, charge) {
  const compared = line.read.flatMap((one) => charge.read.map((other) => compareWords(one, other)));
  return compared.reduce((best, other) => (other.score > best.score ? other : best));
}

// The difference of a pair in three parts: a promotion the item does not show, another price, another quantity.
function splitMoney(line, charge) {
  const slack = CENT_SLACK * charge.ids.length;
  const isNear = (cents) => Math.abs(charge.cents - cents) <= slack;
  const sameTotal = isNear(line.cents);
  if (line.unit !== charge.unit) return { sameTotal, comparable: false, samePrice: false, sameQuantity: false };
  const off = charge.quantity - line.quantity;
  const offer = off ? offerAt(line, charge.quantity) : line.cents;
  const shelf = Math.max(offer, offerAt({ ...line, promo: null }, charge.quantity));
  const samePrice = isNear(offer) || isNear(shelf);
  const promoCents = !isNear(offer) && charge.cents >= shelf - slack ? shelf - offer : 0;
  return {
    sameTotal, comparable: true, samePrice, sameQuantity: Math.abs(off) <= (isWeighed(line) ? SCALE_SLACK : 0), off,
    promoCents, priceCents: samePrice ? 0 : charge.cents - offer - promoCents, quantityCents: offer - line.cents
  };
}

function readPair(line, charge, layout) {
  const link = readLink(line, charge, layout);
  const name = bestName(line, charge);
  const money = splitMoney(line, charge);
  const agrees = money.sameTotal || (money.samePrice && money.sameQuantity);
  const agreement = agrees ? 1 : (Number(money.samePrice) + Number(money.sameQuantity)) / 2;
  const isPossible = link === "same" || (link === null && (name.alike || agrees));
  return {
    line, charge, money, agrees, isAlike: link === "same" || (link === null && name.alike), isSame: link === "same" || (link === null && name.same),
    score: isPossible ? name.score + agreement + (link === "same" ? LINKED : 0) : -1
  };
}

// The Hungarian method: the set of pairs with the highest sum. Each row also has a column of its own worth zero, which means no pair.
export function assign(scores) {
  const rows = scores.length;
  const width = (scores[0]?.length ?? 0) + rows;
  const cost = (row, column) => -(scores[row - 1][column - 1] ?? 0);
  const rowOf = Array(width + 1).fill(0);
  const rowPrice = Array(rows + 1).fill(0);
  const columnPrice = Array(width + 1).fill(0);
  for (let row = 1; row <= rows; row++) {
    const least = Array(width + 1).fill(Infinity);
    const from = Array(width + 1).fill(0);
    const seen = new Set();
    let column = 0;
    rowOf[0] = row;
    while (rowOf[column]) {
      seen.add(column);
      const current = rowOf[column];
      let next = 0;
      for (let other = 1; other <= width; other++) {
        if (seen.has(other)) continue;
        const reduced = cost(current, other) - rowPrice[current] - columnPrice[other];
        if (reduced < least[other]) [least[other], from[other]] = [reduced, column];
        if (!next || least[other] < least[next]) next = other;
      }
      const step = least[next];
      for (let other = 0; other <= width; other++) {
        if (seen.has(other)) {
          rowPrice[rowOf[other]] += step;
          columnPrice[other] -= step;
        } else least[other] -= step;
      }
      column = next;
    }
    while (column) {
      rowOf[column] = rowOf[from[column]];
      column = from[column];
    }
  }
  const columnOf = Array(rows).fill(null);
  for (let column = 1; column <= width - rows; column++) if (rowOf[column]) columnOf[rowOf[column] - 1] = column - 1;
  return columnOf;
}

const toFinding = (kind, { line = null, charge = null }, cents, { reason = null, quantity = null, unitCents = null } = {}) => ({
  kind, reason, lineIds: line?.ids ?? [], items: charge?.ids ?? [], name: line?.names[0] ?? null, raw: charge?.names[0] ?? null, quantity, unitCents, cents
});

const unitDifference = ({ charge }, cents) => Math.round(cents * PER_PRICE[charge.unit] / charge.quantity);

// A weight that is off counts as a whole pack only when it is the weight of one.
function readQuantity({ line, charge, money: { off } }) {
  if (!isWeighed(line)) return off > 0 ? "duplicated" : "missing";
  const [more, fewer] = off > 0 ? [charge, line] : [line, charge];
  const isPack = more.parts.length > fewer.parts.length && more.parts.some((part) => Math.abs(part - Math.abs(off)) <= SCALE_SLACK);
  if (!isPack) return "uncertain";
  return off > 0 ? "duplicated" : "missing";
}

function judge(pair) {
  const { line, charge, money, agrees, isAlike, isSame } = pair;
  const whole = charge.cents - line.cents;
  const unsure = (reason, cents) => ({ finding: toFinding("uncertain", pair, cents, { reason, quantity: money.off ?? null }) });
  if (money.sameTotal || !money.comparable) {
    if (agrees && isAlike) return {};
    return unsure(agrees ? "name" : "unit", whole);
  }
  const { priceCents, quantityCents, sameQuantity, off, promoCents } = money;
  const promo = promoCents ? { pair, cents: promoCents, reason: "promo" } : null;
  if (agrees ? !isAlike : !isSame) return { ...unsure("name", priceCents + quantityCents), promo };
  if (agrees) return { promo };
  if (priceCents && !sameQuantity) return { ...unsure("price-and-quantity", priceCents + quantityCents), promo };
  if (priceCents > 0) return { promo, price: { pair, cents: priceCents, reason: "price" } };
  if (priceCents < 0) return { promo, finding: toFinding("cheaper", pair, priceCents, { reason: "price", unitCents: unitDifference(pair, priceCents) }) };
  const kind = readQuantity(pair);
  const finding = toFinding(kind, pair, quantityCents, { reason: kind === "uncertain" ? "weight" : null, quantity: Math.abs(off) });
  return { promo, finding, ...(kind !== "uncertain" && { loose: { pair, finding } }) };
}

// The receipt tells one discount for all items, so a higher price is sure only when the whole discount could not pay for it.
function settle(claims, discountCents) {
  const total = sum(claims, ({ cents }) => cents);
  if (total <= discountCents + CENT_SLACK * claims.length) return { findings: [], left: Math.max(0, discountCents - total) };
  const findings = claims.map(({ pair, cents, reason }) => (cents > discountCents
    ? toFinding("dearer", pair, cents, { reason, unitCents: unitDifference(pair, cents) })
    : toFinding("uncertain", pair, cents, { reason: "discount", unitCents: unitDifference(pair, cents) })));
  return { findings, left: discountCents };
}

// One item too many beside one too few is more likely a swap than two mistakes.
function joinSwaps(loose, layout) {
  const short = loose.filter(({ finding }) => finding.kind === "missing");
  const extra = loose.filter(({ finding }) => finding.kind !== "missing");
  const swaps = [];
  const joinWhere = (matches) => {
    for (const more of [...extra]) {
      const less = short.find((other) => matches(readPair(other.pair.line, more.pair.charge, layout)));
      if (!less) continue;
      short.splice(short.indexOf(less), 1);
      extra.splice(extra.indexOf(more), 1);
      swaps.push({ more, less });
    }
  };
  joinWhere(({ isAlike }) => isAlike);
  joinWhere(({ line, charge }) => line.unit === charge.unit && line.unitCents === charge.unitCents);
  const findings = swaps.flatMap(({ more, less }) => {
    const pair = { line: less.pair.line, charge: more.pair.charge };
    const cents = more.finding.cents + less.finding.cents;
    const isSettled = !cents && more.finding.quantity === less.finding.quantity && readPair(pair.line, pair.charge, layout).isAlike;
    return isSettled ? [] : [toFinding("uncertain", pair, cents, { reason: "swap", quantity: more.finding.quantity - less.finding.quantity })];
  });
  return [...findings, ...[...short, ...extra].map(({ finding }) => finding)];
}

// `productOf` tells the product a receipt item was linked to before, and `layout` how the store writes its scale labels.
export function checkReceipt(cart, receipt, { productOf = () => null, layout = null } = {}) {
  const bought = readBought(cart);
  const charged = readCharged(receipt.items, productOf);
  const pairs = bought.map((line) => charged.map((charge) => readPair(line, charge, layout)));
  const columnOf = assign(pairs.map((row) => row.map(({ score }) => score)));

  const judged = columnOf.flatMap((column, row) => (column === null ? [] : [judge(pairs[row][column])]));
  const pick = (key) => judged.flatMap((result) => result[key] ?? []);
  const alone = [
    ...bought.filter((_, row) => columnOf[row] === null).map((line) => ({ pair: { line }, finding: toFinding("missing", { line }, -line.cents, { quantity: line.quantity }) })),
    ...charged.filter((_, column) => !columnOf.includes(column))
      .map((charge) => ({ pair: { charge }, finding: toFinding("unknown", { charge }, charge.cents, { quantity: charge.quantity }) }))
  ];
  const promos = settle(pick("promo"), receipt.discountCents);
  const prices = settle(pick("price"), promos.left);
  const loose = pick("loose");
  const kept = pick("finding").filter((finding) => !loose.some((other) => other.finding === finding));
  const findings = [...joinSwaps([...loose, ...alone], layout), ...promos.findings, ...prices.findings, ...kept];

  const differenceCents = receipt.totalCents - cartTotal(cart);
  const uncertainCents = sum(findings.filter(({ kind }) => kind === "uncertain"), ({ cents }) => cents);
  const explainedCents = sum(findings, ({ cents }) => cents) - uncertainCents;
  return {
    findings, differenceCents, explainedCents, uncertainCents, extraDiscountCents: prices.left,
    restCents: differenceCents - explainedCents - uncertainCents + prices.left
  };
}


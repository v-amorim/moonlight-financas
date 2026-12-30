import { isKey, ReceiptError, toCents, toNumber } from "../worker/src/nfce.js";
import { plain } from "./names.js";

// Unit prices may have up to ten decimals.
const AMOUNT = /^(?:r\$ ?)?\d[\d.]*,\d{2}/i;
const AMOUNTS = /^(\d[\d.]*,\d+\s*){2,}$/;
const EACH_AMOUNT = /(?:\d{1,3}(?:\.\d{3})+|\d+),\d{2,}?(?=\d{1,3}(?:\.\d{3})*,|\D|$)/g;
const CODE_AND_UNIT = /^\d{4} [a-z]\w*$/i;
const EACH_HEADING = /\S.*?(?=\s+(?:valor|vlr)\b|$)/gi;
const SPACED_DIGITS = /^[\d.,/:-]{1,2}( [\d.,/:-]{1,2}){3,}$/;
// Digits that start inside another number pass the check digit one time in eleven, so the month and the model count too.
const KEY = /(?=(\d{4}(?:0[1-9]|1[0-2])[0-9A-Z]{12}\d{2}(?:55|65)\d{22}))/g;
const DATE = /(\d{2})[/-](\d{2})[/-](\d{4})/;
const SAME_LINE = 3;
const HEADER_HEIGHT = 6;
const VALUE_BELOW = 20;
const ITEM_GAP = 18;
const MARGIN = 30;

// Every shop draws its own page, so each value is found by the label above it.
const PRODUCTS = /^(v\w*\.? (total )?|total )(d[oe]s )?prod/;
const TOTALS = {
  products: PRODUCTS,
  total: /^(v\w*\.? )?total (d[ae] )?(nota|nf)|^v\w*\.? da (nota|nf)/,
  freight: /^(v\w*\.? )?(do )?frete$/,
  insurance: /^(v\w*\.? )?(do )?seguro$/,
  discount: /^(v\w*\.? )?(do )?desconto/,
  other: /^(v\w*\.? )?(das )?(outras )?desp/,
  ipi: /^(v\w*\.? (total )?|total )(do )?ipi$/,
  replaced: /^(v\w*\.? )?(do )?icms (s\.? ?t\b|subst)/,
  replacedPoverty: /^(v\w*\.? )?(do )?fcp.* st$/
};
const COLUMNS = {
  code: /^cod/, name: /^(descri|discrimina)/, discount: /desc/, quantity: /^(qtd|qde|quant)/, unit: /^(un(id(ade)?)?|u\.?m)\.?$/,
  unitPrice: /unit/, total: /^(v.*)?total|liquido$/
};
const TABLE_END = /^(dados adicionais|calculo do issqn|informacoes (complementares|adicionais)|reservado ao fisco|destinatario)/;
const SHOP = /recebemos de\s+(.{1,80}?),?\s+(?:os|as)\s+(?:produtos|mercadorias|servi[çc]os)/i;
const BUYER_NAME = /^nome ?\/? ?razao social/;
const BUYER_DATA = /\bcpf\b|\d{3}\.\d{3}\.\d{3}-\d{2}|\bdestinat[áa]rio\b/i;

// The strip the buyer signs repeats the total, so it confirms the one read from the box of totals.
const RECEIPT_TOTAL = /valor total:?\s+(?:r\$\s*)?(\d[\d.]*,\d{2})(?!\d)/gi;
const ITEM_SENTENCE = /(\S.*?) - (.+?) - ([\d.]+,\d+) (\S+) X ([\d.]+,\d+)/gi;

const sumOf = (items) => items.reduce((sum, { totalCents }) => sum + totalCents, 0);
const right = ({ x, width }) => x + width;
const readingOrder = (a, b) => b.y - a.y || a.x - b.x;
const textOf = (pieces) => [...pieces].sort(readingOrder).map(({ text }) => text.trim()).join(" ");
const isLabel = (label) => ({ text }) => label.test(plain(text.trim()));

function cut(piece, pattern) {
  const letter = piece.width / piece.text.length;
  return [...piece.text.matchAll(pattern)].map(({ 0: text, index }) => ({ ...piece, text, x: piece.x + index * letter, width: text.length * letter }));
}

// Some files space out the digits of a number, and some print two columns as one piece.
function splitAmounts(piece) {
  const text = SPACED_DIGITS.test(piece.text.trim()) ? piece.text.replaceAll(" ", "") : piece.text;
  if (CODE_AND_UNIT.test(text.trim())) return cut({ ...piece, text }, /\S+/g);
  return AMOUNTS.test(text.trim()) ? cut({ ...piece, text }, EACH_AMOUNT) : [{ ...piece, text }];
}

// Some files print the cents apart from the amount.
function joinCents(pieces) {
  const joined = [];
  for (const piece of [...pieces].sort((a, b) => a.page - b.page || readingOrder(a, b))) {
    const last = joined.at(-1);
    const continues = last?.page === piece.page && last.y === piece.y && last.text.endsWith(",") && piece.x - right(last) < 2;
    if (continues) Object.assign(last, { text: last.text + piece.text, width: right(piece) - last.x });
    else joined.push({ ...piece });
  }
  return joined;
}

function findKey(text) {
  const packed = text.replace(/[\s.]/g, "").toUpperCase();
  return [...packed.matchAll(KEY)].map(([, key]) => key).find(isKey);
}

// The value may sit anywhere in its cell, which ends where the next label starts.
function below(pieces, title, pattern) {
  if (!title) return null;
  const isNear = ({ page, y }) => page === title.page && Math.abs(y - title.y) <= SAME_LINE;
  const end = Math.min(...pieces.filter((piece) => isNear(piece) && piece.x > title.x).map(({ x }) => x), Infinity);
  const found = pieces.find(({ page, x, y, text }) => page === title.page && y < title.y - SAME_LINE && y > title.y - VALUE_BELOW
    && x >= title.x - 1 && x < end && pattern.test(text.trim()));
  return found?.text.trim() ?? null;
}

// The bill, the carrier and the table repeat some labels, so the one closest to the total of the products counts.
function readTotals(pieces) {
  const box = pieces.find(isLabel(PRODUCTS)) ?? pieces.find(isLabel(TOTALS.total));
  const distance = ({ y }) => Math.abs(y - box.y);
  const closest = (label) => pieces.filter((piece) => piece.page === box?.page && isLabel(label)(piece)).sort((a, b) => distance(a) - distance(b))[0];
  return Object.fromEntries(Object.entries(TOTALS).map(([name, label]) => [name, toCents(below(pieces, closest(label), AMOUNT))]));
}

// A heading of two lines comes as two pieces, one under the other.
function groupByPlace(pieces) {
  const cells = [];
  for (const piece of [...pieces].sort((a, b) => a.x - b.x)) {
    const cell = cells.at(-1);
    if (cell && piece.x < cell.end) {
      cell.pieces.push(piece);
      cell.end = Math.max(cell.end, right(piece));
    } else {
      cells.push({ start: piece.x, end: right(piece), pieces: [piece] });
    }
  }
  return cells;
}

function readColumns(pieces, title) {
  const heading = pieces.filter(({ y }) => Math.abs(y - title.y) <= HEADER_HEIGHT).flatMap((piece) => cut(piece, EACH_HEADING));
  return groupByPlace(heading).map(({ start, end, pieces: parts }) => {
    const text = plain(textOf(parts));
    return { start, end, name: Object.keys(COLUMNS).find((name) => COLUMNS[name].test(text)) };
  });
}

const overlap = (a, b) => Math.min(a.end, b.end) - Math.max(a.start, b.start);

function closestColumn(columns, place) {
  return columns.reduce((best, column) => (overlap(column, place) > overlap(best, place) ? column : best));
}

const columnOf = (columns, piece) => closestColumn(columns, { start: piece.x, end: right(piece) }).name;

// A heading may be centered over text that starts far to its left, so each column grows to hold what the rows print in it.
function widen(columns, rows) {
  const cells = groupByPlace(rows).map((cell) => ({ cell, under: columns.filter((column) => overlap(column, cell) > 0) }));
  const claimed = new Set(cells.flatMap(({ under }) => under));
  const free = columns.filter((column) => !claimed.has(column));
  const wide = new Map(columns.map((column) => [column, { ...column }]));
  for (const { cell, under } of cells) {
    const closest = under[0] ?? (free.length ? closestColumn(free, cell) : null);
    if (!closest || under.length > 1) continue;
    const between = { start: Math.min(cell.end, closest.end), end: Math.max(cell.start, closest.start) };
    if (!under.length && columns.some((column) => column !== closest && overlap(column, between) > 0)) continue;
    const column = wide.get(closest);
    column.start = Math.min(column.start, cell.start);
    column.end = Math.max(column.end, cell.end);
  }
  return [...wide.values()];
}

// The printed price and quantity may be rounded, by at most one unit of their last decimal.
function isProduct(cents, quantity, price) {
  const step = (text) => 10 ** -(text.match(/,(\d+)/)?.[1].length ?? 0);
  const [count, each] = [toNumber(quantity), toNumber(price)];
  return Math.abs(cents / 100 - count * each) <= count * step(price) + each * step(quantity) + 0.011;
}

function readItem(pieces, top, columns) {
  const cells = Object.groupBy(pieces, (piece) => columnOf(columns, piece) ?? "rest");
  const cell = (name) => textOf(cells[name] ?? []);
  const onRow = (name) => textOf((cells[name] ?? []).filter(({ y }) => Math.abs(y - top) <= SAME_LINE));
  const described = cell("name").replace(/\s*\[NCM.*$/i, "");
  const hasCode = columns.some(({ name }) => name === "code");
  // A long code breaks anywhere, so its lines join with no space.
  const lines = Map.groupBy((cells.code ?? []), ({ y }) => y);
  const printed = [...lines.keys()].sort((a, b) => b - a).map((y) => textOf(lines.get(y))).join("");
  const [, code, name] = hasCode ? [null, printed, described] : described.match(/^(.{1,60}?)(?::| -) +(.+)$/) ?? [null, "", described];
  const unit = (onRow("unit") || cell("unit") || cell("quantity")).match(/[a-z]+\d*/i)?.[0] ?? "UN";
  // Some shops print each line's total with its discount already taken.
  const totals = [toCents(onRow("total")), toCents(onRow("total")) + toCents(onRow("discount"))];
  const totalCents = totals.find((cents) => isProduct(cents, onRow("quantity"), onRow("unitPrice")));
  if (totalCents === undefined) return null;
  // Without a code the text tells the shop's items apart.
  return { name, code: code || name, quantity: toNumber(onRow("quantity")), unit, unitPrice: toNumber(onRow("unitPrice")), totalCents };
}

// Each row's amounts sit either on its first line or, in a centered table, halfway down its text.
function findRows(lines, tops) {
  const lead = lines.find((y) => y <= tops[0] + SAME_LINE) - tops[0] + 1;
  const fromTop = tops.map((top, i) => lines.filter((y) => y <= top + lead && y > (tops[i + 1] ?? -Infinity) + lead));
  const centered = [];
  let rest = lines;
  for (const top of tops) {
    const row = rest.filter((y) => y >= 2 * top - rest[0] - SAME_LINE);
    if (!row.length || Math.abs(row[0] + row.at(-1) - 2 * top) > SAME_LINE) return fromTop;
    centered.push(row);
    rest = rest.slice(row.length);
  }
  if (rest.length) return fromTop;
  const space = (rows) => rows.slice(1).reduce((sum, row, i) => sum + rows[i].at(-1) - row[0], 0);
  const startsAbove = lines[0] > tops[0] + SAME_LINE;
  return startsAbove || space(centered) > space(fromTop) + 1 ? centered : fromTop;
}

// Text turned on its side, in the margin of a landscape page, crosses the columns.
function dropMargin(body, tops) {
  const starts = tops.map((top) => {
    const row = body.filter(({ y }) => Math.abs(y - top) <= SAME_LINE);
    const crosses = (piece) => row.filter(({ x }) => x > piece.x && x < right(piece) - SAME_LINE).length > 1;
    return row.filter((piece) => !crosses(piece)).map(({ x }) => x).sort((a, b) => a - b);
  });
  const [first, second] = [0, 1].map((i) => starts.map((row) => row[i]).sort((a, b) => a - b)[Math.floor(starts.length / 2)]);
  return body.filter((piece) => piece.x >= first - SAME_LINE || (piece.x > first - MARGIN && right(piece) < second));
}

function readTable(pieces) {
  const isTable = (columns) => ["quantity", "unitPrice", "total"].every((wanted) => columns.some(({ name }) => name === wanted));
  const title = pieces.filter(isLabel(COLUMNS.name)).find((piece) => isTable(readColumns(pieces, piece)));
  if (!title) return [];
  const headings = readColumns(pieces, title);
  const end = pieces.find((piece) => piece.y < title.y && isLabel(TABLE_END)(piece))?.y ?? -Infinity;
  const all = pieces.filter(({ y }) => y < title.y - HEADER_HEIGHT && y > end);
  const priced = (name) => all.filter((piece) => columnOf(headings, piece) === name && AMOUNT.test(piece.text.trim()));
  const prices = priced("unitPrice");
  const tops = [...new Set(priced("total").map(({ y }) => y))].filter((y) => prices.some((price) => Math.abs(price.y - y) <= SAME_LINE));
  if (!tops.length) return [];

  const body = dropMargin(all, tops);
  const lines = [...new Set(body.map(({ y }) => y))];
  const isLast = (y, i) => y < tops.at(-1) && lines[i - 1] - y > ITEM_GAP;
  const last = lines.findIndex(isLast);
  const rows = findRows(last < 0 ? lines : lines.slice(0, last), tops);
  const columns = widen(headings, body.filter(({ y }) => tops.some((top) => Math.abs(y - top) <= SAME_LINE)));
  return rows.map((row, i) => readItem(body.filter(({ y }) => row.includes(y)), tops[i], columns));
}

// Shops print notes about the buyer under an item, and nothing of the buyer may be kept.
function withoutBuyer(text, buyer) {
  const starts = [text.search(BUYER_DATA), buyer ? text.toLowerCase().indexOf(buyer.toLowerCase()) : -1].filter((at) => at >= 0);
  return starts.length ? text.slice(0, Math.min(...starts)).trim() : text;
}

function readPage(pieces, text) {
  const { total, products, freight, discount, ...taxes } = readTotals(pieces);
  const items = [...Map.groupBy(pieces, ({ page }) => page).values()].flatMap(readTable);
  const buyer = below(pieces, pieces.find(isLabel(BUYER_NAME)), /\S \S/);
  const shop = text.match(SHOP)?.[1];
  const isOnReceipt = [...text.matchAll(RECEIPT_TOTAL)].some(([, amount]) => toCents(amount) === total);
  return {
    storeName: shop && withoutBuyer(shop, buyer) === shop ? shop : null,
    items: items.map((item) => item && { ...item, name: withoutBuyer(item.name, buyer), code: withoutBuyer(item.code, buyer) }),
    total, freight, discount,
    taxes: Object.values(taxes).reduce((sum, cents) => sum + cents, 0),
    isProven: isOnReceipt && !items.includes(null) && sumOf(items) === products
  };
}

// The simplified page for a parcel's label writes each item as one sentence, with its total at the right.
function readParcelLabel(pieces, key) {
  const [title, end, total] = [/^vl\.? item$/, /^qtd\.? total de itens/, /^valor (da )?nota/].map((label) => pieces.find(isLabel(label)));
  if (!title || !end || !total) return null;
  const beside = (label) => pieces.find((piece) => piece.page === label.page && piece.x > label.x && Math.abs(piece.y - label.y) <= SAME_LINE)?.text.trim();
  const inTable = pieces.slice(pieces.indexOf(title) + 1, pieces.indexOf(end));
  const isTotal = (piece) => right(piece) > title.x && /^[\d.]+,\d+$/.test(piece.text.trim());
  const totals = inTable.filter(isTotal).map((piece) => toCents(piece.text));
  // A public generator of this page escapes the ampersand twice.
  const sentences = inTable.filter((piece) => !isTotal(piece)).map((piece) => piece.text.trim()).join(" ").replaceAll("&amp;", "&");
  const items = [...sentences.matchAll(ITEM_SENTENCE)].map(([, code, name, quantity, unit, price], i) => (isProduct(totals[i], quantity, price)
    ? { name, code, quantity: toNumber(quantity), unit, unitPrice: toNumber(price), totalCents: totals[i] } : null));
  const cnpj = pieces.findIndex((piece) => /^cnpj\b/i.test(piece.text.trim()) && piece.text.replace(/\D/g, "").startsWith(key.slice(6, 20)));
  return {
    storeName: pieces[cnpj - 1]?.text.trim() ?? null,
    items, total: toCents(beside(total)), freight: 0, discount: 0, taxes: 0,
    isProven: items.length === totals.length && items.length === Number(beside(end))
  };
}

// A file whose items cannot be read still fails with its key as the detail.
export function parseDanfe(loose) {
  const pieces = joinCents(loose.flatMap(splitAmounts));
  const text = pieces.map((piece) => piece.text.trim()).join(" ");
  const key = findKey(text);
  if (!key) throw new ReceiptError("not-invoice");

  const { storeName, items, total, freight, discount, taxes, isProven } = readParcelLabel(pieces, key) ?? readPage(pieces, text);
  const inMonth = [...text.matchAll(new RegExp(DATE, "g"))].find(([, , month, year]) => month === key.slice(4, 6) && year === `20${key.slice(2, 4)}`);
  const issued = pieces.find(isLabel(/^(data|dt\.?) (d[ae] )?emissao/));
  const [, day, month, year] = issued?.text.match(DATE) ?? below(pieces, issued, DATE)?.match(DATE) ?? inMonth ?? [];
  if (!items.length || items.includes(null) || total === null || !day) throw new ReceiptError("unreadable", key);

  // Some pages leave a tax or the freight out. Once the items and the total are proven, what is left between them is that charge.
  const rest = isProven ? total - sumOf(items) - freight - taxes + discount : 0;
  return {
    key,
    storeName: storeName ?? "Compra online",
    issuedAt: `${year}-${month}-${day}T00:00:00-03:00`,
    items,
    totalCents: total,
    freightCents: freight ?? 0,
    discountCents: discount + Math.max(0, -rest),
    taxCents: taxes + Math.max(0, rest)
  };
}

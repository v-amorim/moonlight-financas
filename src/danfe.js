import { isKey, ReceiptError, toCents, toNumber } from "../worker/src/nfce.js";
import { plain } from "./names.js";

// Unit prices may have up to ten decimals.
const AMOUNT = /^(?:r\$ ?)?\d[\d.]*,\d{2}/i;
const DATE = /(\d{2})\/(\d{2})\/(\d{4})/;
const SAME_LINE = 3;
const HEADER_HEIGHT = 6;
const VALUE_BELOW = 20;

// Every shop draws its own page, so each value is found by the label above it.
const TOTALS = {
  total: /^v\w*\.? total (da )?nota/,
  freight: /^(v\w*\.? )?(do )?frete$/,
  insurance: /^(v\w*\.? )?(do )?seguro$/,
  discount: /^(v\w*\.? )?(do )?desconto/,
  other: /^outras desp/,
  ipi: /^v\w*\.? (total )?(do )?ipi$/,
  replaced: /^v\w*\.? (do )?icms (s\.?t|subst)/,
  replacedPoverty: /^v\w*\.? (do )?fcp.* st$/
};
const COLUMNS = {
  code: /^cod/, name: /^descri/, quantity: /^(qtd|quant)/, unit: /^un(id)?\.?$/, unitPrice: /unit/, total: /^v.*total/
};
const TABLE_END = /^(dados adicionais|calculo do issqn|informacoes complementares|reservado ao fisco)/;

const right = ({ x, width }) => x + width;
const readingOrder = (a, b) => b.y - a.y || a.x - b.x;
const textOf = (pieces) => [...pieces].sort(readingOrder).map(({ text }) => text.trim()).join(" ");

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
  return [...packed.matchAll(/(?=(\d{6}[0-9A-Z]{12}\d{26}))/g)].map(([, key]) => key).find(isKey);
}

// The value may sit anywhere in its cell, which ends where the next label starts.
function below(pieces, label, pattern) {
  const title = pieces.find(({ text }) => label.test(plain(text.trim())));
  if (!title) return null;
  const isNear = ({ page, y }) => page === title.page && Math.abs(y - title.y) <= SAME_LINE;
  const end = Math.min(...pieces.filter((piece) => isNear(piece) && piece.x > title.x).map(({ x }) => x), Infinity);
  const found = pieces.find(({ page, x, y, text }) => page === title.page && y < title.y - SAME_LINE && y > title.y - VALUE_BELOW
    && x >= title.x - 1 && x < end && pattern.test(text.trim()));
  return found?.text.trim() ?? null;
}

// A heading of two lines comes as two pieces, one under the other.
function readColumns(pieces, title) {
  const cells = [];
  for (const piece of pieces.filter(({ y }) => Math.abs(y - title.y) <= HEADER_HEIGHT).sort((a, b) => a.x - b.x)) {
    const cell = cells.at(-1);
    if (cell && piece.x < cell.end) {
      cell.pieces.push(piece);
      cell.end = Math.max(cell.end, right(piece));
    } else {
      cells.push({ start: piece.x, end: right(piece), pieces: [piece] });
    }
  }
  return cells.map(({ start, end, pieces: parts }) => {
    const text = plain(textOf(parts));
    return { start, end, name: Object.keys(COLUMNS).find((name) => COLUMNS[name].test(text)) };
  });
}

function columnOf(columns, piece) {
  const closeness = ({ start, end }) => Math.min(end, right(piece)) - Math.max(start, piece.x);
  return columns.reduce((best, column) => (closeness(column) > closeness(best) ? column : best)).name;
}

function readItem(pieces, columns, hasCode) {
  const cells = Object.groupBy(pieces, (piece) => columnOf(columns, piece) ?? "rest");
  const cell = (name) => textOf(cells[name] ?? []);
  const described = cell("name").replace(/\s*\[NCM.*$/i, "");
  const [, code, name] = hasCode ? [null, cell("code"), described] : described.match(/^(\S+?)(?::| -) +(.+)$/) ?? [null, "", described];
  const unit = (cell("unit") || cell("quantity")).match(/[a-z]+\d*/i)?.[0] ?? "UN";
  // Without a code the text tells the shop's items apart.
  return { name, code: code || name, quantity: toNumber(cell("quantity")), unit, unitPrice: toNumber(cell("unitPrice")), totalCents: toCents(cell("total")) };
}

function readTable(pieces) {
  const title = pieces.find(({ text }) => /^descricao d[oe]s? prod/.test(plain(text.trim())));
  if (!title) return [];
  const columns = readColumns(pieces, title);
  const end = pieces.find(({ y, text }) => y < title.y && TABLE_END.test(plain(text.trim())))?.y ?? -Infinity;
  const body = pieces.filter(({ y }) => y < title.y - HEADER_HEIGHT && y > end);
  const priced = (name) => body.filter((piece) => columnOf(columns, piece) === name && AMOUNT.test(piece.text.trim()));
  const prices = priced("unitPrice");
  const tops = priced("total").map(({ y }) => y).filter((y) => prices.some((price) => Math.abs(price.y - y) <= SAME_LINE));
  const hasCode = columns.some(({ name }) => name === "code");
  return tops.map((top, i) => readItem(body.filter(({ y }) => y <= top + 1 && y > (tops[i + 1] ?? -Infinity) + 1), columns, hasCode));
}

// The pieces of text of an invoice's PDF, each with its page and place, become the same receipt its XML gives.
export function parseDanfe(loose) {
  const pieces = joinCents(loose);
  const text = pieces.map((piece) => piece.text.trim()).join(" ");
  const key = findKey(text);
  if (!key) throw new ReceiptError("not-invoice");

  const items = [...Map.groupBy(pieces, ({ page }) => page).values()].flatMap(readTable);
  const amounts = Object.fromEntries(Object.entries(TOTALS).map(([name, label]) => [name, toCents(below(pieces, label, AMOUNT))]));
  const inMonth = [...text.matchAll(new RegExp(DATE, "g"))].map(([date]) => date).find((date) => date.endsWith(`/${key.slice(4, 6)}/20${key.slice(2, 4)}`));
  const [, day, month, year] = (below(pieces, /^data d[ae] emissao/, DATE) ?? inMonth)?.match(DATE) ?? [];
  if (!items.length || amounts.total === null || !day) throw new ReceiptError("unreadable");

  return {
    key,
    storeName: text.match(/recebemos de\s+(.+?),?\s+os\s+produtos/i)?.[1] ?? "Compra online",
    issuedAt: `${year}-${month}-${day}T00:00:00-03:00`,
    items,
    totalCents: amounts.total,
    freightCents: amounts.freight ?? 0,
    discountCents: amounts.discount ?? 0,
    taxCents: amounts.insurance + amounts.other + amounts.ipi + amounts.replaced + amounts.replacedPoverty
  };
}

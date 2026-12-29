const TAG = /<(\/?)([A-Za-z][A-Za-z0-9_.]*)\s*(\/?)>/g;
const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

export function parseOfx(bytes) {
  const root = readTree(decode(bytes));
  const bank = findAll(root, "ORG")[0]?.value ?? "";
  return {
    accounts: [...findAll(root, "STMTRS"), ...findAll(root, "CCSTMTRS")].map((statement) => readAccount(statement, bank)),
  };
}

// Banks declare one charset and write another, so the bytes decide and the header is ignored.
function decode(bytes) {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

function notStatement() {
  return Object.assign(new Error("Not an OFX statement"), { code: "not-statement" });
}

// SGML leaves have no closing tag, and a cut file must fail instead of importing half.
function readTree(source) {
  const start = source.search(/<OFX>/i);
  if (start < 0 || !/<\/OFX>/i.test(source)) throw notStatement();
  const body = source
    .slice(start)
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, (_, text) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;"));
  const tags = [...body.matchAll(TAG)];
  const root = { name: "", value: "", children: [] };
  const open = [root];
  tags.forEach((tag, index) => {
    const [whole, closing, rawName, selfClosing] = tag;
    const name = rawName.toUpperCase();
    if (closing) return close(open, name);
    const value = unescape(body.slice(tag.index + whole.length, tags[index + 1]?.index).trim());
    const node = { name, value, children: [] };
    open.at(-1).children.push(node);
    if (!value && !selfClosing) open.push(node);
  });
  return root;
}

// An empty leaf looks like a group until its parent closes, so its "children" move back up.
function close(open, name) {
  const depth = open.findLastIndex((node) => node.name === name);
  if (depth < 1) return;
  while (open.length > depth + 1) {
    const unclosed = open.pop();
    open.at(-1).children.push(...unclosed.children.splice(0));
  }
  open.pop();
}

function unescape(text) {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (entity, code) => {
    if (code[0] !== "#") return ENTITIES[code.toLowerCase()] ?? entity;
    const point = Number(code[1].toLowerCase() === "x" ? `0${code.slice(1)}` : code.slice(1));
    return point <= 0x10ffff ? String.fromCodePoint(point) : entity;
  });
}

function findAll(node, name) {
  return node.children.flatMap((child) => (child.name === name ? [child] : findAll(child, name)));
}

function valueOf(node, name) {
  return (node && findAll(node, name)[0]?.value) || "";
}

function readAccount(statement, org) {
  const card = statement.name === "CCSTMTRS";
  const from = findAll(statement, card ? "CCACCTFROM" : "BANKACCTFROM")[0];
  const balance = findAll(statement, "LEDGERBAL")[0];
  const balanceAmount = valueOf(balance, "BALAMT");
  const balanceDay = valueOf(balance, "DTASOF");
  return {
    kind: card ? "card" : valueOf(from, "ACCTTYPE").toUpperCase() === "SAVINGS" ? "savings" : "checking",
    bank: valueOf(from, "BANKID") || org,
    number: valueOf(from, "ACCTID").replace(/[^0-9a-z]/gi, "").slice(-4),
    currency: valueOf(statement, "CURDEF") || "BRL",
    balanceCents: balanceAmount ? toCents(balanceAmount) : null,
    balanceDate: balanceDay ? toDate(balanceDay) : null,
    entries: readEntries(findAll(statement, "STMTTRN")),
  };
}

// The last separator is the decimal one: OFX allows comma or dot and banks use both.
function toCents(text) {
  const match = /^([+-]?)([\d.,]*?)(?:[.,](\d*))?$/.exec(text.replace(/\s/g, ""));
  const [, sign, whole, fraction = ""] = match ?? [];
  if (!match || !/\d/.test(whole + fraction)) throw notStatement();
  const digits = `${fraction}000`;
  const cents = Number(whole.replace(/[.,]/g, "")) * 100 + Number(digits.slice(0, 2)) + (digits[2] >= "5" ? 1 : 0);
  return sign === "-" && cents ? -cents : cents;
}

// The written day is the bank's local day, so the time and zone are never converted.
function toDate(text) {
  const match = /^(\d{4})(\d{2})(\d{2})/.exec(text);
  if (!match) throw notStatement();
  return `${match[1]}-${match[2]}-${match[3]}`;
}

function joinText(name, memo) {
  const [first, second] = [name, memo].map((part) => part.replace(/\s+/g, " ").trim());
  const has = (whole, part) => whole.toLowerCase().includes(part.toLowerCase());
  if (has(first, second)) return first;
  if (has(second, first)) return second;
  return `${first} ${second}`;
}

function readEntry(transaction) {
  const cents = toCents(valueOf(transaction, "TRNAMT"));
  return {
    id: valueOf(transaction, "FITID"),
    date: toDate(valueOf(transaction, "DTPOSTED")),
    cents,
    kind: cents < 0 ? "debit" : "credit",
    type: valueOf(transaction, "TRNTYPE"),
    text: joinText(valueOf(transaction, "NAME"), valueOf(transaction, "MEMO")),
  };
}

function fieldsOf(node) {
  return JSON.stringify(node.children.map((child) => [child.name, child.value, fieldsOf(child)]).sort());
}

function readEntries(transactions) {
  const seen = new Set();
  const ids = new Set();
  return transactions.flatMap((transaction) => {
    const entry = readEntry(transaction);
    if (entry.id) {
      const fields = fieldsOf(transaction);
      if (seen.has(fields)) return [];
      seen.add(fields);
    }
    return [{ ...entry, id: claimId(ids, entry) }];
  });
}

function claimId(ids, { id, date, cents, text }) {
  const base = id || `nofitid:${date}:${cents}:${text}`;
  let claimed = base;
  if (ids.has(claimed) && id) claimed = `${base}#${date}:${cents}`;
  for (let copy = 2, stem = claimed; ids.has(claimed); copy++) claimed = `${stem}#${copy}`;
  ids.add(claimed);
  return claimed;
}

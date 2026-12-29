const SEFAZ_URL = "https://www.nfce.fazenda.sp.gov.br/NFCeConsultaPublica/Paginas/ConsultaQRCode.aspx";
const KEY_PATTERN = /^35\d{18}65\d{22}$/;

export class ReceiptError extends Error {
  constructor(code, detail = "") {
    super(code);
    this.code = code;
    this.detail = detail;
  }
}

export function hasValidCheckDigit(key) {
  let sum = 0;
  let weight = 2;
  for (let i = key.length - 2; i >= 0; i--) {
    sum += Number(key[i]) * weight;
    weight = weight === 9 ? 2 : weight + 1;
  }
  const rest = sum % 11;
  return Number(key.at(-1)) === (rest < 2 ? 0 : 11 - rest);
}

// Only the key leaves this function: a contingency QR Code also carries the buyer's CPF.
export function readKey(scanned) {
  const text = String(scanned ?? "").trim();
  const fromQrCode = text.match(/[?&]p=(\d{44})/i)?.[1];
  const key = fromQrCode ?? text.replace(/[\s.]/g, "");
  if (!KEY_PATTERN.test(key) || !hasValidCheckDigit(key)) throw new ReceiptError("invalid-key");
  return key;
}

export function receiptUrl(key) {
  return `${SEFAZ_URL}?p=${encodeURIComponent(`${key}|3|1`)}`;
}

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

function toText(html) {
  return html
    .replace(/<[^>]*>/g, " ")
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&(\w+);/g, (entity, name) => ENTITIES[name] ?? entity)
    .replace(/\s+/g, " ")
    .trim();
}

function toNumber(text) {
  const match = text?.match(/-?[\d.]*\d(?:,\d+)?/);
  return match ? Number(match[0].replace(/\./g, "").replace(",", ".")) : null;
}

function toCents(text) {
  const value = toNumber(text);
  return value === null ? null : Math.round(value * 100);
}

function spanText(html, className) {
  const match = html.match(new RegExp(`<span class="${className}"[^>]*>([\\s\\S]*?)</span>`));
  return match ? toText(match[1]) : "";
}

function parseItems(html) {
  return [...html.matchAll(/<tr id="Item[^"]*"[^>]*>([\s\S]*?)<\/tr>/g)].map(([, row]) => ({
    name: spanText(row, "txtTit"),
    code: spanText(row, "RCod").match(/digo:\s*(.*?)\s*\)/)?.[1] ?? "",
    quantity: toNumber(spanText(row, "Rqtd").replace(/^Qtde\.:/, "")),
    unit: spanText(row, "RUN").replace(/^UN:\s*/, ""),
    unitPrice: toNumber(spanText(row, "RvlUnit").replace(/^Vl\. Unit\.:/, "")),
    totalCents: toCents(spanText(row, "valor"))
  }));
}

function parseTotals(html) {
  const rows = [...html.matchAll(/<label([^>]*)>([\s\S]*?)<\/label>\s*<span class="totalNumb[^"]*">([\s\S]*?)<\/span>/g)]
    .map(([, attributes, label, value]) => ({
      isPayment: attributes.includes('class="tx"'),
      label: toText(label),
      cents: toCents(toText(value))
    }));
  const amount = (label) => rows.find((row) => row.label.startsWith(label))?.cents ?? null;
  return {
    totalCents: amount("Valor a pagar"),
    discountCents: amount("Desconto") ?? 0,
    payments: rows
      .filter((row) => row.isPayment && row.label !== "Troco")
      .map(({ label, cents }) => ({ method: label, cents }))
  };
}

function parseIssuedAt(html) {
  const match = html.match(/Emiss[^<]*<\/strong>\s*(\d{2})\/(\d{2})\/(\d{4}) (\d{2}:\d{2}:\d{2})/);
  if (!match) return null;
  const [, day, month, year, time] = match;
  return `${year}-${month}-${day}T${time}-03:00`;
}

export function parseReceipt(html, key) {
  const rejection = html.match(/spnErro\w*Master'\)\.html\('([\s\S]*?)'\)/)?.[1];
  if (rejection) throw new ReceiptError("rejected", toText(rejection));

  const items = parseItems(html);
  if (!items.length) throw new ReceiptError("unreadable");

  return {
    key,
    store: {
      name: toText(html.match(/class="txtTopo"[^>]*>([\s\S]*?)<\/div>/)?.[1] ?? ""),
      cnpj: html.match(/CNPJ:\s*([\d./-]+)/)?.[1] ?? ""
    },
    issuedAt: parseIssuedAt(html),
    canceled: /id="hdfNotaCancelada"/.test(html),
    items,
    ...parseTotals(html)
  };
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Sefaz resets every connection from an IP that asks too often, and accepts again seconds later.
export async function fetchReceipt(key, { fetcher = fetch, attempts = 3, delay = 5000 } = {}) {
  let detail = "";
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      const response = await fetcher(receiptUrl(key), {
        headers: { "User-Agent": "Mozilla/5.0" },
        signal: AbortSignal.timeout(15000)
      });
      if (response.ok) return parseReceipt(await response.text(), key);
      detail = `HTTP ${response.status}`;
    } catch (error) {
      if (error instanceof ReceiptError) throw error;
      detail = error.message;
    }
    if (attempt < attempts) await wait(delay * attempt);
  }
  throw new ReceiptError("sefaz-unreachable", detail);
}

import { isKey, ReceiptError } from "../worker/src/nfce.js";
import { parseDanfe } from "./danfe.js";
import { localToday } from "./format.js";
import { isPlausibleKey } from "./key.js";
import { readPaymentFile } from "./pix-receipt.js";

const PACKAGE = "https://cdn.jsdelivr.net/npm/pdfjs-dist@6.5.438/";
const LIBRARY = `${PACKAGE}legacy/build/`;
// Scanners compress a page in formats the browser itself cannot open.
const DECODERS = `${PACKAGE}wasm/`;
const PICTURE_SIDE = 3400;
// The authorized states of a note. Any other one was canceled or denied.
const AUTHORIZED = new Set(["100", "150"]);
const NORMAL = "1";
const RETURN = "4";
const ENTRY = "0";
const TEST = "2";
const CANCELING = "110111";
// In its first year the new taxes are only shown, so the buyer pays the total without them.
const FIRST_TAX_YEAR = "26";
// Code 90, no payment, is what most shops write, and it stays out.
const PAYMENTS = {
  "01": "Dinheiro", "02": "Cheque", "03": "Cartão de Crédito", "04": "Cartão de Débito", "05": "Crédito Loja", 10: "Vale Alimentação", 11: "Vale Refeição",
  12: "Vale Presente", 13: "Vale Combustível", 15: "Boleto", 16: "Depósito", 17: "Pix", 18: "Transferência", 20: "Pix", 99: "Outros"
};

const PDF_ERRORS = { InvalidPDFException: "not-invoice", PasswordException: "locked" };

let opening = null;

async function openLibrary() {
  const library = await import(`${LIBRARY}pdf.min.mjs`);
  // A browser starts a worker only from the page's own address, so a small local one loads the library's.
  library.GlobalWorkerOptions.workerSrc = URL.createObjectURL(new Blob([`import "${LIBRARY}pdf.worker.min.mjs"`], { type: "text/javascript" }));
  return library;
}

function getLibrary() {
  opening ??= openLibrary().catch((cause) => {
    opening = null;
    throw new ReceiptError("reader-unavailable", cause.message);
  });
  return opening;
}

async function drawPage(page) {
  const { width, height } = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: PICTURE_SIDE / Math.max(width, height) });
  const canvas = Object.assign(document.createElement("canvas"), { width: Math.round(viewport.width), height: Math.round(viewport.height) });
  await page.render({ canvas, viewport }).promise;
  return canvas;
}

async function openPdf(data) {
  const library = await getLibrary();
  const loading = library.getDocument({ data, wasmUrl: DECODERS });
  try {
    const file = await loading.promise;
    const pieces = [];
    for (let page = 1; page <= file.numPages; page++) {
      const { items } = await (await file.getPage(page)).getTextContent();
      for (const { str, transform, width } of items) {
        if (str.trim()) pieces.push({ page, x: transform[4], y: Math.round(transform[5]), width, text: str });
      }
    }
    return { pieces, picture: pieces.length ? null : await drawPage(await file.getPage(1)) };
  } catch (cause) {
    throw new ReceiptError(PDF_ERRORS[cause.name] ?? "reader-unavailable", cause.message);
  } finally {
    loading.destroy();
  }
}

export function parseXml(text) {
  const root = new DOMParser().parseFromString(text, "application/xml");
  const all = (from, name) => [...from.getElementsByTagNameNS("*", name)];
  const valueIn = (from, name) => all(from, name)[0]?.textContent.trim() ?? "";
  const cents = (from, name) => Math.round(Number(valueIn(from, name)) * 100);
  const [note] = all(root, "infNFe");
  const key = note?.getAttribute("Id")?.replace(/^NFe/, "");
  if (!key || !isKey(key)) throw new ReceiptError("not-invoice");
  const [[store], [totals]] = [all(note, "emit"), all(note, "ICMSTot")];
  if (!store || !totals) throw new ReceiptError("not-invoice");

  const [answer] = all(root, "infProt");
  const state = answer && valueIn(answer, "cStat");
  if ((state && !AUTHORIZED.has(state)) || all(root, "tpEvento").some((event) => event.textContent.trim() === CANCELING)) throw new ReceiptError("canceled");
  const purpose = valueIn(note, "finNFe");
  if (purpose === RETURN) throw new ReceiptError("returned");
  // An item marked 0 is listed but not charged.
  const items = all(note, "prod").filter((item) => valueIn(item, "indTot") !== "0").map((item) => ({
    name: valueIn(item, "xProd"), code: valueIn(item, "cProd"), quantity: Number(valueIn(item, "qCom")), unit: valueIn(item, "uCom"),
    unitPrice: Number(valueIn(item, "vUnCom")), totalCents: cents(item, "vProd")
  }));
  const isPurchase = purpose === NORMAL && valueIn(note, "tpNF") !== ENTRY && valueIn(note, "tpAmb") !== TEST && items.some(({ totalCents }) => totalCents > 0);
  if (!isPurchase) throw new ReceiptError("not-purchase");

  const totalCents = key.slice(2, 4) > FIRST_TAX_YEAR && valueIn(note, "vNFTot") ? cents(note, "vNFTot") : cents(totals, "vNF");
  const [freightCents, discountCents] = [cents(totals, "vFrete"), cents(totals, "vDesc")];
  // Insurance, other charges and taxes come in a dozen fields, some charged and some taken off. What is left of the total is their sum.
  const rest = totalCents - cents(totals, "vProd") - freightCents + discountCents;
  return {
    key,
    storeName: valueIn(store, "xNome"),
    issuedAt: valueIn(note, "dhEmi"),
    items,
    totalCents,
    freightCents,
    discountCents: discountCents + Math.max(0, -rest),
    taxCents: Math.max(0, rest),
    payments: all(note, "detPag").map((paid) => ({ method: PAYMENTS[valueIn(paid, "tPag")], cents: cents(paid, "vPag") })).filter(({ method }) => method)
  };
}

// `gapCents` is what the note charges and its lines do not explain, 0 when everything was read right.
function toReceipt({ storeName, ...note }) {
  const { key, items, totalCents, freightCents, taxCents, discountCents } = note;
  const explained = items.reduce((sum, item) => sum + item.totalCents, 0) + freightCents + taxCents - discountCents;
  return { ...note, store: { name: storeName, cnpj: key.slice(6, 20) }, gapCents: totalCents - explained };
}

// A bank slip's digits can pass for a key, which only a note's page then confirms.
function readPages(pieces) {
  try {
    return { receipt: toReceipt(parseDanfe(pieces)) };
  } catch (error) {
    const isNote = error.code === "unreadable" && isPlausibleKey(error.detail);
    const payment = isNote ? null : readPaymentFile(pieces, localToday());
    if (payment) return payment;
    throw isNote ? error : new ReceiptError("not-invoice");
  }
}

// The file holds the buyer's CPF and address, so nothing leaves this device. A scan has no text and fails with its first page as a picture.
export async function readPaper(file) {
  const data = new Uint8Array(await file.arrayBuffer());
  const isPdf = new TextDecoder().decode(data.slice(0, 1024)).includes("%PDF-");
  if (!isPdf) return { receipt: toReceipt(parseXml(new TextDecoder().decode(data))) };
  const { pieces, picture } = await openPdf(data);
  if (picture) throw new ReceiptError("picture", picture);
  return readPages(pieces);
}

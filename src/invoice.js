import { isKey, ReceiptError } from "../worker/src/nfce.js";
import { parseDanfe } from "./danfe.js";

const LIBRARY = "https://cdn.jsdelivr.net/npm/pdfjs-dist@6.5.438/legacy/build/";
// The authorized states of a note. Any other one was canceled or denied.
const AUTHORIZED = new Set(["100", "150"]);
const RETURN = "4";
// Code 90, no payment, is what most shops write, and it stays out.
const PAYMENTS = {
  "01": "Dinheiro", "02": "Cheque", "03": "Cartão de Crédito", "04": "Cartão de Débito", "05": "Crédito Loja", 10: "Vale Alimentação", 11: "Vale Refeição",
  12: "Vale Presente", 13: "Vale Combustível", 15: "Boleto", 16: "Depósito", 17: "Pix", 18: "Transferência", 20: "Pix", 99: "Outros"
};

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

async function readPieces(data) {
  const library = await getLibrary();
  const loading = library.getDocument({ data });
  try {
    const file = await loading.promise;
    const pieces = [];
    for (let page = 1; page <= file.numPages; page++) {
      const { items } = await (await file.getPage(page)).getTextContent();
      for (const { str, transform, width } of items) {
        if (str.trim()) pieces.push({ page, x: transform[4], y: Math.round(transform[5]), width, text: str });
      }
    }
    return pieces;
  } catch (cause) {
    throw new ReceiptError("not-invoice", cause.message);
  } finally {
    loading.destroy();
  }
}

export function parseXml(text) {
  const root = new DOMParser().parseFromString(text, "application/xml");
  const all = (name, from = root) => [...from.getElementsByTagNameNS("*", name)];
  const valueIn = (from, name) => all(name, from)[0]?.textContent.trim() ?? "";
  const [note] = all("infNFe");
  const key = note?.getAttribute("Id")?.replace(/^NFe/, "");
  const [totals] = all("ICMSTot");
  if (!key || !isKey(key) || !totals) throw new ReceiptError("not-invoice");
  const state = valueIn(all("infProt")[0] ?? note, "cStat");
  if (state && !AUTHORIZED.has(state)) throw new ReceiptError("canceled");
  if (valueIn(note, "finNFe") === RETURN) throw new ReceiptError("returned");

  const cents = (from, name) => Math.round(Number(valueIn(from, name)) * 100);
  return {
    key,
    storeName: valueIn(all("emit", note)[0], "xNome"),
    issuedAt: valueIn(note, "dhEmi"),
    // An item marked 0 is listed but not charged.
    items: all("prod", note).filter((item) => valueIn(item, "indTot") !== "0").map((item) => ({
      name: valueIn(item, "xProd"), code: valueIn(item, "cProd"), quantity: Number(valueIn(item, "qCom")), unit: valueIn(item, "uCom"),
      unitPrice: Number(valueIn(item, "vUnCom")), totalCents: cents(item, "vProd")
    })),
    totalCents: valueIn(note, "vNFTot") ? cents(note, "vNFTot") : cents(totals, "vNF"),
    freightCents: cents(totals, "vFrete"),
    discountCents: cents(totals, "vDesc"),
    taxCents: ["vSeg", "vOutro", "vIPI", "vST", "vFCPST"].reduce((sum, name) => sum + cents(totals, name), 0),
    payments: all("detPag", note).map((paid) => ({ method: PAYMENTS[valueIn(paid, "tPag")], cents: cents(paid, "vPag") })).filter(({ method }) => method)
  };
}

// `gapCents` is what the note charges and its lines do not explain, 0 when everything was read right.
function toReceipt({ storeName, ...note }) {
  const { key, items, totalCents, freightCents, taxCents, discountCents } = note;
  const explained = items.reduce((sum, item) => sum + item.totalCents, 0) + freightCents + taxCents - discountCents;
  return { ...note, store: { name: storeName, cnpj: key.slice(6, 20) }, gapCents: totalCents - explained };
}

// Everything happens on this device: the file also holds the buyer's CPF and address, and neither leaves this module.
export async function readInvoice(file) {
  const data = new Uint8Array(await file.arrayBuffer());
  const isPdf = new TextDecoder().decode(data.slice(0, 1024)).includes("%PDF-");
  return toReceipt(isPdf ? parseDanfe(await readPieces(data)) : parseXml(new TextDecoder().decode(data)));
}

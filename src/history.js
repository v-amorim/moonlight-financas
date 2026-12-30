import { ReceiptError } from "../worker/src/nfce.js";

const FIELD = /("(?:[^"]|"")*"|[^,\r\n]*)(,|\r?\n|$)/y;
const NEEDED = ["Descrição", "Qtd. Comercial", "Unid. Comercial", "Valor Unit.", "Valor Líquido do Item", "NomeEmitente", "DataEmissao"];
const ISSUED = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/;

function readRows(text) {
  const rows = [[]];
  FIELD.lastIndex = 0;
  while (FIELD.lastIndex < text.length) {
    const [, field, end] = FIELD.exec(text) ?? [];
    if (field === undefined) throw new ReceiptError("not-invoice");
    rows.at(-1).push(field.startsWith('"') ? field.slice(1, -1).replaceAll('""', '"') : field);
    if (end !== ",") rows.push([]);
  }
  return rows.filter((row) => row.length > 1);
}

function readLines(text) {
  const [titles = [], ...rows] = readRows(text.replace(/^\uFEFF/, ""));
  if (!NEEDED.every((title) => titles.includes(title))) throw new ReceiptError("not-invoice");
  return rows.map((row) => Object.fromEntries(titles.map((title, i) => [title, row[i]])));
}

function toItem(line) {
  const [quantity, unitPrice, net] = ["Qtd. Comercial", "Valor Unit.", "Valor Líquido do Item"].map((title) => Number(line[title]));
  if (![quantity, unitPrice, net].every(Number.isFinite) || !ISSUED.test(line.DataEmissao)) throw new ReceiptError("not-invoice");
  const name = line["Descrição"].trim();
  return { name, code: line["Cód. Produto"]?.trim() || name, quantity, unit: line["Unid. Comercial"], unitPrice, totalCents: Math.round(quantity * unitPrice * 100), netCents: Math.round(net * 100) };
}

// The old extractor's files have neither key nor CNPJ, so the minute names the purchase and the shop's name stands for its number.
export function readHistory(texts) {
  const groups = Map.groupBy(texts.flatMap(readLines), ({ DataEmissao, NomeEmitente }) => `${DataEmissao} ${NomeEmitente}`);
  const receipts = [...groups.values()].map((lines) => {
    const [{ DataEmissao: issued, NomeEmitente: shop }] = lines;
    const items = lines.map(toItem);
    const totalCents = items.reduce((sum, { netCents }) => sum + netCents, 0);
    return {
      key: `antiga-${issued.replace(/\D/g, "")}`, store: { name: shop.trim(), cnpj: shop.toUpperCase() }, issuedAt: `${issued.replace(" ", "T")}-03:00`, totalCents,
      discountCents: items.reduce((sum, item) => sum + item.totalCents, 0) - totalCents, items: items.map(({ netCents, ...item }) => item)
    };
  });
  if (!receipts.length) throw new ReceiptError("not-invoice");
  return receipts;
}

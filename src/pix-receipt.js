import { ReceiptError, toCents } from "../worker/src/nfce.js";
import { localToday } from "./format.js";
import { plain } from "./names.js";
import { readBoleto, readEndToEndId, readPixCode } from "./payment-codes.js";

const BANK_LINE = 47;
const UTILITY_LINE = 48;
const RECEIVER = /\b(destinatario|recebedor|favorecido|beneficiario|quem recebeu|destino|para)\b/;
const PAYER = /\b(pagador|quem pagou|origem|remetente)\b/;
const NAME_LABEL = /^nome( do (destinatario|recebedor|favorecido))?\s*:?\s*/;

const orNull = (read) => {
  try {
    return read();
  } catch {
    return null;
  }
};

// A code that is not a note: a bank slip, by its bar code or typed line, or a Pix one.
export function readPayment(text, today) {
  const boleto = orNull(() => readBoleto(text, today));
  if (boleto) return { boleto };
  const pix = orNull(() => readPixCode(text));
  return pix && { pix: { place: pix.name, cents: pix.cents } };
}

// The bank's own number is often printed right before the line, with nothing but a space between them.
function findBoleto(text, today) {
  for (const [run] of text.matchAll(/\d[\d. -]{45,}\d/g)) {
    const digits = run.replace(/\D/g, "");
    for (let start = 0; start <= digits.length - BANK_LINE; start++) {
      for (const length of [BANK_LINE, UTILITY_LINE]) {
        const boleto = orNull(() => readBoleto(digits.slice(start, start + length), today));
        if (boleto) return boleto;
      }
    }
  }
  return null;
}

// A label loses its accents and case to be recognized, and the value beside it keeps them.
const afterLabel = (line) => line.slice(plain(line).match(NAME_LABEL)?.[0].length ?? 0).trim();
const isName = (text) => /\p{L}{2}/u.test(text) && !/\d{3}/.test(text) && !/^(cpf|cnpj|psp|banco|instituicao|chave|agencia|conta)\b/.test(plain(text));

// Each bank writes its own labels, so a name that is not clear stays empty for the person to type.
function readReceiver(lines) {
  const start = lines.findIndex((line) => RECEIVER.test(plain(line)) && !PAYER.test(plain(line)));
  if (start < 0) return "";
  const end = lines.findIndex((line, i) => i > start && PAYER.test(plain(line)));
  const block = lines.slice(start + 1, end < 0 ? undefined : end);
  const labelled = block.findIndex((line) => NAME_LABEL.test(plain(line)));
  if (labelled >= 0) return [afterLabel(block[labelled]), block[labelled + 1] ?? ""].find(isName) ?? "";
  const beside = lines[start].match(/:\s*(.+)$/)?.[1] ?? "";
  return [beside, block[0] ?? ""].find(isName) ?? "";
}

// The transaction's id is the one part every bank must print the same way.
function readReceipt(lines, text) {
  const found = readEndToEndId(text);
  if (!found) return null;
  if (/\bagenda(mento|do)\b/.test(plain(text))) throw new ReceiptError("scheduled");
  const [, day, month, year] = text.match(/\b(\d{2})\/(\d{2})\/(\d{4})\b/) ?? [];
  const date = day ? `${year}-${month}-${day}` : localToday(new Date(found.at));
  const cents = [...text.matchAll(/R\$\s*(\d[\d.]*,\d{2})/g)].map(([, value]) => toCents(value)).find((value) => value > 0) ?? null;
  return { id: found.id, cents, date, place: readReceiver(lines) };
}

export function readPaymentFile(pieces, today) {
  const rows = Map.groupBy(pieces, ({ page, y }) => `${page} ${y}`);
  const lines = [...rows.values()].map((row) => row.sort((a, b) => a.x - b.x).map(({ text }) => text.trim()).join(" "));
  const text = lines.join("\n");
  const pix = readReceipt(lines, text);
  if (pix) return { pix };
  const boleto = findBoleto(text, today);
  return boleto && { boleto };
}

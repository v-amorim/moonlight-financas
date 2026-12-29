import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { parseDanfe } from "../src/danfe.js";

// An invented invoice, as two public generators draw it.
const LAYOUTS = JSON.parse(readFileSync(new URL("danfe.json", import.meta.url), "utf8"));
const piecesOf = (name, page = 1) => LAYOUTS[name].map(([y, x, width, text]) => ({ page, y, x, width, text }));
const [CODE_COLUMN] = Object.keys(LAYOUTS);
const swap = (pieces, from, to) => pieces.map((piece) => (piece.text === from ? { ...piece, text: to } : piece));

test("reads items, freight, discount and total from each way of drawing the page", () => {
  for (const name of Object.keys(LAYOUTS)) {
    const note = parseDanfe(piecesOf(name));
    assert.deepEqual(note, {
      key: "42261200000000000191550010000012341000056782",
      storeName: "LOJA EXEMPLO COMERCIO LTDA",
      issuedAt: "2026-12-10T00:00:00-03:00",
      items: [
        { name: "Memória RAM Exemplo Fúria, 32GB (2x16GB), 6000MHz, DDR5, CL36, Preto & Cinza, EX-560C36 Garantia 12 meses", code: "70001", quantity: 2, unit: "UN", unitPrice: 649.9, totalCents: 129980 },
        { name: "SSD Exemplo NV3, 1TB, M.2 2280, Leitura 6000MB/s", code: "70002-B", quantity: 1, unit: "UN", unitPrice: 389.99, totalCents: 38999 },
        { name: "Organizador de gaveta Exemplo", code: "70003", quantity: 3, unit: "UN", unitPrice: 29.9, totalCents: 8970 }
      ],
      totalCents: 170489, freightCents: 2540, discountCents: 10000, taxCents: 0
    }, name);
  }
});

test("joins an amount whose cents are printed apart", () => {
  const apart = piecesOf(CODE_COLUMN).flatMap((piece) => (piece.text === "389,99"
    ? [{ ...piece, text: "389,", width: 11 }, { ...piece, text: "99", x: piece.x + 11, width: 5 }] : [piece]));
  assert.equal(parseDanfe(apart).items[1].totalCents, 38999);
});

test("adds the items of every page", () => {
  const { items } = parseDanfe([...piecesOf(CODE_COLUMN), ...piecesOf(CODE_COLUMN, 2)]);
  assert.equal(items.length, 6);
});

test("adds insurance, other charges and taxes that the buyer paid", () => {
  const pieces = piecesOf(CODE_COLUMN);
  const label = pieces.find(({ text }) => text === "VALOR DO IPI");
  const value = pieces.find(({ y, x, text }) => text === "0,00" && y < label.y && y > label.y - 20 && x > label.x && x < label.x + 90);
  assert.equal(parseDanfe(pieces.map((piece) => (piece === value ? { ...piece, text: "12,34" } : piece))).taxCents, 1234);
});

test("refuses a file that is not an invoice, and one whose items or total it cannot find", () => {
  assert.throws(() => parseDanfe([{ page: 1, x: 0, y: 0, width: 50, text: "Boleto de energia" }]), { code: "not-invoice" });
  assert.throws(() => parseDanfe(piecesOf(CODE_COLUMN).filter(({ text }) => !text.startsWith("DESCRIÇÃO"))), { code: "unreadable" });
  assert.throws(() => parseDanfe(swap(piecesOf(CODE_COLUMN), "VALOR TOTAL DA NOTA", "OUTRA COISA")), { code: "unreadable" });
});

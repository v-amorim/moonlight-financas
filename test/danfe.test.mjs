import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { parseDanfe } from "../src/danfe.js";

// An invented invoice, as three public generators draw it.
const LAYOUTS = JSON.parse(readFileSync(new URL("danfe.json", import.meta.url), "utf8"));
const piecesOf = (name, page = 1) => LAYOUTS[name].map(([y, x, width, text]) => ({ page, y, x, width, text }));
const [CODE_COLUMN] = Object.keys(LAYOUTS);
const CENTERED = "rows centered on their amounts";
const swap = (pieces, from, to) => pieces.map((piece) => (piece.text === from ? { ...piece, text: to } : piece));
const clean = (note) => ({ ...note, items: note.items.map((item) => ({ ...item, name: item.name.replace(" Garantia 12 meses", "") })) });

test("reads items, freight, discount and total from each way of drawing the page", () => {
  for (const name of Object.keys(LAYOUTS)) {
    const note = clean(parseDanfe(piecesOf(name)));
    assert.deepEqual(note, {
      key: "42261200000000000191550010000012341000056782",
      storeName: "LOJA EXEMPLO COMERCIO LTDA",
      issuedAt: "2026-12-10T00:00:00-03:00",
      items: [
        { name: "Memória RAM Exemplo Fúria, 32GB (2x16GB), 6000MHz, DDR5, CL36, Preto & Cinza, EX-560C36", code: "70001", quantity: 2, unit: "UN", unitPrice: 649.9, totalCents: 129980 },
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

test("reads numbers whose digits are spaced out, and a price printed against its total", () => {
  const spaced = swap(piecesOf(CENTERED), "1.704,89", "1 . 7 0 4 , 8 9");
  assert.equal(parseDanfe(spaced).totalCents, 170489);
  const glued = piecesOf(CENTERED).flatMap((piece) => {
    if (piece.text === "1.299,80") return [];
    return piece.text === "649,90" ? [{ ...piece, text: "649,901.299,80", width: 57 }] : [piece];
  });
  assert.deepEqual(parseDanfe(glued).items, parseDanfe(piecesOf(CENTERED)).items);
});

test("ignores the discount of the bill and the sideways text of the margin", () => {
  const pieces = piecesOf(CENTERED);
  const at = (text) => pieces.find((piece) => piece.text === text);
  const row = at("70003");
  const extra = [
    { ...at("Valor Desconto"), y: 567, text: "Valor Desconto" }, { ...at("100,00"), y: 556, text: "7,77" },
    { ...row, x: row.x - 14, y: row.y - 1, width: 138, text: "IDENTIFICAÇÃO DO RECEBEDOR" }
  ];
  assert.deepEqual(parseDanfe([...pieces, ...extra]), parseDanfe(pieces));
});

test("adds back a discount already taken from the line, and refuses a line whose amounts do not agree", () => {
  const net = swap(piecesOf(CENTERED), "1.299,80", "1.226,75");
  assert.equal(parseDanfe(net).items[0].totalCents, 129980);
  assert.throws(() => parseDanfe(swap(piecesOf(CENTERED), "1.299,80", "1.199,80")), { code: "unreadable" });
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

test("never puts the buyer's name, CPF or address in the shop's name or in an item", () => {
  const pieces = piecesOf(CODE_COLUMN);
  const foot = (text, page = 1) => ({ page, x: 12, y: 50, width: 200, text });
  const buyer = "Pessoa Inventada CPF 000.000.000-00 Rua Que Nao Existe 1";
  const endLabel = /DADOS ADICIONAIS|COMPLEMENTARES|RESERVADO|ISSQN/i;
  const renamed = (from, to) => pieces.map((piece) => ({ ...piece, text: piece.text.replace(from, to) }));
  const secondPage = piecesOf(CODE_COLUMN, 2).filter(({ y, text }) => y < 330 && !endLabel.test(text) && !text.includes("Pedido"));
  const pages = {
    "goods instead of products": [...renamed("OS PRODUTOS E/OU SERVIÇOS", "AS MERCADORIAS"), foot("Confira os produtos no ato da entrega")],
    "no sentence about the shop's products": [...renamed("OS PRODUTOS E/OU SERVIÇOS", "O PEDIDO"), foot("Confira os produtos no ato da entrega")],
    "another label ends the table": [...pieces.map((piece) => (endLabel.test(piece.text) ? { ...piece, text: "INFORMAÇÕES ADICIONAIS" } : piece)), foot(`Entregar para ${buyer}`)],
    "nothing ends the table": [...pieces, ...secondPage, foot(`Destinatário: ${buyer}`, 2)],
    "a note under the item": renamed("Garantia 12 meses", `Cliente ${buyer}`),
    "a note under the item with no CPF": renamed("Garantia 12 meses", "Cliente PESSOA INVENTADA Rua Que Nao Existe 1")
  };
  for (const [name, page] of Object.entries(pages)) {
    const { storeName, items } = parseDanfe(page);
    assert.doesNotMatch(JSON.stringify([storeName, items]), /pessoa inventada|000\.000|rua que/i, name);
    assert.match(items.at(-1).name, /^Organizador de gaveta Exemplo/, name);
    assert.match(storeName, /^(LOJA EXEMPLO COMERCIO LTDA|Compra online)$/, name);
  }
});

test("counts a tax the page leaves out only when the items and the total are both confirmed", () => {
  const charged = piecesOf(CODE_COLUMN).map((piece) => ({ ...piece, text: piece.text.replace("1.704,89", "1.706,00") }));
  assert.equal(parseDanfe(charged).taxCents, 111);
  assert.equal(parseDanfe(swap(piecesOf(CODE_COLUMN), "1.704,89", "1.706,00")).taxCents, 0);
  assert.equal(parseDanfe(swap(charged, "1.779,49", "1.800,00")).taxCents, 0);
});

const PARCEL_LABEL = [
  [761, 114, 113, "LOJA EXEMPLO COMERCIO LTDA"], [754, 114, 128, "CNPJ:00.000.000/0001-91 IE:000000000"],
  [692, 211, 191, "4226 1200 0000 0000 0191 5500 1000 0012 3410 0005 6782"], [677, 242, 129, "342260000000000 - 11/12/2026 09:15:30"],
  [662, 260, 91, "Data de emissão: 10/12/2026"], [646, 2, 18, "ITEM"], [646, 578, 32, "VL. ITEM"],
  [638, 1, 429, "70001 - Memória Exemplo, Preto &amp; Cinza - 2,0000 UN"], [634, 575, 35, "1.299,8000"], [630, 1, 60, "X 649,9000"],
  [622, 1, 160, "00012 - 2 Pratos - 27,00 cm - 4,0000 UN X 12,0000"], [622, 585, 25, "48,0000"],
  [607, 1, 74, "QTD. TOTAL DE ITENS"], [607, 607, 4, "2"], [599, 1, 56, "VALOR NOTA R$"], [599, 583, 27, "1.300,00"],
  [584, 282, 49, "CONSUMIDOR"], [577, 210, 192, "CNPJ/CPF/ID Estrangeiro: 000.000.000-00 Pessoa Inventada"]
].map(([y, x, width, text]) => ({ page: 1, y, x, width, text }));

test("reads the simplified page of a parcel's label, and leaves the buyer out", () => {
  assert.deepEqual(parseDanfe(PARCEL_LABEL), {
    key: "42261200000000000191550010000012341000056782", storeName: "LOJA EXEMPLO COMERCIO LTDA", issuedAt: "2026-12-10T00:00:00-03:00",
    items: [
      { name: "Memória Exemplo, Preto & Cinza", code: "70001", quantity: 2, unit: "UN", unitPrice: 649.9, totalCents: 129980 },
      { name: "2 Pratos - 27,00 cm", code: "00012", quantity: 4, unit: "UN", unitPrice: 12, totalCents: 4800 }
    ],
    totalCents: 130000, freightCents: 0, discountCents: 4780, taxCents: 0
  });
  assert.equal(parseDanfe(swap(PARCEL_LABEL, "2", "3")).discountCents, 0);
  assert.throws(() => parseDanfe(swap(PARCEL_LABEL, "48,0000", "47,0000")), { code: "unreadable" });
});

test("a page whose items cannot be read still gives its key", () => {
  const lost = piecesOf(CODE_COLUMN).filter(({ text }) => !text.startsWith("DESCRIÇÃO"));
  assert.throws(() => parseDanfe(lost), { code: "unreadable", detail: "42261200000000000191550010000012341000056782" });
});

test("refuses a file that is not an invoice, and one whose items or total it cannot find", () => {
  assert.throws(() => parseDanfe([{ page: 1, x: 0, y: 0, width: 50, text: "Boleto de energia" }]), { code: "not-invoice" });
  assert.throws(() => parseDanfe(piecesOf(CODE_COLUMN).filter(({ text }) => !text.startsWith("DESCRIÇÃO"))), { code: "unreadable" });
  assert.throws(() => parseDanfe(swap(piecesOf(CODE_COLUMN), "VALOR TOTAL DA NOTA", "OUTRA COISA")), { code: "unreadable" });
});

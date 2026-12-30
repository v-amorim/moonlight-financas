import assert from "node:assert/strict";
import { test } from "node:test";
import { bankByCode, bankByIspb, readBoleto, readEndToEndId, readPixCode } from "../src/payment-codes.js";
import { readPayment, readPaymentFile } from "../src/pix-receipt.js";
import { readCode } from "../src/scan.js";
import { isKey } from "../worker/src/nfce.js";

const TODAY = "2026-12-29";

const SANTANDER_LINE = "03399.02827 03356.661243 57800.201014 8 20460000027371";
const SANTANDER_BARS = "03398204600000273719028203356661245780020101";

const BANK_LINE = "00190000090000000000000000123455916920000015990";
const BANK_BARS = "00199169200000159900000000000000000000012345";
const POWER_LINE = "836700000018874500000003000000000000000000000018";
const POWER_BARS = "83670000001874500000000000000000000000000001";
const WATER_LINE = "828600000002952000000000000000000000000000000027";
const WATER_BARS = "82860000000952000000000000000000000000000002";

const STATIC_PIX =
  "00020126580014br.gov.bcb.pix0136123e4567-e12b-12d1-a456-4266554400005204000053039865802BR5913Fulano de Tal6008BRASILIA62070503***63041D3D";
const DYNAMIC_PIX =
  "00020101021226700014br.gov.bcb.pix2548pix.example.com/8b3da2f39a4140d1a91abd93113bd4415204000053039865802BR5913Fulano de Tal6008BRASILIA62070503***630464E4";
const PRICED_PIX =
  "00020126580014br.gov.bcb.pix0136123e4567-e89b-12d3-a456-426614174000520400005303986540542.505802BR5912LOJA EXEMPLO6009SAO PAULO62140510PEDIDO0001630417A0";

const refusedBoleto = (text) => assert.throws(() => readBoleto(text, TODAY), { code: "invalid-boleto" }, text);
const refusedPix = (text) => assert.throws(() => readPixCode(text), { code: "invalid-pix" }, text);

const wrongAt = (text, index) =>
  [..."0123456789"]
    .filter((digit) => digit !== text[index])
    .map((digit) => text.slice(0, index) + digit + text.slice(index + 1));

test("reads the bank's worked example of a typed line and its bar code", () => {
  const expected = { kind: "bank", bankCode: "033", cents: 27371, due: "2003-05-15", barcode: SANTANDER_BARS };
  assert.deepEqual(readBoleto(SANTANDER_LINE, "2003-05-01"), expected);
  assert.deepEqual(readBoleto(SANTANDER_BARS, "2003-05-01"), expected);
});

test("reads a due date from before and after the factor restarted", () => {
  const due = (factor, today) => {
    const line = `0339902827 03356661243 57800201014 8 ${factor}0000027371`;
    const bars = `03398${factor}00000273719028203356661245780020101`;
    const digit = [..."123456789"].find((candidate) => {
      try {
        return readBoleto(bars.slice(0, 4) + candidate + bars.slice(5), today);
      } catch {
        return false;
      }
    });
    return readBoleto(line.replace(" 8 ", ` ${digit} `), today).due;
  };
  assert.equal(due("1156", "2000-12-01"), "2000-12-06");
  assert.equal(due("1165", "2000-12-01"), "2000-12-15");
  assert.equal(due("1000", "2025-02-20"), "2025-02-22");
  assert.equal(due("1002", TODAY), "2025-02-24");
  assert.equal(due("9999", "2025-02-20"), "2025-02-21");
  assert.equal(due("1156", TODAY), "2025-07-28");
  assert.equal(due("0000", TODAY), null);
  assert.equal(due("5000", TODAY), "2036-02-05");
});

test("reads a bank slip due after the restart", () => {
  assert.deepEqual(readBoleto(BANK_LINE, TODAY), {
    kind: "bank",
    bankCode: "001",
    cents: 15990,
    due: "2027-01-15",
    barcode: BANK_BARS,
  });
});

test("reads utility bills checked by either module", () => {
  const power = { kind: "utility", bankCode: null, cents: 18745, due: null, barcode: POWER_BARS };
  assert.deepEqual(readBoleto(POWER_LINE, TODAY), power);
  assert.deepEqual(readBoleto(POWER_BARS, TODAY), power);
  assert.equal(readBoleto(WATER_LINE, TODAY).cents, 9520);
  assert.equal(readBoleto(WATER_BARS, TODAY).barcode, WATER_BARS);
  assert.equal(readBoleto("83670000001-8 87450000000-3 00000000000-0 00000000001-8", TODAY).cents, 18745);
});

test("refuses any wrong digit in a typed line or a module 10 bar code", () => {
  for (const code of [SANTANDER_LINE.replace(/\D/g, ""), BANK_LINE, POWER_LINE, POWER_BARS, WATER_LINE]) {
    for (let index = 0; index < code.length; index++) wrongAt(code, index).forEach(refusedBoleto);
  }
});

test("refuses letters, wrong lengths and empty text", () => {
  for (const text of ["", BANK_LINE.slice(1), `${BANK_LINE}0`, BANK_BARS.slice(1), `${BANK_LINE}a`, "12345"]) {
    refusedBoleto(text);
  }
  refusedBoleto(BANK_LINE.replace("9", "O"));
});

test("reads the Central Bank's static and dynamic QR examples", () => {
  assert.deepEqual(readPixCode(STATIC_PIX), {
    name: "Fulano de Tal",
    city: "BRASILIA",
    cents: null,
    txid: null,
    key: "123e4567-e12b-12d1-a456-426655440000",
    url: null,
    isDynamic: false,
  });
  const dynamic = readPixCode(`${DYNAMIC_PIX}\n`);
  assert.equal(dynamic.url, "pix.example.com/8b3da2f39a4140d1a91abd93113bd441");
  assert.equal(dynamic.key, null);
  assert.equal(dynamic.isDynamic, true);
});

test("reads the amount and txid of a priced code", () => {
  const { cents, txid } = readPixCode(PRICED_PIX);
  assert.deepEqual({ cents, txid }, { cents: 4250, txid: "PEDIDO0001" });
});

test("refuses a Pix code cut anywhere, changed or not a code", () => {
  for (let length = 0; length < PRICED_PIX.length; length++) refusedPix(PRICED_PIX.slice(0, length));
  refusedPix(PRICED_PIX.replace("42.50", "42.60"));
  refusedPix("not a code");
});

test("finds the end-to-end id inside a receipt and reads its UTC time", () => {
  const id = "E18236120202612151432AbCdEf12345";
  assert.deepEqual(readEndToEndId(`ID/Transação: ${id}\nNome: Loja`), {
    id,
    ispb: "18236120",
    at: "2026-12-15T14:32:00.000Z",
  });
  assert.equal(readEndToEndId(id.slice(0, -1)), null);
  assert.equal(readEndToEndId(`${id}9`), null);
  assert.equal(readEndToEndId(id.replace("20261215", "20261315")), null);
});

const RECEIPT = `Comprovante de Pix
Valor: R$ 42,50
Data/hora: 15/12/2026 - 11:32:07
ID/Transação: E18236120202612151432AbCdEf12345
INFORMAÇÕES DO DESTINATÁRIO
Nome: Loja Exemplo
CPF/CNPJ: ***.777.888-**
PSP: BCO DO BRASIL S.A.
INFORMAÇÕES DO PAGADOR
Nome: Pessoa Exemplo
CPF/CNPJ: ***.222.333-**
PSP: NU PAGAMENTOS - IP`;
// Each column of a line is a piece of its own, as a PDF gives them, and out of order.
const toPieces = (text) => text.split("\n").flatMap((line, i) => line.split(" | ").map((part, x) => ({ page: 1, x: x * 100, y: 800 - i * 10, text: part })).reverse());
const readFile = (text) => readPaymentFile(toPieces(text), TODAY);
const PAID = { id: "E18236120202612151432AbCdEf12345", cents: 4250, date: "2026-12-15", place: "Loja Exemplo" };

test("tells a bank slip from a Pix code, and either from a note's key", () => {
  assert.deepEqual([POWER_LINE, POWER_BARS, BANK_LINE].map((text) => readCode(text).boleto.cents), [18745, 18745, 15990]);
  assert.deepEqual(readCode(PRICED_PIX), { pix: { place: "LOJA EXEMPLO", cents: 4250 } });
  assert.deepEqual(readCode("42261200000000000191550010000012341000056782"), { key: "42261200000000000191550010000012341000056782" });
  assert.equal(readCode("https://example.com"), null);
  const slips = Array.from({ length: 200 }, (_, i) => `0019${1690 + i}0000015990${String(i).padStart(25, "0")}`)
    .map((rest) => [..."123456789"].map((digit) => rest.slice(0, 4) + digit + rest.slice(4)).find((bars) => readPayment(bars, TODAY)));
  assert.ok(slips.some(isKey), "none of them passes for a key, so this test proves nothing");
  assert.ok(slips.every((bars) => readCode(bars).boleto));
});

test("reads who received a Pix, how much and when, whatever the labels", () => {
  assert.deepEqual(readFile(RECEIPT), { pix: PAID });
  assert.deepEqual(readFile(RECEIPT.replaceAll(": ", " | ")), { pix: PAID }, "values in a column");
  assert.deepEqual(readFile(RECEIPT.replace("Valor: ", "Tarifa: R$ 0,00\nValor: ").replace("15/12/2026", "15 DEZ 2026")), { pix: PAID }, "a fee and a month in letters");
  const payerFirst = ["Quem pagou", "Pessoa Exemplo", "Quem recebeu", "Loja Exemplo", "ID | E18236120202612151432AbCdEf12345", "Valor pago | R$ 42,50"].join("\n");
  assert.deepEqual(readFile(payerFirst), { pix: PAID });
  assert.deepEqual(readFile("R$ 42,50\nE18236120202612151432AbCdEf12345"), { pix: { ...PAID, place: "" } });
});

test("refuses a scheduled Pix and finds the slip's line in a file", () => {
  assert.throws(() => readFile(RECEIPT.replace("Comprovante de", "Agendamento de")), { code: "scheduled" });
  assert.equal(readFile(`Banco Exemplo | 001-9 | 00190.00009 00000.000000 00000.123455 9 16920000015990\nVencimento | 15/01/2027`).boleto.due, "2027-01-15");
  assert.equal(readFile("Conta de luz\n83670000001-8 87450000000-3 00000000000-0 00000000001-8").boleto.cents, 18745);
  assert.equal(readFile("Uma página qualquer"), null);
});

test("names a bank by code or ISPB", () => {
  const nubank = { code: "260", ispb: "18236120", name: "NU PAGAMENTOS - IP" };
  assert.deepEqual(bankByCode("260"), nubank);
  assert.deepEqual(bankByIspb("18236120"), nubank);
  assert.equal(bankByCode("1").ispb, "00000000");
  assert.equal(bankByCode(null), null);
  assert.equal(bankByIspb("99999999"), null);
});

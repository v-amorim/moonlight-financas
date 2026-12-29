import assert from "node:assert/strict";
import { test } from "node:test";
import worker from "../worker/src/index.js";
import { fetchReceipt, hasValidCheckDigit, parseReceipt, readKey } from "../worker/src/nfce.js";

const BASE = "3526010000000000019165001000000001100000001";
const KEY = [..."0123456789"].map((digit) => BASE + digit).find(hasValidCheckDigit);

const item = (name, code, quantity, unit, price, total) => `
  <tr id="Item + 1"><td valign="top">
    <span class="txtTit">${name}</span><span class="RCod">
      (Código:
      ${code}
      )</span><br>
    <span class="Rqtd"><strong>Qtde.:</strong>${quantity}</span>
    <span class="RUN"><strong>UN: </strong>${unit}</span>
    <span class="RvlUnit"><strong>Vl. Unit.:</strong>&nbsp;${price}</span></td>
  <td align="right" class="txtTit noWrap">Vl. Total<br><span class="valor">${total}</span></td></tr>`;

const PAGE = `
  <div id="u20" class="txtTopo">MERCADO &amp; CIA</div>
  <div class="text">CNPJ:
    00.000.000/0001-91</div>
  <table id="tabResult">
    ${item("LTE INTEG 1L", "789", "12", "UN", "4,99", "59,88")}
    ${item("QUEIJO KG", "55", "0,345", "KG", "1.059,9", "365,67")}
  </table>
  <label>Valor total R$:</label><span class="totalNumb">425,55</span>
  <label>Descontos R$:</label><span class="totalNumb">5,55</span>
  <label>Valor a pagar R$:</label><span class="totalNumb txtMax">420,00</span>
  <label class="tx">Cartão de Crédito</label><span class="totalNumb">400,00</span>
  <label class="tx">Dinheiro</label><span class="totalNumb">20,00</span>
  <label class="tx">Troco</label><span class="totalNumb">NaN</span>
  <strong> Emissão: </strong>15/01/2026 21:30:28
  <li><strong>CPF: </strong>000.000.000-00</li>
  <script>if ($('#hdfNotaCancelada').length) {}</script>`;

const REJECTED = `<script>$('#spnErroProsseguirMaster').html(' QR Code inválido. ');</script>`;
const reply = (html, status = 200) => async () => new Response(html, { status });

test("reads the key from a QR Code, from spaced digits, and drops the rest", () => {
  assert.equal(readKey(`https://www.nfce.fazenda.sp.gov.br/qrcode?p=${KEY}|2|1|1|ABCDEF`), KEY);
  assert.equal(readKey(KEY.replace(/(.{4})/g, "$1 ")), KEY);
});

test("refuses a wrong digit, another model, another state and empty input", () => {
  const wrongDigit = KEY.slice(0, -1) + ((Number(KEY.at(-1)) + 1) % 10);
  const sat = `${KEY.slice(0, 20)}59${KEY.slice(22)}`;
  for (const code of [wrongDigit, sat, `31${KEY.slice(2)}`, "", null, undefined]) {
    assert.throws(() => readKey(code), { code: "invalid-key" });
  }
});

test("parses store, date, items, discount and payments", () => {
  assert.deepEqual(parseReceipt(PAGE, KEY), {
    key: KEY,
    store: { name: "MERCADO & CIA", cnpj: "00.000.000/0001-91" },
    issuedAt: "2026-01-15T21:30:28-03:00",
    canceled: false,
    items: [
      { name: "LTE INTEG 1L", code: "789", quantity: 12, unit: "UN", unitPrice: 4.99, totalCents: 5988 },
      { name: "QUEIJO KG", code: "55", quantity: 0.345, unit: "KG", unitPrice: 1059.9, totalCents: 36567 }
    ],
    totalCents: 42000,
    discountCents: 555,
    payments: [{ method: "Cartão de Crédito", cents: 40000 }, { method: "Dinheiro", cents: 2000 }]
  });
});

test("flags a canceled receipt", () => {
  assert.equal(parseReceipt(`${PAGE}<input id="hdfNotaCancelada">`, KEY).canceled, true);
});

test("tells a rejected key from a page it cannot read", () => {
  assert.throws(() => parseReceipt(REJECTED, KEY), { code: "rejected", detail: "QR Code inválido." });
  assert.throws(() => parseReceipt("<html></html>", KEY), { code: "unreadable" });
});

test("retries a dropped connection, but not a rejected key", async () => {
  let calls = 0;
  const dropsOnce = async () => {
    calls++;
    if (calls === 1) throw new TypeError("reset");
    return new Response(PAGE);
  };
  assert.equal((await fetchReceipt(KEY, { fetcher: dropsOnce, delay: 0 })).items.length, 2);
  assert.equal(calls, 2);

  calls = 0;
  const rejects = async () => (calls++, new Response(REJECTED));
  await assert.rejects(fetchReceipt(KEY, { fetcher: rejects, delay: 0 }), { code: "rejected" });
  assert.equal(calls, 1);

  await assert.rejects(fetchReceipt(KEY, { fetcher: reply("", 503), delay: 0 }), { code: "sefaz-unreachable", detail: "HTTP 503" });
});

test("the Worker answers CORS only for the app and never returns the CPF", async (t) => {
  t.mock.method(globalThis, "fetch", reply(PAGE));
  const call = (origin, code) => worker.fetch(new Request("https://worker.test/receipt", {
    method: "POST", headers: { Origin: origin }, body: JSON.stringify({ code })
  }));

  const allowed = await call("https://v-amorim.github.io", KEY);
  assert.equal(allowed.headers.get("Access-Control-Allow-Origin"), "https://v-amorim.github.io");
  assert.doesNotMatch(await allowed.text(), /000\.000\.000-00/);

  assert.equal((await call("https://example.com", KEY)).headers.get("Access-Control-Allow-Origin"), null);
  assert.equal((await call("https://v-amorim.github.io", "123")).status, 400);
});

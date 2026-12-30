import assert from "node:assert/strict";
import { test } from "node:test";
import worker from "../worker/src/index.js";
import { fetchReceipt, findKey, hasValidCheckDigit, isFetchableKey, isKey, isOnlineKey, parseReceipt, readKey } from "../worker/src/nfce.js";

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

const withDigit = (base) => [..."0123456789"].map((digit) => base + digit).find(hasValidCheckDigit);

test("knows the key of any state, model and lettered CNPJ, and asks for the file of what Sefaz-SP does not show", () => {
  const online = withDigit("4226120000000000019155001000001234100005678");
  const lettered = withDigit("35261212ABC34501DE3555001000001234100005678".slice(0, 43));
  assert.deepEqual([KEY, online, lettered, lettered.replace("A", "B"), online.slice(1)].map(isKey), [true, true, true, false, false]);
  assert.deepEqual([KEY, online, lettered].map(isOnlineKey), [false, true, true]);
  assert.deepEqual([KEY, online, lettered].map(isFetchableKey), [true, false, false]);
  assert.deepEqual([online, `https://sefaz.example/qrcode?p=${lettered}|3|1`, "a Pix code"].map(findKey), [online, lettered, null]);
  for (const key of [online, lettered, lettered.toLowerCase(), withDigit(`31${BASE.slice(2)}`)]) assert.throws(() => readKey(key), { code: "needs-file" });
});

test("reads the QR Code and the CNPJ of a shop whose CNPJ has letters", () => {
  const key = withDigit("35261212ABC34501DE3565001000001234100005678");
  assert.equal(readKey(`https://www.nfce.fazenda.sp.gov.br/qrcode?p=${key}|3|1`), key);
  assert.equal(parseReceipt(PAGE.replace("00.000.000/0001-91", "12.ABC.345/01DE-35"), key).store.cnpj, "12.ABC.345/01DE-35");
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

const APP = "https://v-amorim.github.io";
const PROJECT = "casa-teste";
const RSA = { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" };
const newPair = () => crypto.subtle.generateKey({ ...RSA, modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]) }, true, ["sign", "verify"]);
const google = await newPair();
const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");

async function makeToken({ claims = {}, header = {}, pair = google } = {}) {
  const now = Math.floor(Date.now() / 1000);
  const signed = [{ alg: "RS256", kid: "k1", ...header },
    { aud: PROJECT, iss: `https://securetoken.google.com/${PROJECT}`, sub: "ana", iat: now - 60, auth_time: now - 60, exp: now + 3600, ...claims }].map(encode).join(".");
  return `${signed}.${Buffer.from(await crypto.subtle.sign(RSA, pair.privateKey, Buffer.from(signed))).toString("base64url")}`;
}

// Answers for Google's keys and for Sefaz, and counts how many times Sefaz was asked.
async function mockNetwork(t, keysStatus = 200) {
  const keys = [{ ...await crypto.subtle.exportKey("jwk", google.publicKey), kid: "k1" }];
  const asked = { sefaz: 0 };
  t.mock.method(globalThis, "fetch", async (url) => {
    if (String(url).startsWith("https://www.googleapis.com/")) return Response.json({ keys }, { status: keysStatus });
    asked.sefaz++;
    return new Response(PAGE);
  });
  return asked;
}

const ask = (token, { origin = APP, code = KEY, env = { FIREBASE_PROJECT: PROJECT } } = {}) => worker.fetch(new Request("https://worker.test/receipt", {
  method: "POST", headers: { Origin: origin, ...token && { Authorization: `Bearer ${token}` } }, body: JSON.stringify({ code })
}), env);

test("the Worker answers CORS only for the app and never returns the CPF", async (t) => {
  await mockNetwork(t);
  const token = await makeToken();

  const allowed = await ask(token);
  assert.equal(allowed.status, 200);
  assert.equal(allowed.headers.get("Access-Control-Allow-Origin"), APP);
  assert.doesNotMatch(await allowed.text(), /000\.000\.000-00/);

  assert.equal((await ask(token, { origin: "https://example.com" })).headers.get("Access-Control-Allow-Origin"), null);
  assert.equal((await ask(token, { code: "123" })).status, 400);

  const preflight = await worker.fetch(new Request("https://worker.test/receipt", { method: "OPTIONS", headers: { Origin: APP } }), {});
  assert.match(preflight.headers.get("Access-Control-Allow-Headers"), /Authorization/);
});

test("the Worker refuses whoever has no valid login, before asking Sefaz", async (t) => {
  const asked = await mockNetwork(t);
  const now = Math.floor(Date.now() / 1000);
  const good = await makeToken();
  const [header, , signature] = good.split(".");
  const refused = {
    "no token": null,
    "not a token": "abc",
    "three broken parts": "a.b.c",
    "null parts": `${encode(null)}.${encode(null)}.`,
    expired: await makeToken({ claims: { exp: now - 1 } }),
    "issued in the future": await makeToken({ claims: { iat: now + 600 } }),
    "signed in in the future": await makeToken({ claims: { auth_time: now + 600 } }),
    "another project": await makeToken({ claims: { aud: "outro" } }),
    "another issuer": await makeToken({ claims: { iss: "https://example.com" } }),
    "no person": await makeToken({ claims: { sub: "" } }),
    "no signature algorithm": await makeToken({ header: { alg: "none" } }),
    "unknown key": await makeToken({ header: { kid: "k2" } }),
    "signed by someone else": await makeToken({ pair: await newPair() }),
    "changed after signing": `${header}.${(await makeToken({ claims: { sub: "bia" } })).split(".")[1]}.${signature}`
  };
  for (const [reason, token] of Object.entries(refused)) {
    const response = await ask(token);
    assert.equal(response.status, 401, reason);
    assert.equal((await response.json()).error, "login-required", reason);
  }
  assert.equal((await ask(good, { env: {} })).status, 401, "Worker with no project set");
  assert.equal(asked.sefaz, 0);
});

test("the Worker tells a login it could not check from a refused one", async (t) => {
  const asked = await mockNetwork(t, 503);
  const response = await ask(await makeToken());
  assert.equal(response.status, 502);
  assert.deepEqual(await response.json(), { error: "login-unavailable", detail: "HTTP 503" });
  assert.equal(asked.sefaz, 0);
});

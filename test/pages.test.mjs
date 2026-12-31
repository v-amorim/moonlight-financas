import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { boxForm, boxPage } from "../src/box-pages.js";
import { cardForm, cardsPage, invoicePage } from "../src/cards.js";
import { calendar, readTyped, slashed, written } from "../src/fields.js";
import { balancePage, billForm, billsPage, boletoPage, categoryPage, goalForm, incomeForm, reportsPage } from "../src/money-pages.js";
import { itemCost } from "../src/insights.js";
import { pricePage, purchasePage } from "../src/purchase.js";
import { sampleData, sampleReceipt } from "../src/sample.js";
import { CATEGORIES } from "../src/categories.js";
import { cartPage } from "../src/market-pages.js";
import { keyPage, productPage, scanPage } from "../src/scan-pages.js";
import { listPage } from "../src/shopping.js";
import { createStore } from "../src/store.js";
import { capsPage, expensePage, homePage, purchaseList, purchasesPage, settingsPage, stockPage } from "../src/views.js";
import { personForm } from "../src/people.js";

const EMPTY = { products: [], purchases: [], links: {}, endings: [], restocks: [], added: [], cart: [], codes: {}, sealed: { caps: {}, bills: [], incomes: [], goals: [], cards: [], statements: [], decisions: [], payments: [], people: [], boxes: [], moves: [] } };
const NOTES = [
  { status: "waiting" }, { status: "waiting", error: "offline" }, { status: "waiting", error: "login-required" },
  { status: "refused", error: "rejected", detail: "Nota inexistente" }, { status: "refused", error: "canceled" }, { status: "ready", receipt: sampleReceipt("2026-12-29") }
].map((note, i) => ({ key: `k${i}`, readAt: "2026-12-29T21:42:00.000Z", ...note }));

const BOLETOS = [{ cents: 18745, due: "2027-01-15" }, { cents: 18745, due: null }, { cents: null, due: "2026-01-01" }];
const PIXES = [{ place: "LOJA EXEMPLO", cents: null }, { id: "E1", place: "", cents: 4250, date: "2026-01-01" }];

function drawAll(store, today) {
  return [
    ...[true, false].map((moon) => homePage(store, today, moon, NOTES)), keyPage(), scanPage(), scanPage(undefined, "NotAllowedError"),
    scanPage(undefined, "OtherError"), ...NOTES.map((note) => scanPage(note)), purchasesPage(store, today, "a"), stockPage(store, today), listPage(store, today),
    capsPage(store, today), expensePage(store, today), billsPage(store, today), balancePage(store, today), reportsPage(store, today),
    ...BOLETOS.flatMap((boleto) => [boletoPage(store, boleto, today), billForm(undefined, today, store, boleto), expensePage(store, today, null, { boleto })]),
    productPage(), productPage("NotAllowedError"), cartPage({ lines: [] }, store, today), ...CATEGORIES.map((name) => categoryPage(store, name, today)),
    ...PIXES.map((pix) => expensePage(store, today, null, { pix })), billForm(undefined, today, store), incomeForm(undefined, today, store), goalForm(undefined, today, store),
    ...store.incomes().map((income) => incomeForm(income, today, store)), settingsPage(store, true, true), personForm(), ...store.people().map((person) => personForm(person, store.people())),
    boxForm(undefined, store), ...store.boxes().flatMap((box) => [boxPage(box, today), boxPage(box, today, { cents: 1230, from: today }), boxForm(box, store)]),
    ...store.purchases().map((purchase) => purchasePage(purchase, today)), ...store.products().map((product) => pricePage(store.prices(product.id), itemCost(product.id, store, today), today)),
    cardsPage(store, today), cardForm(undefined, today, store), ...store.cards().flatMap((card) => [cardForm(card, today, store), invoicePage(store, card.id, today), invoicePage(store, `${card.id}@2030-01`, today)]),
    ...store.bills().map((bill) => billForm(bill, today, store)), ...store.goals().map((goal) => goalForm(goal, today, store))
  ].map(String);
}

test("a drawn card says which invoice is open and when it closes", () => {
  for (const [closes, due, ...texts] of [
    [19, 26, "Fatura aberta de dezembro", "Fecha sábado, dia 19 · vence 26/12", "Depois, em janeiro"],
    [17, 26, "Fatura aberta de dezembro", "Fecha hoje, dia 17 · vence 26/12"],
    [24, 31, "Fatura aberta de dezembro", "Fecha dia 24 · vence 31/12"],
    [10, 17, "Fatura fechada de dezembro", "Fechou dia 10 · vence 17/12", "Já aberta, a de janeiro"],
    [5, 2, "Fatura fechada de dezembro", "Fechou em 05/11 · venceu 02/12", "Já fechada, a de janeiro"]
  ]) {
    const store = createStore({ ...EMPTY, sealed: { ...EMPTY.sealed, cards: [{ id: "a", name: "Azul", closes, due }] } });
    const page = String(cardsPage(store, "2026-12-17"));
    for (const text of texts) assert.ok(page.includes(text), `${closes}/${due}: ${text}`);
  }
});

test("no page uses a control the browser draws in its own colours", () => {
  const today = "2026-12-29";
  for (const page of [...drawAll(createStore(sampleData(today)), today), readFileSync(new URL("../index.html", import.meta.url), "utf8")]) {
    assert.doesNotMatch(page, /<select|<datalist|\slist="|type="(date|month|week|time|datetime-local|number|color|range|file)"/);
  }
});

test("the bills page tells apart what is late, in instalments, paid, of another month and still to come", () => {
  const bill = (id, rest) => ({ id, name: id, day: 10, cents: 1000, from: "2026-12", paid: [], ended: false, ...rest });
  const bills = [
    bill("Late", { from: "2026-11", paid: [{ month: "2026-12", on: "2026-12-10", cents: 1000 }] }), bill("Phone", { day: 25, repeat: "times", times: 5 }),
    bill("Near", { day: 18 }), bill("Old", { from: "2026-11", ended: true, paid: [{ month: "2026-11", on: "2026-12-02", cents: 1550 }] }), bill("Tax", { repeat: "year", from: "2027-01" })
  ];
  const drawn = String(billsPage({ bills: () => bills, cards: () => [] }, "2026-12-17"));
  const rows = drawn.split('<div class="row ').slice(1).map((row) => row.replace(/<section.*/s, "").replace(/<[^>]+>/g, " ").replace(/^[^>]*>/, "").replace(/\s+/g, " ").trim());
  assert.match(drawn, /<b>2 de 5 pagas<\/b><span>Faltam <span class="num">30,00</);
  assert.equal(drawn.match(/<i class="on">/g).length, 2);
  assert.match(drawn, /<span class="badge">Venceu em 10 de novembro<\/span>/);
  assert.doesNotMatch(drawn, /href="#conta\/Old"/);
  assert.equal(drawn.match(/data-pay=/g).length, 3);
  assert.deepEqual(rows.map((row) => row.replace(/ (Próximas|Pagas|Novo cartão)$/, "")), [
    "10 ter Late 10,00 Venceu em 10 de novembro Paguei", "18 sex Near 10,00 Amanhã Paguei", "25 sex Phone 10,00 1 de 5 Paguei",
    "10 Tax Janeiro de 2027 10,00", "10 Old Conta de novembro 15,50", "10 Late 10,00"
  ]);
});

test("every icon the page and the manifest name exists, at the size they say", () => {
  const read = (path, encoding) => readFileSync(new URL(`../${path}`, import.meta.url), encoding);
  const named = [...read("index.html", "utf8").matchAll(/<link rel="(?:icon|apple-touch-icon|manifest)" href="([^"]+)"/g)].map(([, path]) => path);
  assert.equal(named.length, 3);
  for (const path of named) assert.ok(read(path).length, path);
  for (const { src, sizes } of [...JSON.parse(read("manifest.json", "utf8")).icons, { src: "assets/apple-touch-icon.png", sizes: "180x180" }]) {
    const png = read(src);
    assert.equal(`${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`, sizes, src);
  }
});

test("a typed date takes its slashes from the digits and refuses what does not exist", () => {
  const read = (text, kind = "date", max) => readTyped(text, kind, { today: "2026-12-29", max });
  assert.equal(slashed("2912", "date"), "29/12");
  assert.equal(slashed("29122026", "date"), "29/12/2026");
  assert.equal(written("2026-12-29"), "29/12/2026");
  assert.deepEqual([read("05012027"), read("05/01/27"), read("0501"), read("29/02/2028")], ["2027-01-05", "2027-01-05", "2026-01-05", "2028-02-29"]);
  assert.deepEqual(["", "5", "31/02/2026", "10/13/2026", "00/10/2026", "10/10/202"].map((text) => read(text)), Array(6).fill(null));
  assert.deepEqual([read("30/12/2026", "date", "2026-12-29"), read("29/12/2026", "date", "2026-12-29")], [null, "2026-12-29"]);
  assert.deepEqual([read("122027", "month"), read("13/2027", "month"), read("", "month")], ["2027-12", null, null]);
});

test("the calendar starts each month on its weekday, marks today and the choice, and stops at the limit", () => {
  const drawn = String(calendar("2026-12", { chosen: "2026-12-05", today: "2026-12-29", max: "2026-12-29" }));
  const days = drawn.match(/<button[^>]*data-choose="2026-12-\d\d"[^>]*>/g).slice(0, 31);
  assert.equal(drawn.match(/<i><\/i>/g).length, 2);
  assert.match(days[4], /aria-pressed="true"/);
  assert.match(days[28], /aria-current="date"/);
  assert.equal(days.filter((day) => /disabled/.test(day)).length, 2);
});

test("the purchases show some months at first, and a search looks through all of them", () => {
  const purchases = ["12", "11", "09", "08", "02"].map((month) => ({ id: month, store: "Feira", date: `2026-${month}-03`, totalCents: 100, lines: [{ category: "Mercado", cents: 100 }] }));
  const store = createStore({ ...EMPTY, purchases });
  const seen = (query, months) => {
    const drawn = String(purchaseList(store, "2026-12-29", query, months));
    return [drawn.match(/class="timeline"/g).length, drawn.includes("data-more")];
  };
  assert.deepEqual([seen("", 3), seen("", 5), seen("", 6), seen("feira", 3)], [[3, true], [5, false], [5, false], [5, false]]);
});

test("a purchase in the list says whose it is and its card, or its category when there is neither", () => {
  const bought = (rest) => ({ id: "one", store: "Feira", date: "2026-12-03", totalCents: 100, lines: [{ category: "Mercado", cents: 100 }], ...rest });
  const under = (people, rest) => {
    const data = { ...EMPTY, purchases: [bought(rest)], sealed: { ...EMPTY.sealed, people, cards: [{ id: "blue", name: "Azul", closes: 3, due: 10 }] } };
    return String(purchaseList(createStore(data), "2026-12-29", "", 3)).match(/<small>(.*?)<\/small>/s)[1].replace(/<svg.*<\/svg>/s, "");
  };
  const people = [{ id: "ana", name: "Ana", sign: "moon" }];
  assert.deepEqual([under([], {}), under([], { card: "blue" }), under(people, {}), under(people, { owner: "ana" }), under(people, { owner: "ana", card: "blue" })],
    ["Mercado", "Cartão Azul", "Da casa", "Ana", "Ana, cartão Azul"]);
});

test("the report says who spent, with the rest as the house's, and is empty in a month with no purchase", () => {
  const data = structuredClone(EMPTY);
  const purchase = (id, date, category, cents, owner) => ({ id, store: "Loja", date, totalCents: cents, lines: [{ category, cents }], ...(owner && { owner }) });
  data.purchases = [purchase("a", "2026-12-02", "Mercado", 60000, "ana"), purchase("b", "2026-12-03", "Casa", 30000), purchase("c", "2026-12-04", "Pets", 10000, "gone"), purchase("d", "2026-12-05", "Lazer", 200, "davi")];
  const draw = (today) => String(reportsPage(createStore(structuredClone(data)), today));
  assert.doesNotMatch(draw("2026-12-10"), /Quem gastou/);
  data.sealed.people.push({ id: "ana", name: "Ana", sign: "sun" }, { id: "davi", name: "Davi", sign: "moon" });
  const drawn = draw("2026-12-10");
  const rows = drawn.split('<div class="spenders">')[1].split("</section>")[0].split("</div>").map((row) => row.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim()).filter(Boolean);
  assert.deepEqual(rows, ["Ana 60% R$ 600", "Davi 0% R$ 2", "Da casa 40% R$ 400"]);
  assert.match(drawn, /R\$ 1\.002 em 4 categorias/);
  assert.equal(drawn.match(/>Maior gasto</g).length, 1);
  assert.match(drawn, /href="#categoria\/mercado" aria-label="Mercado, R\$ 600, 60% do mês, maior gasto"/);
  assert.match(drawn, /O bloco só com o ícone é <a href="#categoria\/lazer">Lazer, R\$ 2<\/a>/);
  assert.match(draw("2027-01-01"), /Nenhuma compra ainda.*Gasto por mês/s);
});

test("every page draws whole on the first day, the last day, in a short month, and with no data", () => {
  for (const today of ["2026-01-01", "2026-01-31", "2026-02-28", "2028-02-29", "2026-12-31"]) {
    const withCards = sampleData(today);
    withCards.sealed.cards.push({ id: "blue", name: "Azul", closes: 31, due: 5 }, { id: "red", name: "Vermelho", closes: 8, due: 31 });
    withCards.purchases.forEach((purchase, i) => { purchase.card = ["blue", "red"][i % 3]; });
    withCards.sealed.people.push({ id: "ana", name: "Ana" });
    withCards.sealed.incomes.push({ id: "food", name: "Vale alimentação", owner: "ana", cents: 60000, date: today, monthly: true, balance: { cents: 100, date: today } }, { id: "old", name: "Vale refeição", cents: 100, date: today, monthly: false });
    withCards.sealed.boxes.push({ id: "travel", name: "Viagem", goal: "trip" }, { id: "gifts", name: "Presentes" });
    withCards.sealed.moves.push(...["start", "put", "take", "yield"].map((kind) => ({ id: kind, box: "travel", kind, cents: 5000, date: today })));
    for (const data of [sampleData(today), withCards, EMPTY]) {
      for (const page of drawAll(createStore(data), today)) {
        assert.doesNotMatch(page, /undefined|NaN|Infinity|null|\[object/, `${today}: ${page.match(/.{0,80}(undefined|NaN|Infinity|null|\[object).{0,40}/)?.[0]}`);
      }
    }
  }
});

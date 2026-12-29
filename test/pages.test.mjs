import assert from "node:assert/strict";
import { test } from "node:test";
import { balancePage, billForm, billsPage, goalForm, incomeForm, reportsPage } from "../src/money-pages.js";
import { pricePage, purchasePage } from "../src/purchase.js";
import { sampleData } from "../src/sample.js";
import { listPage } from "../src/shopping.js";
import { createStore } from "../src/store.js";
import { capsPage, expensePage, homePage, purchasesPage, stockPage } from "../src/views.js";

const EMPTY = { products: [], purchases: [], links: {}, endings: [], restocks: [], added: [], cart: [], sealed: { caps: {}, bills: [], incomes: [], goals: [] } };

function drawAll(store, today) {
  return [
    ...[true, false].map((moon) => homePage(store, today, moon)), purchasesPage(store, today, "a"), stockPage(store, today), listPage(store, today),
    capsPage(store, today), expensePage(store, today), billsPage(store, today), balancePage(store, today), reportsPage(store, today),
    billForm(undefined, today), incomeForm(undefined, today), goalForm(undefined, today),
    ...store.purchases().map((purchase) => purchasePage(purchase, today)), ...store.products().map((product) => pricePage(store.prices(product.id), today)),
    ...store.bills().map((bill) => billForm(bill, today)), ...store.goals().map((goal) => goalForm(goal, today))
  ].map(String);
}

test("every page draws whole on the first day, the last day, in a short month, and with no data", () => {
  for (const today of ["2026-01-01", "2026-01-31", "2026-02-28", "2028-02-29", "2026-12-31"]) {
    for (const data of [sampleData(today), EMPTY]) {
      for (const page of drawAll(createStore(data), today)) {
        assert.doesNotMatch(page, /undefined|NaN|Infinity|null|\[object/, `${today}: ${page.match(/.{0,80}(undefined|NaN|Infinity|null|\[object).{0,40}/)?.[0]}`);
      }
    }
  }
});

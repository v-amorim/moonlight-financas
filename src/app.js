import { localToday, money } from "./format.js";
import { html, icon } from "./html.js";
import { sampleData, sampleReceipt } from "./sample.js";
import { setMoon, showsMoon } from "./settings.js";
import { createStore } from "./store.js";
import { bar, capsPage, categoryOptions, expensePage, homePage, moneyPage, purchaseList, purchasesPage, receiptPage, settingsPage, side, stockPage } from "./views.js";

const TOAST_TIME = 5000;
const $ = (selector) => document.querySelector(selector);

let today = localToday();
const store = createStore(sampleData(today));
let draft = null;
let query = "";
let undo = null;
let toastTimer = 0;

const PAGES = {
  inicio: () => homePage(store, today, showsMoon()),
  compras: () => purchasesPage(store, today, query),
  estoque: () => stockPage(store, today),
  nota: () => receiptPage(draft ??= store.draftReceipt(sampleReceipt(today)), today),
  gasto: () => expensePage(store, today),
  tetos: () => capsPage(store, today),
  dinheiro: () => moneyPage(),
  ajustes: () => settingsPage(showsMoon())
};
const IN_BAR = new Set(["inicio", "compras", "estoque", "dinheiro"]);
const currentPage = () => (location.hash.slice(1) in PAGES ? location.hash.slice(1) : "inicio");

function render() {
  const page = currentPage();
  $("#page").innerHTML = PAGES[page]();
  $("#bar").hidden = !IN_BAR.has(page);
  $("#bar").innerHTML = bar(page);
  $("#side").innerHTML = side(page);
}

function showPage() {
  today = localToday();
  render();
  scrollTo(0, 0);
  if (currentPage() === "gasto") focusValue();
  else $("#page").focus({ preventScroll: true });
}

// Drawn inside the tap itself: a phone opens the keyboard only for a focus that happens there.
function go(page, { replace = false } = {}) {
  history[replace ? "replaceState" : "pushState"]({ inside: true }, "", `#${page}`);
  showPage();
}

function goBack() {
  if (history.state?.inside) history.back();
  else go("inicio", { replace: true });
}

function toast(message, onUndo = null) {
  undo = onUndo;
  $("#toast").innerHTML = html`<span>${message}</span>${onUndo && html`<button type="button" class="btn small" data-undo>Desfazer</button>`}`;
  $("#toast").classList.add("on");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hideToast, TOAST_TIME);
}

function hideToast() {
  $("#toast").classList.remove("on");
  $("#toast").innerHTML = "";
}

function focusValue() {
  const input = $("#expense [name=value]");
  input.focus();
  input.setSelectionRange(input.value.length, input.value.length);
}

const digitsOf = (text) => Number(text.replace(/\D/g, ""));

function changeStock(mark, id, message) {
  const name = store.products().find((product) => product.id === id).name;
  toast(`${name}: ${message}`, mark(id, today));
  render();
}

function openProduct(index) {
  const line = draft.lines[index];
  const dialog = $("#product");
  $("#product-title").textContent = line.item.name;
  $("#product-name").value = line.name;
  $("#product-names").innerHTML = html`${store.products().map((product) => html`<option value="${product.name}">`)}`;
  $("#product-category").innerHTML = categoryOptions(line.category);
  dialog.returnValue = "";
  dialog.onclose = () => {
    const name = $("#product-name").value.trim();
    if (dialog.returnValue !== "change" || !name) return;
    Object.assign(line, { name, category: $("#product-category").value });
    render();
  };
  dialog.showModal();
}

function saveReceipt() {
  const { receipt } = draft;
  const repeated = store.hasPurchase(receipt.key);
  if (!repeated) store.saveReceipt(draft);
  draft = null;
  go("inicio", { replace: true });
  toast(repeated ? "Esta nota já estava salva" : `Compra salva: R$ ${money(receipt.totalCents)}`);
}

const ACTIONS = {
  go: (page) => { $("#add").close(); if (page === "nota") draft = null; go(page); },
  back: goBack,
  add: () => $("#add").showModal(),
  undo: () => { undo?.(); hideToast(); render(); },
  clear: () => { query = ""; render(); $("#search").focus(); },
  out: (id) => changeStock(store.markOut, id, "acabou"),
  bought: (id) => changeStock(store.markBought, id, "comprado"),
  change: (index) => openProduct(Number(index)),
  saveReceipt
};

document.addEventListener("click", (event) => {
  if (event.target instanceof HTMLDialogElement) {
    const box = event.target.getBoundingClientRect();
    const outside = event.clientY < box.top || event.clientY > box.bottom || event.clientX < box.left || event.clientX > box.right;
    // Enter on a focused button also clicks, with no coordinates.
    if (outside && event.detail) event.target.close();
    return;
  }
  const target = event.target.closest("button, a");
  if (!target) return;
  const link = target.getAttribute("href");
  if (link?.startsWith("#")) {
    event.preventDefault();
    return go(link.slice(1));
  }
  const [action, value] = Object.entries(target.dataset)[0] ?? [];
  ACTIONS[action]?.(value);
});

document.addEventListener("input", ({ target }) => {
  if (target.id === "search") {
    query = target.value;
    $("#purchases").innerHTML = html`${purchaseList(store, today, query)}`;
  } else if (target.name === "value") {
    const cents = Math.min(digitsOf(target.value), 99999999);
    target.value = money(cents);
    target.style.width = `${target.value.length}ch`;
    target.form.querySelector(".go").disabled = cents === 0;
  } else if (target.name === "store") {
    const known = store.purchases().find((purchase) => purchase.store === target.value && purchase.lines.length === 1);
    if (known) target.form.elements.category.value = known.lines[0].category;
  } else if (target.id === "product-name") {
    const known = store.findProduct(target.value);
    if (known) $("#product-category").value = known.category;
  } else if (target.classList.contains("well")) {
    const value = digitsOf(target.value);
    target.value = value ? value.toLocaleString("pt-BR") : "";
  }
});

document.addEventListener("change", ({ target }) => {
  if (target.name === "moon") setMoon(target.checked);
});

document.addEventListener("submit", (event) => {
  if (event.target.method === "dialog") return;
  event.preventDefault();
  const fields = new FormData(event.target);
  if (event.target.id === "expense") {
    const cents = digitsOf(fields.get("value"));
    if (!cents) return;
    store.saveExpense({ store: fields.get("store"), category: fields.get("category"), date: fields.get("date"), cents });
    go("inicio", { replace: true });
    toast(`Gasto salvo: R$ ${money(cents)}`);
  } else {
    store.saveCaps(Object.fromEntries([...fields].filter(([, value]) => value).map(([name, value]) => [name, digitsOf(value) * 100])));
    go("inicio", { replace: true });
    toast("Tetos salvos");
  }
});

addEventListener("popstate", showPage);

$("#add [data-go=nota]").innerHTML = html`${icon("scan")}Ler nota`;
$("#add [data-go=gasto]").innerHTML = html`${icon("pen")}Lançar gasto`;
showPage();

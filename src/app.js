import { findKey, isFetchableKey } from "../worker/src/nfce.js";
import { bankMoveChoice, boxForm, boxPage, moveButton, moveDate, movedText } from "./box-pages.js";
import { SIGNS } from "./boxes.js";
import { cardForm, cardNamed, cardsPage, CASH, fallsText, findInvoice, invoiceOfToday, invoicePage, lastCard, NO_CARD, NOT_CREDIT, paymentNamed, paymentNames, savedPayment, typedPayment, voucherName, voucherNamed, voucherPayment } from "./cards.js";
import { anchorOf, createRates, estimateYield } from "./cdi.js";
import { clearMissing, closePopup, setValue, startControls, typeAgain, typedIn } from "./controls.js";
import { fromDocuments } from "./documents.js";
import { returnDeadline, returnEvent } from "./deadlines.js";
import { choiceField, numberField, REPEATS } from "./fields.js";
import { connect } from "./firebase.js";
import { dateIn, localToday, longDate, money, monthOf, MONTHS, weekdayDate, wholeReais } from "./format.js";
import { gatePage, setBusy, toggleEye } from "./gate.js";
import { html, icon } from "./html.js";
import { itemCost, priceRises } from "./insights.js";
import { creditCents } from "./installments.js";
import { balancePage, billForm, billsPage, boletoPage, categoryOf, categoryPage, goalForm, incomeForm, reportsPage, savedPage, YEARLY } from "./money-pages.js";
import { nextInYear } from "./money.js";
import { bar, inBar, nameOf, parentName, parentOf, side, tabs } from "./nav.js";
import { endOpening, startOpening } from "./opening.js";
import { backButton, card, section } from "./parts.js";
import { HOUSE, ownerCard, ownerNamed, ownerNames, ownerSign, personForm } from "./people.js";
import { lacksItems, pricePage, purchasePage, samePage } from "./purchase.js";
import { startReader } from "./reader.js";
import { askWorker, createReceipts } from "./receipts.js";
import { sampleData, sampleReceipt } from "./sample.js";
import { cartPage, checkPage } from "./market-pages.js";
import { keyPage, productPage, scanPage } from "./scan-pages.js";
import { setMoon, showsMoon } from "./settings.js";
import { listPage, listTotal } from "./shopping.js";
import { startSession } from "./session.js";
import { startSlide } from "./slide.js";
import { decide } from "./matching.js";
import { isDoubt, statementPage } from "./statement-pages.js";
import { isFromBank, nameOfEntry, pixIdOf, rowOf, rowsIn } from "./statements.js";
import { createStore } from "./store.js";
import { createTrip } from "./trip.js";
import { isVoucher, OTHER_INCOME } from "./vouchers.js";
import { capsPage, expensePage, foundText, homePage, purchaseList, purchasesPage, receiptPage, settingsPage, stockPage } from "./views.js";

const TOAST_TIME = 5000;
const MONTHS_AT_A_TIME = 3;
const $ = (selector) => document.querySelector(selector);

let today = localToday();
document.body.classList.add("locked");
startOpening();
let loaded = true;
const account = await connect().catch((error) => {
  console.error(error);
  loaded = false;
});
const store = createStore(account || !loaded ? fromDocuments(new Map()) : sampleData(today));
let session = null;
// Until it is "open", the login or the house password takes the whole screen.
let stage = account ? "starting" : loaded ? "open" : "unloaded";
let gate = { error: null, typed: {} };
let draft = null;
// A statement read and not saved yet, with the answers already given about it.
let bankDraft = null;
// The { boleto } or { pix } just read, which the pages under the id READ start from.
let payment = null;
const READ = "lido";
let query = "";
let monthsShown = MONTHS_AT_A_TIME;
let undo = null;
let toastTimer = 0;
let shownHash = "";
// The name just saved, for the "De quem" that asked for it.
let newPerson = null;

const notes = createReceipts({
  request: account ? askWorker(account.worker, account.token) : async (key) => ({ status: "ready", receipt: { ...sampleReceipt(today), key } }),
  onChange: noteAnswered
});
const reader = startReader({ take: takeCode, takeInvoice, takeHistory, takeStatement, redraw: render, toast });
const readyNote = (key) => notes.find(key)?.status === "ready";
const trip = createTrip({ store, today: () => today, redraw: render, toast });
// The bar code just read, which the cart asks about once its page is back.
let scanned = null;
const rates = createRates(showNews);
const earnedBy = (box) => ({ cents: estimateYield(box, rates.days(), today), from: anchorOf(box) });
const isWhole = (key) => Boolean(store.purchase(key)) && !lacksItems(store.purchase(key));

const PAGES = {
  inicio: () => homePage(store, today, showsMoon(), notes.list()),
  compras: () => purchasesPage(store, today, query, monthsShown),
  estoque: () => stockPage(store, today),
  ler: (key) => scanPage(notes.find(key), reader.problem()),
  chave: keyPage,
  mercado: () => cartPage(trip.cart(), store, today),
  codigo: () => productPage(reader.problem()),
  caixa: (key) => checkPage(trip.check(draftOf(key).receipt), draft.receipt),
  nota: (key) => receiptPage(draftOf(key), priceRises(draftOf(key), store), today, draftCard(), html`${voucherPayment(store, store.vouchersFor(draft.receipt), draftVoucher())}${ownerCard(store, draft)}`),
  gasto: (id) => expensePage(store, today, findKey(id), id === READ && payment),
  boleto: () => boletoPage(store, payment.boleto, today),
  extrato: (part) => statementPage(bankRows(), Boolean(bankDraft), part, today, store),
  categoria: (slug) => categoryPage(store, categoryOf(slug), today),
  tetos: () => capsPage(store, today),
  ajustes: () => settingsPage(store, showsMoon(), Boolean(account)),
  pessoa: (id) => personForm(store.person(id), store.people()),
  compra: (id) => purchasePage(store.purchase(id), today, store.joinedTo(id), html`${paymentOf(store.purchase(id))}${store.takesOwner(id) && ownerCard(store, store.purchase(id))}`),
  salvo: (id) => samePage(id, store.duplicateOf(id), today, true),
  mesma: (id) => samePage(id, store.duplicateOf(id), today, false),
  item: (id) => pricePage(store.prices(id), itemCost(id, store, today), today),
  lista: () => listPage(store, today, trip.cart().lines.length > 0),
  contas: () => billsPage(store, today),
  saldo: () => balancePage(store, today),
  cartoes: () => cardsPage(store, today),
  caixinhas: () => savedPage(store, today),
  relatorios: () => reportsPage(store, today),
  conta: (id) => billForm(store.bill(id), today, store, id === READ && payment.boleto),
  entrada: (id) => incomeForm(store.income(id), today, store),
  meta: (id) => goalForm(store.goal(id), today, store),
  guardado: (id) => boxPage(store.box(id), today, earnedBy(store.box(id))),
  caixinha: (id) => boxForm(store.box(id), store),
  cartao: (id) => cardForm(store.card(id), today, store),
  fatura: (address) => invoicePage(store, address, today)
};
const FIND = { categoria: categoryOf, compra: store.purchase, salvo: store.duplicateOf, mesma: store.duplicateOf, item: store.prices, boleto: () => payment?.boleto, conta: (id) => (id === READ ? payment?.boleto : store.bill(id)), entrada: store.income, meta: store.goal, guardado: store.box, caixinha: store.box, pessoa: store.person, cartao: store.card, fatura: (address) => findInvoice(store, address), ler: notes.find, nota: readyNote, caixa: (key) => readyNote(key) && trip.check(notes.find(key).receipt), extrato: () => bankDraft || bankRows().length };
const FORMS = new Set(["conta", "entrada", "meta"]);
const NAMED_FORMS = new Set(["cartao", "caixinha", "pessoa"]);
const NEEDS_NO_ID = new Set([...FORMS, ...NAMED_FORMS, "ler"]);

function route() {
  const [page, id] = location.hash.slice(1).split("/");
  if (!(page in PAGES)) return { page: "inicio" };
  const isNew = NEEDS_NO_ID.has(page) && !id;
  return FIND[page] && !isNew && !FIND[page](id) ? { page: parentOf(page) } : { page, id };
}

// The record or field a control acts on, the same after its page is drawn again.
const subjectOf = (control) => (Object.values(control.dataset)[0] || control.getAttribute("href")?.split("/").at(-1) || control.name || "").split(" ")[0];

// Drawing again replaces the focused control, so what now acts on the same record takes the focus.
function keepFocus(draw) {
  const held = $("#page").contains(document.activeElement) && document.activeElement;
  const subject = held && held.id !== "page" && subjectOf(held);
  draw();
  if (!held) return;
  const controls = [...document.querySelectorAll("#page :is(a, button, input, textarea):not(:disabled)")];
  ((subject && controls.find((control) => subjectOf(control) === subject)) || $("#page")).focus({ preventScroll: true });
}

function render() {
  document.body.classList.toggle("locked", stage !== "open");
  if (stage !== "open") {
    $("#page").innerHTML = gatePage(stage, gate.error, gate.typed);
    reader.watch();
    return;
  }
  session?.push();
  const { page, id } = route();
  closePopup();
  const { from, shortcut } = history.state ?? {};
  keepFocus(() => { $("#page").innerHTML = html`${shortcut && nameOf(page) && page !== "inicio" && backButton("lone")}${tabs(page)}${PAGES[page](id)}`; });
  const back = $("#page .back");
  if (back) {
    const name = from?.name ?? parentName(page);
    back.querySelector("span").textContent = name;
    back.ariaLabel = `Voltar para ${name}`;
  }
  document.title = page === "inicio" ? "Moonlight Finanças" : $("#page h1").textContent;
  $("#bar").hidden = !inBar(page);
  $("#bar").innerHTML = bar(page);
  $("#side").innerHTML = side(page);
  reader.watch();
}

function showPage() {
  today = localToday();
  render();
  shownHash = location.hash;
  if (stage === "starting") startOpening();
  else endOpening(() => $("#page .top .moon"));
  if (stage !== "open") return;
  const { scroll, typed } = history.state ?? {};
  scrollTo(0, scroll ?? 0);
  const { page, id } = route();
  if (page === "guardado") rates.refresh(store.boxes(), today);
  const hasValue = id === READ && Boolean((payment?.boleto ?? payment?.pix)?.cents);
  if (typed) resume(typed);
  else if ((page === "gasto" || (FORMS.has(page) && (!id || id === READ))) && !hasValue) focusValue();
  else if ((page === "conta" && hasValue) || (NAMED_FORMS.has(page) && !id)) $("#page [name=name]").focus();
  else if (page === "chave") $("#key .field").focus();
  else $("#page").focus({ preventScroll: true });
  if (page === "mercado") reader.prepare();
  if (page === "mercado" && scanned) trip.ask(scanned);
  scanned = null;
}

// The page's place in the history keeps what was typed until the way back from the new person.
function addPerson() {
  newPerson = null;
  const form = $("#page form");
  history.replaceState({ ...history.state, typed: form ? typedIn(form) : [] }, "");
  go("pessoa");
}

function resume(typed) {
  history.replaceState({ ...history.state, typed: undefined }, "");
  const form = $("#page form");
  if (form) typeAgain(form, typed);
  const owner = $("#page [name=owner]");
  if (owner && newPerson) {
    setValue(owner, newPerson);
    owner.dispatchEvent(new Event("change", { bubbles: true }));
  }
  newPerson = null;
  ($("#owner-choice") ?? $("#page")).focus({ preventScroll: true });
}

// Drawn inside the tap itself: a phone opens the keyboard only for a focus that happens there.
// The history keeps where each page was opened from, and how far down the one left behind was.
function go(page, { replace = false, shortcut = false } = {}) {
  if (replace) {
    history.replaceState(history.state, "", `#${page}`);
  } else {
    const left = route().page;
    history.replaceState({ ...history.state, scroll: scrollY }, "");
    history.pushState({ from: { page: left, name: nameOf(left) ?? $("#page h1").textContent }, shortcut }, "", `#${page}`);
  }
  showPage();
}

function goBack() {
  if (history.state?.from) history.back();
  else go(parentOf(route().page), { replace: true });
}

// The link that led to the page just left gets the focus back.
function arrive() {
  const left = shownHash;
  showPage();
  if (stage === "open") [...document.querySelectorAll("#page a")].findLast((link) => link.getAttribute("href") === left)?.focus({ preventScroll: true });
}

function toast(message, onUndo = null) {
  undo = onUndo;
  $("#toast").innerHTML = html`<span>${message}</span>${onUndo && html`<button type="button" class="btn small" data-undo>Desfazer</button>`}`;
  $("#toast").classList.add("on");
  waitToast();
}

function waitToast() {
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => ($("#toast").matches(":hover, :focus-within") ? waitToast() : hideToast()), TOAST_TIME);
}

// The button used may be the one inside the notice, which goes away with it.
function undoLast() {
  const act = undo;
  undo = null;
  const lost = $("#toast").contains(document.activeElement);
  act?.();
  hideToast();
  render();
  if (lost) $("#page").focus({ preventScroll: true });
}

function hideToast() {
  const box = $("#toast");
  box.classList.remove("on");
  // The text stays until the fade ends, unless a new notice took the box meanwhile.
  Promise.allSettled(box.getAnimations().map(({ finished }) => finished)).then(() => { if (!box.matches(".on")) box.innerHTML = ""; });
}

function focusValue() {
  const input = $("#page [name=value]");
  input.focus();
  input.setSelectionRange(input.value.length, input.value.length);
}

function showStage(next, error = null) {
  // The login's password must not show up as the house's.
  gate = { error, typed: next === stage ? gate.typed : {} };
  stage = next;
  showPage();
  retryNotes();
  const fields = document.querySelectorAll("#gate .field");
  fields[error ? fields.length - 1 : 0]?.focus();
}

// What another device sent waits for the next drawing while something is being typed here.
function showNews() {
  if (!document.querySelector("#page form:not(#list, #cart-item),#page input:focus, dialog[open]")) render();
}

async function signOut(_, button) {
  const free = setBusy(button);
  if (!await session.leave()) {
    free();
    return toast("Você continua na conta. Conecte à internet para enviar as mudanças e sair");
  }
  notes.forgetAnswers();
  trip.end();
  location.replace(location.pathname);
}

function takeCode({ key, ean, label, ...found }) {
  if (key) return takeNote(key);
  if (!ean && !label) return takePayment(found);
  scanned = { ean, label };
  goBack();
}

// The receipt of the shop just visited is compared with the cart first.
const pageOfNote = (key) => `${trip.check(notes.find(key).receipt) ? "caixa" : "nota"}/${key}`;

function takeNote(key) {
  const saved = store.purchase(key);
  if (saved && lacksItems(saved)) return go(`compra/${key}`, { replace: true });
  if (saved) {
    go("inicio", { replace: true });
    return toast("Esta nota já estava salva");
  }
  if (readyNote(key)) return go(pageOfNote(key), { replace: true });
  if (!isFetchableKey(key)) return go(`gasto/${key}`, { replace: true });
  notes.read(key);
  go(`ler/${key}`, { replace: true });
}

// The same note may come again, now from its XML.
function takeInvoice(receipt) {
  if (isWhole(receipt.key)) return takeNote(receipt.key);
  notes.keep(receipt);
  draft = null;
  go(`nota/${receipt.key}`, { replace: true });
}

function takePayment(found) {
  if (found.pix?.id && store.purchase(pixIdOf(found.pix.id))) {
    go("inicio", { replace: true });
    return toast("Este Pix já estava salvo");
  }
  payment = found;
  go(found.boleto ? "boleto" : `gasto/${READ}`, { replace: true });
}

// A bank slip without a value leaves it for the person to type in the bill.
function takeBill(id) {
  const { cents } = payment.boleto;
  if (!cents) return go(`conta/${id}`);
  const restore = store.setBillCents(id, cents);
  payment = null;
  go("contas", { replace: true });
  toast(`${store.bill(id).name} agora é R$ ${money(cents)}`, restore);
}

function takeHistory(receipts) {
  const { count, undo } = store.saveHistory(receipts);
  if (!count) return toast("Estas compras já estavam salvas");
  go("compras", { replace: true });
  toast(`${count} ${count === 1 ? "compra antiga salva" : "compras antigas salvas"}`, undo);
}

// Of a saved statement only the questions are left to see.
function bankRows() {
  const { rows } = store.statement(bankDraft);
  return bankDraft ? rowsIn(rows, bankDraft.statements) : rows.filter(isDoubt);
}

function takeStatement(accounts) {
  const statements = accounts.filter(({ entries }) => entries.length);
  if (!statements.length) return toast("Este extrato não tem lançamentos");
  bankDraft = { statements, decisions: [] };
  go("extrato", { replace: route().page === "ler" });
}

function answerBank(value) {
  const [id, answer] = value.split(" ");
  const line = rowOf(bankRows(), id);
  // Money that went to no box of the house was still only moved.
  const none = line.candidates[0].box ? "transfer" : line.entry.cents < 0 ? "new" : "income";
  const decision = decide(line, line.candidates[answer] ?? { status: none });
  let restore;
  if (bankDraft) {
    const { decisions } = bankDraft;
    decisions.push(decision);
    restore = () => decisions.splice(decisions.indexOf(decision), 1);
  } else {
    restore = store.answer(decision);
  }
  if (bankRows().some(isDoubt)) render();
  else goBack();
  toast(`Respondido: ${nameOfEntry(line.entry)}`, restore);
}

function saveStatement() {
  const restore = store.saveStatement(bankDraft);
  bankDraft = null;
  go("inicio", { replace: true });
  toast("Extrato salvo", restore);
}

function noteAnswered(key) {
  const here = route();
  if (stage !== "open" || here.page !== "ler" || here.id !== key) return showNews();
  const { status, error } = notes.find(key);
  if (status === "refused") return render();
  if (status === "ready") return go(pageOfNote(key), { replace: true });
  go("inicio", { replace: true });
  toast(error === "offline" ? "Nota guardada até a internet voltar" : "Nota guardada até a Sefaz responder");
}

function retryNotes() {
  if (stage === "open" && !document.hidden) notes.retry();
}

function askAgain() {
  notes.read(route().id);
  render();
}

// A refused note seen by the person has nothing left to wait for.
function leaveNote() {
  const note = notes.find(route().id);
  if (note?.status === "refused") {
    notes.drop(note.key);
    toast("Nota descartada", () => notes.putBack(note));
  }
  goBack();
}

function draftOf(key) {
  if (draft?.receipt.key !== key) draft = { ...store.draftReceipt(notes.find(key).receipt), owner: store.purchase(key)?.owner };
  return draft;
}

const draftCard = () => (creditCents(draft.receipt) ? store.card(draft.card) ?? lastCard(store) : undefined);

const paymentOf = (purchase) => (store.takesPayment(purchase.id) ? typedPayment(store, purchase)
  : html`${store.takesCard(purchase.id) && savedPayment(purchase, store.cards())}${voucherPayment(store, store.vouchersFor(purchase), store.voucherOf(purchase))}`);

// The voucher used last, since a house tends to repeat it. With a single one there is nothing to choose.
function draftVoucher() {
  const able = store.vouchersFor(draft.receipt);
  const last = store.purchases().find(({ voucher }) => able.some(({ id }) => id === voucher))?.voucher;
  return able.length > 1 ? able.find(({ id }) => id === (draft.voucher ?? last)) ?? able[0] : undefined;
}

function showMoreMonths() {
  const before = document.querySelectorAll("#purchases a").length;
  monthsShown += MONTHS_AT_A_TIME;
  render();
  document.querySelectorAll("#purchases a")[before].focus({ preventScroll: true });
}

const digitsOf = (text) => Number(text.replace(/\D/g, ""));

function changeStock(mark, id, message) {
  const name = store.products().find((product) => product.id === id).name;
  toast(`${message}: ${name}`, mark(id, today));
  render();
}

// A typed expense has a category and no product, so the panel asks only for the category.
function openProduct({ title, name = "", category, warrantyMonths = null }, save) {
  const dialog = $("#product");
  const field = $("#product-name");
  $("#product-title").textContent = title;
  field.value = name;
  field.disabled = field.hidden = $("[for=product-name]").hidden = !name;
  $("#product-choice").innerHTML = choiceField("category", category, "product-category");
  $("#product-warranty").innerHTML = warrantyMonths === null ? "" : card(html`<label class="row"><span>Garantia</span>
    ${numberField({ id: "warranty", name: "warranty", value: warrantyMonths, min: 0, max: 120, unit: ["mês", "meses"] })}</label>`);
  // Takes the focus when the name is hidden, or the button that closes would.
  $("#product-category").autofocus = true;
  $("#product [value=change]").textContent = name ? "Trocar produto" : "Trocar categoria";
  dialog.returnValue = "";
  clearMissing(field);
  dialog.onclose = () => {
    const typed = field.value.trim();
    if (dialog.returnValue !== "change" || (name && !typed)) return;
    save({ name: typed, category: $("#product [name=category]").value }, digitsOf($("#warranty")?.value ?? ""));
    render();
  };
  dialog.showModal();
}

function changeDraft(index) {
  const line = draft.lines[index];
  openProduct({ title: line.item.name, name: line.name, category: line.category }, (choice) => Object.assign(line, choice));
}

function fixLine(index) {
  const { id } = route();
  const { store: place, lines } = store.purchase(id);
  const { raw, name, category, warrantyMonths = 0 } = lines[index];
  const isDevice = Boolean(raw) && (category === "Eletrônicos" || warrantyMonths > 0);
  openProduct({ title: raw ?? place, name, category, warrantyMonths: isDevice ? warrantyMonths : null }, (choice, months) => {
    store.changeLine(id, index, choice);
    if (isDevice) store.setWarranty(id, index, months);
  });
}

// The days to return start when the purchase arrives, so that is when the calendar is offered.
function markArrived(id) {
  const undoArrival = store.markArrived(id, today);
  const purchase = store.purchase(id);
  const dialog = $("#return");
  render();
  $("#return p").textContent = weekdayDate(returnDeadline(purchase));
  $("#return .go").dataset.calendar = id;
  dialog.onclose = () => toast(`Chegou: ${purchase.store}`, undoArrival);
  dialog.showModal();
}

function saveToCalendar(id) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([returnEvent(store.purchase(id))], { type: "text/calendar" }));
  link.download = "prazo-para-devolver.ics";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), TOAST_TIME);
  $("#return").close();
}

function removePurchase() {
  const { id } = route();
  const { store: place, totalCents, lines } = store.purchase(id);
  const restore = store.removePurchase(id);
  goBack();
  toast(`${lines[0].productId ? "Compra apagada" : "Gasto apagado"}: ${place}, R$ ${money(totalCents)}`, restore);
}

function payBill(value) {
  const [id, month] = value.split(" ");
  const { name, cents, varies } = store.bill(id);
  const pay = (paidCents) => {
    toast(`Conta paga: ${name}`, store.payBill(id, month, today, paidCents));
    render();
  };
  if (varies) askPaid(name, cents, pay);
  else pay();
}

// A bill that changes every month asks how much came, starting from the last value.
function askPaid(name, cents, pay) {
  const dialog = $("#paid");
  const input = $("#paid [name=value]");
  // "Energia" fits in the middle of the sentence in small letters, and "IPVA" does not.
  const inside = /^.[A-ZÀ-Ý]/.test(name) ? name : name[0].toLowerCase() + name.slice(1);
  $("#paid-title").textContent = `Quanto veio a conta de ${inside}?`;
  input.value = money(cents);
  input.style.width = `${input.value.length}ch`;
  $("#paid .go").disabled = false;
  dialog.returnValue = "";
  dialog.onclose = () => { if (dialog.returnValue === "pay") pay(digitsOf(input.value)); };
  dialog.showModal();
  input.setSelectionRange(input.value.length, input.value.length);
}

function fitCap(input) {
  input.style.width = `${(input.value || input.placeholder).length}ch`;
}

function askCap(name) {
  const dialog = $("#cap");
  const input = $("#cap [name=cap]");
  const cap = store.caps()[name];
  $("#cap-title").textContent = `Teto de ${name}`;
  input.value = cap ? wholeReais(cap) : "";
  fitCap(input);
  dialog.returnValue = "";
  dialog.onclose = () => {
    if (dialog.returnValue !== "save") return;
    const typed = digitsOf(input.value) * 100;
    // Read again, since the other device may have changed a cap while this one was typed.
    const { [name]: _, ...others } = store.caps();
    store.saveCaps(typed ? { ...others, [name]: typed } : others);
    render();
    toast(typed ? `Teto salvo: ${name}` : `Sem teto: ${name}`);
  };
  dialog.showModal();
  input.setSelectionRange(input.value.length, input.value.length);
}

const readMove = () => {
  const fields = new FormData($("#move .stack"));
  return { kind: fields.get("kind") ?? "start", cents: digitsOf(fields.get("value")), date: fields.get("date") };
};

function openMove(value) {
  const [kind, id] = value.split(" ");
  const box = store.box(id);
  askMove({ title: box.name, kind, held: box.cents, earned: earnedBy(box).cents }, () => {
    const move = readMove();
    toast(movedText(move.kind, move.cents, box.name), store.saveMove({ box: id, ...move }));
  });
}

function correctMove(id) {
  if (isFromBank(id)) return askBox(id);
  const box = store.box(route().id);
  const move = box.moves.find((each) => each.id === id);
  // Without this move, so that one taken out can be typed again.
  const held = Math.max(0, box.cents - SIGNS[move.kind] * move.cents);
  askMove({ ...move, title: "Mudar movimento", held }, (answer) => {
    if (answer === "remove") toast("Movimento apagado", store.removeMove(id));
    else toast("Movimento salvo", store.saveMove({ id, box: box.id, ...readMove() }));
  });
}

function askMove({ id = "", title, kind, cents = 0, date, held, earned = 0 }, done) {
  const dialog = $("#move");
  const input = $("#move [name=value]");
  Object.assign(dialog.dataset, { id, held, earned });
  $("#move-title").textContent = title;
  for (const choice of document.querySelectorAll("#move [name=kind]")) choice.checked = choice.value === kind;
  $("#move-date").innerHTML = moveDate(today, date);
  $("#move .remove").hidden = !id;
  setMoveCents(cents);
  drawMove();
  dialog.returnValue = "";
  dialog.onclose = () => {
    if (!dialog.returnValue) return;
    done(dialog.returnValue);
    render();
  };
  dialog.showModal();
  input.setSelectionRange(input.value.length, input.value.length);
}

function askBox(id) {
  const dialog = $("#which");
  $("#which .stack").innerHTML = bankMoveChoice(store.bankMove(id), store, today);
  dialog.returnValue = "";
  dialog.onclose = () => {
    if (!dialog.returnValue) return;
    const box = store.box(dialog.returnValue);
    toast(box ? `Agora em ${box.name}` : "Fora das caixinhas", store.changeBox(id, box?.id));
    render();
  };
  dialog.showModal();
}

function setMoveCents(cents) {
  const input = $("#move [name=value]");
  input.value = money(cents);
  input.style.width = `${input.value.length}ch`;
}

// The yield starts from the estimate, which leaves with its tab unless the person changed it.
function chooseMove() {
  const { kind, cents } = readMove();
  const earned = Number($("#move").dataset.earned);
  if (kind === "yield" && !cents) setMoveCents(earned);
  else if (kind !== "yield" && cents === earned) setMoveCents(0);
  drawMove();
}

// The button says what it will do, and no more leaves a box than it holds.
function drawMove() {
  const { kind, cents } = readMove();
  const held = Number($("#move").dataset.held);
  const isTooMuch = kind === "take" && cents > held;
  $("#move-limit").textContent = isTooMuch ? `Esta caixinha tem R$ ${money(held)}` : "";
  $("#move .go").textContent = $("#move").dataset.id ? "Salvar" : moveButton(kind, cents);
  $("#move .go").disabled = !cents || isTooMuch;
}

function unpayBill(value) {
  const [id, month] = value.split(" ");
  store.unpayBill(id, month);
  goBack();
  toast(`Pagamento desmarcado: ${store.bill(id).name}`);
}

const MONEY = {
  bill: { find: store.bill, remove: store.endBill, done: "Conta apagada" },
  income: { find: store.income, remove: store.removeIncome, done: "Entrada apagada" },
  goal: { find: store.goal, remove: store.removeGoal, done: "Meta apagada" },
  person: { find: store.person, remove: store.removePerson, done: "Pessoa apagada" },
  box: { find: store.box, remove: store.removeBox, done: "Caixinha apagada" },
  card: { find: store.card, remove: store.removeCard, done: "Cartão apagado" }
};

function removeMoney(value) {
  const [kind, id] = value.split(" ");
  const { find, remove, done } = MONEY[kind];
  const { name } = find(id);
  const restore = remove(id);
  goBack();
  toast(`${done}: ${name}`, restore);
}

function fillYearly({ value, form: { elements } }) {
  elements.name.value = value;
  clearMissing(elements.name);
  setValue(elements.repeat, REPEATS.year);
  if (YEARLY[value]) setValue(elements.yearMonth, YEARLY[value]);
}

// A yearly bill whose month stays the same keeps its first year. One read from a bank slip starts in the month it is due.
function repeatOf(bill, fields, due) {
  const repeat = Object.keys(REPEATS).find((kind) => REPEATS[kind] === fields.get("repeat"));
  const from = due && { from: monthOf(due) };
  if (repeat === "times") return { repeat, times: Number(fields.get("times")), ...from };
  if (repeat === "month") return { repeat, ...from };
  const number = MONTHS.indexOf(fields.get("yearMonth")) + 1;
  const isSame = bill?.repeat === "year" && Number(bill.from.slice(5)) === number;
  return isSame ? { repeat } : { repeat, from: nextInYear(number, Number(fields.get("day")), today) };
}

const ownerIn = (fields) => ({ owner: ownerNamed(store, fields.get("owner")) });

function saveIncome({ dataset: { id } }, fields) {
  const [cents, type] = [digitsOf(fields.get("value")), fields.get("type")];
  if (!cents) return;
  const income = { name: type === OTHER_INCOME ? fields.get("name").trim() : type, cents, date: fields.get("date"), monthly: Boolean(fields.get("monthly")), ...ownerIn(fields) };
  // The menus find a voucher by its name and owner, so two never share both.
  const label = isVoucher(income) && voucherName(store, income);
  const other = label && voucherNamed(store, label);
  if (other && other.id !== id) return toast(`Já existe ${label}. Mude De quem`);
  finishMoney("Entrada salva", store.saveIncome(id, income, today, digitsOf(fields.get("balance") ?? "")));
}

function chooseType({ value, form: { elements } }) {
  elements.name.disabled = value !== OTHER_INCOME;
  elements.balance.disabled = !isVoucher({ name: value });
}

function savePerson({ dataset: { id } }, fields) {
  const name = fields.get("name").trim();
  const other = ownerNamed(store, name);
  if (name === HOUSE || (other && other !== id)) return toast(`Já existe ${name}. Use outro nome`);
  const restore = store.savePerson(id, { name, sign: fields.get("sign") });
  const { from } = history.state ?? {};
  if (!from || from.page === parentOf("pessoa")) return finishMoney("Pessoa salva", restore);
  newPerson = name;
  history.back();
  // With no undo: it draws the page again, which would empty the form.
  toast("Pessoa salva");
}

function saveMoney(form, fields) {
  const cents = digitsOf(fields.get("value"));
  const name = fields.get("name").trim();
  if (!cents || !name) return;
  const id = form.dataset.id;
  if (form.id === "bill") {
    const due = route().id === READ && payment.boleto.due;
    const { from, day } = store.saveBill(id, { name, day: Number(fields.get("day")), cents, varies: fields.has("varies"), ...ownerIn(fields), ...repeatOf(store.bill(id), fields, due) }, today);
    finishMoney(from > monthOf(today) ? `Conta salva: vence em ${longDate(dateIn(from, day), today)}` : "Conta salva");
    payment = null;
  } else {
    finishMoney("Meta salva", store.saveGoal(id, { name, targetCents: cents, savedCents: digitsOf(fields.get("saved")), until: fields.get("until") }, fields.getAll("box")));
  }
}

const cardDays = (fields) => ({ closes: digitsOf(fields.get("closes")), due: digitsOf(fields.get("due")) });

// The menus find a card by its name, so two cards never share one.
function saveCard(form, fields) {
  const name = fields.get("name").trim();
  const { id } = form.dataset;
  const other = cardNamed(store, name);
  if ([NOT_CREDIT, CASH, NO_CARD].includes(name) || voucherNamed(store, name) || (other && other.id !== id)) return toast(`Já existe ${name}. Use outro nome`);
  finishMoney("Cartão salvo", store.saveCard(id, { name, ...cardDays(fields), ...ownerIn(fields) }));
}

function saveBox(form, fields) {
  const start = fields.has("saved") && { cents: digitsOf(fields.get("saved")), date: today };
  finishMoney("Caixinha salva", store.saveBox(form.dataset.id, { name: fields.get("name").trim(), cdi: digitsOf(fields.get("cdi")) || undefined, ...ownerIn(fields) }, start));
  rates.refresh(store.boxes(), today);
}

function finishMoney(message, onUndo) {
  const parent = parentOf(route().page);
  if ([parent, "guardado"].includes(history.state?.from?.page)) history.back();
  else go(parent, { replace: true });
  toast(message, onUndo);
}

function finishPurchase(id, message) {
  if (store.duplicateOf(id)) return go(`salvo/${id}`, { replace: true });
  go("inicio", { replace: true });
  toast(message);
}

function answerSame(value) {
  const [id, answer] = value.split(" ");
  const isSame = answer === "yes";
  const isJustSaved = route().page === "salvo";
  const restore = store.answerDuplicate(store.duplicateOf(id), isSame);
  if (store.duplicateOf(id)) render();
  else if (isJustSaved) go("inicio", { replace: true });
  else goBack();
  toast(isSame ? "Os dois contam como um gasto só" : "São dois gastos", restore);
}

function separate(id) {
  const restore = store.separate(id);
  render();
  toast("Agora são dois gastos", restore);
}

function saveReceipt() {
  const { receipt } = draft;
  const repeated = isWhole(receipt.key);
  if (trip.check(receipt)) trip.end();
  if (!repeated) store.saveReceipt({ ...draft, card: draftCard()?.id, voucher: draftVoucher()?.id });
  notes.drop(receipt.key);
  draft = null;
  finishPurchase(receipt.key, repeated ? "Esta nota já estava salva" : `Compra salva: R$ ${money(receipt.totalCents)}`);
}

const ACTIONS = {
  go: (page) => { $("#add").close(); go(page); },
  back: goBack,
  add: () => $("#add").showModal(),
  undo: undoLast,
  clear: () => { query = ""; render(); $("#search").focus(); },
  more: showMoreMonths,
  out: (id) => changeStock(store.markOut, id, "Acabou"),
  bought: (id) => changeStock(store.markBought, id, "Marcado como comprado"),
  change: changeDraft,
  fix: fixLine,
  arrived: markArrived,
  calendar: saveToCalendar,
  removePurchase,
  saveReceipt,
  camera: reader.retry,
  file: reader.pickFile,
  bill: takeBill,
  newPerson: addPerson,
  note: (key) => go(pageOfNote(key)),
  take: (name) => trip.ask({ name }),
  line: trip.correct,
  statement: () => { $("#add").close(); reader.pickFile("statement"); },
  answer: answerBank,
  same: answerSame,
  separate,
  saveStatement,
  askAgain,
  leaveNote,
  pay: payBill,
  cap: askCap,
  move: openMove,
  correct: correctMove,
  unpay: unpayBill,
  removeMoney,
  invoice: (address) => go(`fatura/${address}`, { replace: true }),
  eye: (_, button) => toggleEye(button),
  retry: () => location.reload(),
  signOut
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
    return go(link.slice(1), { shortcut: Boolean(target.closest("#page")) && !target.closest(".tabs") });
  }
  const [action, value] = Object.entries(target.dataset)[0] ?? [];
  ACTIONS[action]?.(value, target);
});

startSlide((page) => html`${tabs(page)}${PAGES[page]()}`);

document.addEventListener("keydown", (event) => {
  const typing = event.target.matches("input, textarea") || document.querySelector("dialog[open]");
  if (event.key.toLowerCase() !== "z" || event.shiftKey || !(event.ctrlKey || event.metaKey) || typing || !undo) return;
  event.preventDefault();
  undoLast();
});

document.addEventListener("input", ({ target }) => {
  if (target.id === "search") {
    query = target.value;
    $("#purchases").innerHTML = html`${purchaseList(store, today, query, monthsShown)}`;
    $("#found").textContent = foundText(store, query);
  } else if (target.name === "value") {
    const cents = Math.min(digitsOf(target.value), 99999999);
    target.value = money(cents);
    target.style.width = `${target.value.length}ch`;
    target.form.querySelector(".go").disabled = cents === 0;
    if (target.closest("#move")) drawMove();
  } else if (target.classList.contains("cents")) {
    target.value = money(Math.min(digitsOf(target.value), 99999999));
  } else if (target.name === "store") {
    const known = store.purchases().find((purchase) => purchase.store === target.value && purchase.lines.length === 1);
    if (known) setValue(target.form.elements.category, known.lines[0].category);
  } else if (target.id === "product-name") {
    const known = store.findProduct(target.value);
    if (known) setValue($("#product [name=category]"), known.category);
  } else if (target.name === "cap") {
    const value = Math.min(digitsOf(target.value), 999999);
    target.value = value ? value.toLocaleString("pt-BR") : "";
    fitCap(target);
  }
});

document.addEventListener("change", ({ target }) => {
  if (target.name === "moon") setMoon(target.checked);
  if (target.name === "kind") chooseMove();
  if (target.name === "known") fillYearly(target);
  if (target.name === "tick") {
    store.tick(target.value, target.checked, today);
    session?.push();
    $("#list-total").innerHTML = listTotal(store.shoppingList(today));
  }
});

document.addEventListener("submit", (event) => {
  if (event.target.method === "dialog") return;
  event.preventDefault();
  const fields = new FormData(event.target);
  if (event.target.id === "gate") {
    gate.typed = Object.fromEntries(fields);
    setBusy(event.target.querySelector(".go"));
    session.submit(stage, gate.typed);
  } else if (event.target.id === "key" || event.target.id === "link") {
    reader.submit(event.target);
  } else if (event.target.id === "expense") {
    const cents = digitsOf(fields.get("value"));
    if (!cents) return;
    const { key } = event.target.dataset;
    // The other device may have saved the same note while this one was typed.
    if (key && store.purchase(key)) return takeNote(key);
    const paid = route().id === READ && payment;
    if (paid?.pix?.id && store.purchase(pixIdOf(paid.pix.id))) return takePayment(paid);
    payment = null;
    const id = store.saveExpense({ key, payment: paid && (paid.pix ?? paid.boleto), store: fields.get("store"), category: fields.get("category"), date: fields.get("date"), cents, ...paymentNamed(store, fields.get("payment")), ...ownerIn(fields) });
    finishPurchase(id,`Gasto salvo: R$ ${money(cents)}`);
  } else if (event.target.id === "credit-card") {
    saveCard(event.target, fields);
  } else if (event.target.id === "income") {
    saveIncome(event.target, fields);
  } else if (event.target.id === "person") {
    savePerson(event.target, fields);
  } else if (event.target.id === "box") {
    saveBox(event.target, fields);
  } else if (event.target.classList.contains("money")) {
    saveMoney(event.target, fields);
  } else if (event.target.id === "cart-item") {
    const name = fields.get("item").trim();
    if (name) trip.ask({ name });
  } else if (event.target.id === "list") {
    const name = fields.get("item").trim();
    if (!name) return;
    const undoAdd = store.addToList(name, today);
    render();
    $("#list [name=item]").focus();
    toast(undoAdd ? `${name}: na lista` : `${name} já está na lista`, undoAdd);
  }
});

history.scrollRestoration = "manual";
addEventListener("popstate", arrive);
addEventListener("online", retryNotes);
document.addEventListener("visibilitychange", retryNotes);

startControls({
  products: () => store.products().map((product) => product.name),
  places: () => [...new Set(store.purchases().map((purchase) => purchase.store))],
  owner: () => ownerNames(store),
  voucher: () => store.vouchersFor(route().page === "compra" ? store.purchase(route().id) : draft.receipt).map((voucher) => voucherName(store, voucher)),
  payment: () => paymentNames(store),
  card: () => [...(route().page === "compra" ? [NO_CARD] : []), ...store.cards().map(({ name }) => name)]
});

function changePayment({ name, value }) {
  const { id } = route();
  const { store: place, date, installments } = store.purchase(id);
  if (name === "payment") {
    const restore = store.setPayment(id, paymentNamed(store, value));
    render();
    return toast(`${value}: ${place}`, restore);
  }
  if (name === "owner") {
    const restore = store.setOwner(id, ownerNamed(store, value));
    render();
    return toast(`${value}: ${place}`, restore);
  }
  if (name === "card") {
    const restore = store.setCard(id, cardNamed(store, value)?.id);
    render();
    return toast(`${value}: ${place}`, restore);
  }
  if (name === "voucher") {
    const restore = store.setVoucher(id, voucherNamed(store, value).id);
    render();
    return toast(`${value}: ${place}`, restore);
  }
  store.setInstallments(id, digitsOf(value), installments?.first ?? monthOf(date));
  session?.push();
}

// After the controls, which first settle what was typed.
document.addEventListener("change", ({ target }) => {
  if (target.name === "owner") target.closest(".row").querySelector("svg").outerHTML = ownerSign(store, { owner: ownerNamed(store, target.value) });
  if (["payment", "owner", "card", "installments", "voucher"].includes(target.name) && route().page === "compra") {
    changePayment(target);
  } else if (target.name === "owner" && route().page === "nota") {
    draft.owner = ownerNamed(store, target.value);
  } else if (target.name === "type") {
    chooseType(target);
  } else if (target.name === "voucher") {
    draft.voucher = voucherNamed(store, target.value).id;
  } else if (target.name === "installments") {
    const count = digitsOf(target.value);
    draft.installments = count > 1 ? { count, first: monthOf(draft.receipt.issuedAt) } : undefined;
  } else if (target.name === "card") {
    draft.card = cardNamed(store, target.value).id;
    $("#falls").textContent = fallsText(draftCard(), draft.receipt.issuedAt.slice(0, 10));
  } else if (target.form?.id === "expense" && $("#falls")) {
    const fields = new FormData(target.form);
    $("#falls").textContent = fallsText(cardNamed(store, fields.get("payment")), fields.get("date"));
  } else if (target.form?.id === "credit-card") {
    $("#card-today").textContent = invoiceOfToday(cardDays(new FormData(target.form)), today);
  }
});

$("#return .go").innerHTML = html`${icon("date")}Pôr no calendário do celular`;
const entering = [["ler", "scan", "Ler nota"], ["gasto", "pen", "Lançar gasto"], ["", "file", "Enviar extrato"]];
const settingUp = [["conta", "bill", "Nova conta"], ["cartao", "card", "Novo cartão"], ["entrada", "wallet", "Entrada ou vale"], ["caixinha", "safe", "Nova caixinha"], ["meta", "goal", "Nova meta"], ["pessoa", "person", "Nova pessoa"]];
const addButtons = (entries) => entries.map(([page, picture, name]) =>
  html`<button type="button" class="btn" ${page ? html`data-go="${page}"` : "data-statement"} ${page === "ler" && "autofocus"}>${icon(picture)}${name}</button>`);
$("#add .stack").innerHTML = html`<div class="enter">${addButtons(entering)}</div>${section("Cadastrar", html`<div class="set-up">${addButtons(settingUp)}</div>`)}`;
for (const cross of document.querySelectorAll(".cross")) cross.innerHTML = icon("close");
// Never on the development address, where a kept copy would hide the newest edit.
if (location.protocol === "https:") navigator.serviceWorker.register("sw.js");
showPage();
retryNotes();
if (account) session = startSession({ account, store, show: showStage, onChange: showNews, onProblem: (message) => toast(message) });

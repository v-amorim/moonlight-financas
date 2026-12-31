import { calendar, choiceMenu, counted, MENUS, monthGrid, readTyped, slashed, suggestionMenu, written } from "./fields.js";
import { addDays, addMonths, localToday, monthOf } from "./format.js";
import { html } from "./html.js";
import { plain } from "./names.js";

const EDGE = 8;
const APART = 4;
const SUGGESTIONS = 4;
const STEPS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

const popup = document.createElement("div");
popup.id = "popup";
popup.popover = "manual";

// The control the popup belongs to; null while it is closed.
let opener = null;
let kind = "";
let shown = "";
let sources = {};

const valueOf = (control) => control.closest(".pick").querySelector("[type=hidden]");

// Sets a picker's value from outside, so what it shows follows.
export function setValue(input, value) {
  input.value = value;
  const typed = input.parentElement.querySelector("[data-typed]");
  if (typed) typed.value = written(value);
  else input.parentElement.querySelector(".choice span").textContent = value;
}

const isTick = ({ type }) => type === "radio" || type === "checkbox";
export const typedIn = (form) => [...form.elements].filter(({ name }) => name).map(({ name, value, checked }) => ({ name, value, checked }));

// Goes in the form's order: a field that fills others does it before they get their own values.
export function typeAgain(form, typed) {
  for (const { name, value, checked } of typed) {
    const control = [...form.elements].find((each) => each.name === name && (!isTick(each) || each.value === value));
    if (!control) continue;
    if (isTick(control)) control.checked = checked;
    else if (control.type === "hidden") setValue(control, value);
    else control.value = value;
    if (isTick(control) && !checked) continue;
    for (const event of ["input", "change"]) control.dispatchEvent(new Event(event, { bubbles: true }));
  }
}

const DRAW = {
  ...Object.fromEntries(Object.entries(MENUS).map(([name, menu]) => [name, () => choiceMenu({ ...menu, names: sources[name]?.() ?? menu.names }, valueOf(opener).value)])),
  date: () => calendar(shown, { chosen: valueOf(opener).value, today: localToday(), max: valueOf(opener).dataset.max }),
  month: () => monthGrid(shown, { chosen: valueOf(opener).value, today: localToday() })
};
const isGrid = () => kind === "date" || kind === "month";

function place() {
  const at = (opener.closest(".pick") ?? opener).getBoundingClientRect();
  popup.style.minWidth = isGrid() ? "" : `${at.width}px`;
  const { top, width, height } = popup.getBoundingClientRect();
  const chosen = popup.querySelector("[aria-selected=true]")?.getBoundingClientRect();
  // Suggestions stay off the input, or they would hide what is being typed.
  const below = at.bottom + APART;
  const wanted = kind === "suggest" ? (below + height <= innerHeight - EDGE ? below : at.top - APART - height)
    : chosen ? at.top + at.height / 2 - (chosen.top - top + chosen.height / 2) : at.top;
  popup.style.top = `${Math.max(EDGE, Math.min(wanted, innerHeight - EDGE - height))}px`;
  popup.style.left = `${Math.max(EDGE, at.right - width)}px`;
}

function show(control, nextKind, content) {
  if (opener !== control) closePopup();
  opener = control;
  kind = nextKind;
  // A dialog blocks everything outside it, so its popup lives inside it.
  const home = control.closest("dialog") ?? document.body;
  if (popup.parentElement !== home) home.append(popup);
  popup.className = isGrid() ? "grid" : "menu";
  popup.setAttribute("role", isGrid() ? "dialog" : "listbox");
  popup.setAttribute("aria-label", { date: "Calendário", month: "Meses" }[kind] ?? MENUS[kind]?.label ?? "Sugestões");
  popup.innerHTML = content;
  const opening = !popup.matches(":popover-open");
  popup.toggleAttribute("data-opening", opening);
  if (opening) popup.showPopover();
  opener.setAttribute("aria-expanded", "true");
  place();
}

export function closePopup({ refocus = false } = {}) {
  if (!opener) return;
  const control = opener;
  opener = null;
  popup.hidePopover();
  control.setAttribute("aria-expanded", "false");
  if (refocus) control.focus();
}

function openPicker(button) {
  closePopup();
  const { value } = valueOf(button);
  shown = button.dataset.pick === "date" ? monthOf(value) : value.slice(0, 4);
  opener = button;
  kind = button.dataset.pick;
  show(button, kind, DRAW[kind]());
  focusOn(value);
}

function focusOn(value) {
  const options = [...popup.querySelectorAll("[data-choose]:not(:disabled, .link)")];
  (options.find((option) => option.dataset.choose === value) ?? options[0])?.focus();
}

function turn(count) {
  shown = kind === "date" ? addMonths(shown, count) : String(Number(shown) + count);
  popup.innerHTML = DRAW[kind]();
  place();
  popup.querySelector(`[data-turn="${count}"]`).focus();
}

function choose(value) {
  const control = opener;
  closePopup({ refocus: true });
  if (!control.dataset.suggest) {
    const input = valueOf(control);
    setValue(input, value);
    input.dispatchEvent(new Event("change", { bubbles: true }));
    return;
  }
  control.value = value;
  control.dispatchEvent(new Event("input", { bubbles: true }));
}

function suggest(input) {
  const typed = plain(input.value.trim());
  const found = typed ? sources[input.dataset.suggest]().filter((name) => plain(name).includes(typed) && plain(name) !== typed).slice(0, SUGGESTIONS) : [];
  if (found.length) show(input, "suggest", suggestionMenu(found));
  else closePopup();
}

function moveInMenu(down) {
  const options = [...popup.querySelectorAll(".option")];
  const next = options.indexOf(document.activeElement) + down;
  if (next < 0 && kind === "suggest") opener.focus();
  else options[Math.min(Math.max(next, 0), options.length - 1)].focus();
}

function moveInGrid(across, down) {
  const from = document.activeElement.dataset.choose;
  if (!from) return focusOn(valueOf(opener).value);
  const next = kind === "date" ? addDays(from, across + down * 7) : addMonths(from, across + down * 3);
  const { max } = valueOf(opener).dataset;
  if (max && next > max) return;
  const page = kind === "date" ? monthOf(next) : next.slice(0, 4);
  if (page !== shown) {
    shown = page;
    popup.innerHTML = DRAW[kind]();
    place();
  }
  focusOn(next);
}

function setNumber(input, value) {
  const { min, max, one, many } = input.dataset;
  const next = Math.min(Math.max(value, min), max);
  input.value = counted(next, one, many);
  const [less, more] = input.parentElement.querySelectorAll("[data-step]");
  less.disabled = next === Number(min);
  more.disabled = next === Number(max);
}

const numberIn = (text) => Number(text.replace(/\D/g, ""));

function markMissing(input) {
  if (input.getAttribute("aria-invalid") === "true") return;
  input.setAttribute("aria-invalid", "true");
  const line = html`<small class="missing" role="alert">Preencha este campo</small>`;
  const name = input.closest(".row")?.querySelector("span");
  if (name) name.insertAdjacentHTML("beforeend", line);
  else input.insertAdjacentHTML("afterend", line);
}

export function clearMissing(input) {
  input.removeAttribute("aria-invalid");
  (input.closest(".row") ?? input.parentElement).querySelector(".missing")?.remove();
}

function onKey(event) {
  // A name wraps in its field, but it is still one line of text.
  if (event.key === "Enter" && event.target.matches("textarea")) {
    event.preventDefault();
    return event.target.form.requestSubmit();
  }
  const step = STEPS[event.key];
  if (step || event.key === "Tab") popup.setAttribute("data-keys", "");
  if (!opener) {
    if (event.key !== "ArrowDown") return;
    if (event.target.dataset.suggest) return suggest(event.target);
    if (!(event.target.dataset.pick in MENUS)) return;
    event.preventDefault();
    return openPicker(event.target);
  }
  if (event.key === "Tab") {
    // Inside a calendar Tab walks its buttons, and past the first or the last it leaves from the field.
    const walk = [...popup.querySelectorAll("button:not([tabindex], :disabled)")];
    const leaves = document.activeElement === (event.shiftKey ? walk[0] : walk.at(-1));
    if (!isGrid() || leaves) closePopup({ refocus: popup.contains(document.activeElement) });
    return;
  }
  if (event.key === "Escape") closePopup({ refocus: true });
  else if (!step) return;
  else if (isGrid()) moveInGrid(...step);
  else if (step[1]) moveInMenu(step[1]);
  else return;
  // Without this, Escape would also close the dialog under the popup.
  event.preventDefault();
}

function onClick({ target, detail }) {
  const button = target.closest("button");
  if (!button) return;
  const { pick, choose: value, turn: count, step } = button.dataset;
  // A click made by Enter or Space has no pointer behind it.
  popup.toggleAttribute("data-keys", detail === 0);
  if (pick) {
    if (opener === button) closePopup();
    else openPicker(button);
  } else if (value) choose(value);
  else if (count) turn(Number(count));
  else if (step) {
    const input = button.parentElement.querySelector("input");
    setNumber(input, numberIn(input.value) + Number(step));
    input.dispatchEvent(new Event("change", { bubbles: true }));
    // Only for the keyboard: on a phone the field would open the keypad.
    if (button.disabled && detail === 0) input.focus();
  }
}

function onInput({ target, isTrusted }) {
  if (target.hasAttribute("aria-invalid")) clearMissing(target);
  if (target.matches("textarea") && /[\r\n]/.test(target.value)) target.value = target.value.replace(/\s*[\r\n]+\s*/g, " ");
  // A chosen name sends the same event as a typed one, and a longer name could still match it.
  if (target.dataset.suggest && isTrusted) suggest(target);
  if (target.dataset.typed) closePopup();
  // Only at the end of the text, or the cursor would jump while a digit in the middle is changed.
  if (target.dataset.typed && target.selectionStart === target.value.length) target.value = slashed(target.value, target.dataset.typed);
}

// What cannot be read goes back to the last good value.
function onChange({ target }) {
  if (target.dataset.typed) {
    const input = valueOf(target);
    setValue(input, readTyped(target.value, target.dataset.typed, { today: localToday(), max: input.dataset.max }) ?? input.value);
  } else if (target.dataset.min) {
    setNumber(target, numberIn(/\d/.test(target.value) ? target.value : target.defaultValue));
  }
}

// `suggestions` maps each data-suggest name, and each menu the house fills, to a function that lists the names.
export function startControls(suggestions) {
  sources = suggestions;
  document.addEventListener("click", onClick);
  document.addEventListener("input", onInput);
  document.addEventListener("change", onChange);
  document.addEventListener("keydown", onKey);
  // Typing replaces "1 vez" whole, or the new digits would join the old one.
  document.addEventListener("focusin", ({ target }) => { if (target.dataset.one) target.select(); });
  let closedByTap = false;
  const leave = ({ target }) => {
    const own = opener && [popup, opener.closest(".pick") ?? opener, ...opener.labels];
    if (!own || own.some((part) => part.contains(target))) return false;
    closePopup();
    return true;
  };
  document.addEventListener("focusin", leave);
  document.addEventListener("pointerdown", (event) => { closedByTap = leave(event); });
  // The tap that closes a popup must not also close the dialog under it.
  document.addEventListener("click", (event) => { if (closedByTap && event.target instanceof HTMLDialogElement) event.stopPropagation(); }, true);
  // Safari on a phone draws :active only when something listens for touches.
  document.body.addEventListener("touchstart", () => {}, { passive: true });
  document.addEventListener("submit", () => closePopup(), true);
  document.addEventListener("invalid", (event) => {
    event.preventDefault();
    markMissing(event.target);
    if (event.target === event.target.form.querySelector(":invalid")) event.target.focus();
  }, true);
  for (const change of ["resize", "scroll"]) addEventListener(change, () => { if (opener) place(); }, true);
}

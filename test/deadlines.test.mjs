import assert from "node:assert/strict";
import { test } from "node:test";
import { awaiting, deadlinesSoon, returnDeadline, returnEvent, warrantyEnd } from "../src/deadlines.js";
import { sampleData, sampleReceipt } from "../src/sample.js";
import { createStore } from "../src/store.js";

const TODAY = "2026-12-29";
const key = (model, n = 1) => `35261212345678000190${model}${String(n).padStart(22, "0")}`;
const online = (fields) => ({ id: key("55"), date: "2026-12-01", lines: [], ...fields });
const shop = (fields) => ({ id: key("65"), date: "2026-12-01", lines: [], ...fields });
const withReceipt = () => {
  const store = createStore(sampleData(TODAY));
  store.saveReceipt(store.draftReceipt(sampleReceipt(TODAY)));
  return store;
};

test("only recent online purchases not yet delivered await, newest first", () => {
  const older = online({ id: key("55", 2), date: "2026-11-10" });
  const newer = online({ date: "2026-12-20" });
  const list = [older, online({ date: "2026-09-01" }), shop(), online({ arrivedOn: TODAY }), newer, online({ id: "1b4e28ba-2fa1-4d2b-855f-0016d3cca427" })];
  assert.deepEqual(awaiting(list, TODAY), [newer, older]);
});

test("the return deadline is 7 days after delivery, only for a delivered online purchase", () => {
  assert.equal(returnDeadline(online({ arrivedOn: "2026-12-29" })), "2027-01-05");
  assert.equal(returnDeadline(online()), null);
  assert.equal(returnDeadline(shop({ arrivedOn: TODAY })), null);
});

test("the calendar event takes the whole last day, across the turn of the year, and escapes the shop's name", () => {
  const event = returnEvent(online({ store: "Loja; Exemplo, SA", arrivedOn: "2026-12-24" }), new Date("2026-12-24T12:00:00.123Z"));
  for (const line of ["DTSTAMP:20261224T120000Z", "DTSTART;VALUE=DATE:20261231", "DTEND;VALUE=DATE:20270101", "SUMMARY:Último dia para devolver: Loja\\; Exemplo\\, SA"]) {
    assert.ok(event.split("\r\n").includes(line), line);
  }
});

test("a warranty counts from delivery online and from the purchase in a store", () => {
  const line = { warrantyMonths: 12 };
  assert.equal(warrantyEnd(online({ arrivedOn: "2026-12-05" }), line), "2027-12-05");
  assert.equal(warrantyEnd(online(), line), null);
  assert.equal(warrantyEnd(shop(), line), "2027-12-01");
  assert.equal(warrantyEnd(shop(), {}), null);
});

test("a month without the starting day ends the warranty on the next day", () => {
  const end = (date, warrantyMonths) => warrantyEnd(shop({ date }), { warrantyMonths });
  assert.equal(end("2027-01-31", 1), "2027-03-01");
  assert.equal(end("2028-01-29", 1), "2028-02-29");
  assert.equal(end("2026-03-31", 1), "2026-05-01");
  assert.equal(end("2026-12-31", 12), "2027-12-31");
});

test("deadlines soon hold the last days of returns and warranties, by date, without past ones", () => {
  const line = { warrantyMonths: 1 };
  const delivered = online({ arrivedOn: "2026-12-25" });
  const ending = shop({ date: "2026-11-30", lines: [line] });
  const far = shop({ date: "2026-12-29", lines: [{ warrantyMonths: 2 }] });
  const past = shop({ date: "2026-11-28", lines: [line] });
  const tooEarly = online({ id: key("55", 3), arrivedOn: TODAY });
  assert.deepEqual(deadlinesSoon([delivered, ending, far, past, tooEarly], TODAY), [
    { kind: "warranty", purchase: ending, line, date: "2026-12-30", daysLeft: 1 },
    { kind: "return", purchase: delivered, line: null, date: "2027-01-01", daysLeft: 3 }
  ]);
});

test("delivery and warranty are saved, undone, and kept when the product is corrected", () => {
  const store = withReceipt();
  const purchase = () => store.purchase("sample-receipt");
  const undoArrived = store.markArrived("sample-receipt", TODAY);
  const undoWarranty = store.setWarranty("sample-receipt", 0, 12);
  store.changeLine("sample-receipt", 0, { name: "Outro nome", category: "Casa" });
  assert.equal(purchase().arrivedOn, TODAY);
  assert.equal(purchase().lines[0].warrantyMonths, 12);
  undoWarranty();
  undoArrived();
  assert.equal("arrivedOn" in purchase(), false);
  assert.equal("warrantyMonths" in purchase().lines[0], false);
});

test("zero months takes the warranty out", () => {
  const store = withReceipt();
  store.setWarranty("sample-receipt", 0, 12);
  store.setWarranty("sample-receipt", 0, 0);
  assert.equal("warrantyMonths" in store.purchase("sample-receipt").lines[0], false);
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { agreeOnKey, describeKey } from "../src/key.js";
import { isKey } from "../worker/src/nfce.js";

const ONLINE = "42261200000000000191550010000012341000056782";

test("describes a note by what its key says", () => {
  assert.deepEqual(describeKey(ONLINE), { state: "SC", month: "2026-12", cnpj: "00000000000191", number: 1234, online: true });
});

test("tells the receipt of a shop from an online note", () => {
  const receipt = describeKey("35260100000000000191650010000004817198305267");
  assert.equal(receipt.online, false);
  assert.equal(receipt.state, "SP");
});

test("gives no state for a code that names none", () => {
  assert.equal(describeKey(`99${ONLINE.slice(2)}`).state, null);
});

const swap = (key, i, digit) => key.slice(0, i) + digit + key.slice(i + 1);

test("takes a key two readings agree on", () => {
  assert.equal(agreeOnKey(ONLINE, ONLINE), ONLINE);
});

test("settles a digit the readings differ on by the check digit", () => {
  assert.equal(agreeOnKey(swap(ONLINE, 41, "5"), ONLINE), ONLINE);
  assert.equal(agreeOnKey(swap(ONLINE, 41, "5"), swap(ONLINE, 30, "7")), ONLINE);
});

test("gives no key when both readings share a mistake or lost a digit", () => {
  const misread = swap(ONLINE, 41, "5");
  assert.equal(agreeOnKey(misread, misread), null);
  assert.equal(agreeOnKey(ONLINE.slice(1), ONLINE), null);
  assert.equal(agreeOnKey("", ""), null);
});

test("gives no key when more than one mix makes sense", () => {
  // Weights 2 and 9 of the check digit: two digits that change its sum by a multiple of 11.
  const other = swap(swap(ONLINE, 42, "9"), 35, "1");
  assert.equal(agreeOnKey(other, ONLINE), null);
});

test("refuses a key whose check digit is right but whose month or CNPJ is not", () => {
  const withDigit = (base) => [..."0123456789"].map((digit) => base + digit).find((key) => isKey(key));
  for (const base of [swap(ONLINE, 4, "2"), swap(ONLINE, 19, "2")]) {
    const key = withDigit(base.slice(0, 43));
    assert.equal(agreeOnKey(key, key), null);
  }
});

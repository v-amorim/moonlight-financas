import assert from "node:assert/strict";
import { test } from "node:test";
import { describeKey, isPlausibleKey } from "../src/key.js";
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

test("takes a key that makes sense as a whole", () => {
  assert.equal(isPlausibleKey(ONLINE), true);
});

test("refuses a key with a misread, lost or missing digit", () => {
  for (const digits of [swap(ONLINE, 41, "5"), ONLINE.slice(1), ""]) assert.equal(isPlausibleKey(digits), false);
});

test("refuses a key whose check digit is right but whose month or CNPJ is not", () => {
  const withDigit = (base) => [..."0123456789"].map((digit) => base + digit).find((key) => isKey(key));
  for (const wrong of [swap(ONLINE, 4, "2"), swap(ONLINE, 19, "2")]) {
    assert.equal(isPlausibleKey(withDigit(wrong.slice(0, 43))), false);
  }
});

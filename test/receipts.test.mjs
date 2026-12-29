import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { askWorker, createReceipts } from "../src/receipts.js";

const URL = "https://worker.test/receipt";
const RECEIPT = { key: "k1", totalCents: 12196 };
const kept = new Map();
globalThis.localStorage = { getItem: (name) => kept.get(name) ?? null, setItem: (name, value) => kept.set(name, value) };

beforeEach(() => kept.clear());

function start(t, answer, getToken = async () => "token-da-ana") {
  const asked = t.mock.method(globalThis, "fetch", answer);
  const drawn = t.mock.fn();
  return { notes: createReceipts({ request: askWorker(URL, getToken), onChange: drawn }), asked: asked.mock, drawn: drawn.mock };
}

const answers = (body, status = 200) => async () => Response.json(body, { status });

test("a note asks the Worker with the login of who read it, and comes back ready", async (t) => {
  const { notes, asked, drawn } = start(t, answers(RECEIPT));
  await notes.read("k1");

  const [url, { method, headers, body }] = asked.calls[0].arguments;
  assert.deepEqual([url, method, headers.Authorization, body], [URL, "POST", "Bearer token-da-ana", '{"code":"k1"}']);
  assert.equal(notes.find("k1").status, "ready");
  assert.deepEqual(notes.find("k1").receipt, RECEIPT);
  assert.equal(drawn.callCount(), 1);
});

test("a note read with no internet is kept, survives closing the app, and is asked again later", async (t) => {
  const offline = start(t, async () => { throw new TypeError("Failed to fetch"); });
  await offline.notes.read("k1");
  const { readAt, ...rest } = offline.notes.find("k1");
  assert.deepEqual(rest, { key: "k1", status: "waiting", error: "offline" });

  t.mock.restoreAll();
  const later = start(t, answers(RECEIPT));
  await later.notes.retry();
  assert.deepEqual(later.notes.find("k1"), { key: "k1", readAt, status: "ready", receipt: RECEIPT });
  await later.notes.retry();
  assert.equal(later.asked.callCount(), 1, "a ready note is not asked again");
});

test("a login that cannot be renewed without internet leaves the note waiting", async (t) => {
  const { notes, asked } = start(t, answers(RECEIPT), async () => { throw new Error("auth/network-request-failed"); });
  await notes.read("k1");
  assert.equal(notes.find("k1").status, "waiting");
  assert.equal(asked.callCount(), 0);
});

test("only what Sefaz refuses for good stops waiting", async (t) => {
  const status = async (error, http) => {
    const { notes } = start(t, answers({ error, detail: "" }, http));
    await notes.read(error);
    t.mock.restoreAll();
    return notes.find(error).status;
  };
  assert.equal(await status("rejected", 422), "refused");
  assert.equal(await status("unreadable", 502), "refused");
  assert.equal(await status("sefaz-unreachable", 502), "waiting");
  assert.equal(await status("login-unavailable", 502), "waiting");
  assert.equal(await status("login-required", 401), "waiting");
});

test("a canceled receipt never becomes a purchase", async (t) => {
  const { notes } = start(t, answers({ ...RECEIPT, canceled: true }));
  await notes.read("k1");
  assert.deepEqual([notes.find("k1").status, notes.find("k1").error], ["refused", "canceled"]);
});

test("a refused note read again waits for the new answer, with the time it was first read", async (t) => {
  const refused = start(t, answers({ error: "rejected", detail: "Nota inexistente" }, 422));
  await refused.notes.read("k1");
  const { readAt } = refused.notes.find("k1");
  t.mock.restoreAll();
  const { notes } = start(t, answers(RECEIPT));
  const asked = notes.read("k1");
  assert.deepEqual(notes.find("k1"), { key: "k1", readAt, status: "waiting" });
  await asked;
  assert.equal(notes.find("k1").status, "ready");
});

test("signing out keeps the keys on the device, never what was bought", async (t) => {
  const { notes } = start(t, answers(RECEIPT));
  await notes.read("k1");
  notes.forgetAnswers();
  assert.doesNotMatch(kept.get("moonlight-financas:notes"), /12196/);
  assert.equal(notes.find("k1").status, "waiting");
});

test("a note read from a file is ready at once, is never asked, and leaves the device whole after signing out", async (t) => {
  const { notes, asked } = start(t, answers(RECEIPT));
  notes.keep({ key: "k2", totalCents: 30386 });
  notes.keep({ key: "k2", totalCents: 30386 });
  await notes.retry();
  assert.deepEqual(notes.list().map(({ key, status, receipt }) => [key, status, receipt.totalCents]), [["k2", "ready", 30386]]);
  notes.forgetAnswers();
  assert.deepEqual([notes.list(), asked.callCount()], [[], 0]);
});

test("a late answer from Sefaz never replaces the file sent meanwhile", async (t) => {
  const { notes } = start(t, async () => { throw new TypeError("Failed to fetch"); });
  const asked = notes.read("k1");
  notes.keep(RECEIPT);
  await asked;
  assert.deepEqual([notes.find("k1").status, notes.find("k1").receipt], ["ready", RECEIPT]);
});

test("the same paper read twice is one note, asked once at a time", async (t) => {
  const { notes, asked } = start(t, answers(RECEIPT));
  await Promise.all([notes.read("k1"), notes.read("k1"), notes.retry()]);
  assert.equal(notes.list().length, 1);
  assert.equal(asked.callCount(), 1);
});

test("two notes answered at the same time both stay, and a saved one leaves", async (t) => {
  const { notes } = start(t, async (_, { body }) => Response.json({ key: JSON.parse(body).code }));
  await Promise.all([notes.read("k1"), notes.read("k2")]);
  assert.deepEqual(notes.list().map(({ key, status }) => [key, status]), [["k2", "ready"], ["k1", "ready"]]);
  notes.drop("k1");
  assert.deepEqual(notes.list().map(({ key }) => key), ["k2"]);
});

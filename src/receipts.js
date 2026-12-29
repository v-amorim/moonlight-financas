const NOTES = "moonlight-financas:notes";
// Longer than the Worker's own three attempts at Sefaz.
const ANSWER_TIME = 90000;
// Any other error may pass by itself, so the note keeps waiting.
const FINAL = new Set(["invalid-key", "rejected", "unreadable"]);

export function askWorker(url, getToken) {
  return async (key) => {
    // Until the Worker is published its address is null.
    if (!url) return { status: "waiting", error: "sefaz-unreachable" };
    try {
      const response = await fetch(url, {
        method: "POST", headers: { Authorization: `Bearer ${await getToken()}` }, body: JSON.stringify({ code: key }),
        signal: AbortSignal.timeout(ANSWER_TIME)
      });
      const body = await response.json();
      if (body.canceled) return { status: "refused", error: "canceled" };
      if (response.ok) return { status: "ready", receipt: body };
      return { status: FINAL.has(body.error) ? "refused" : "waiting", error: body.error, detail: body.detail };
    } catch {
      return { status: "waiting", error: "offline" };
    }
  };
}

// Notes read on this device and not saved as a purchase yet. A note's status is "waiting", "ready" or "refused".
export function createReceipts({ request, onChange }) {
  const asking = new Set();
  const list = () => JSON.parse(localStorage.getItem(NOTES) ?? "[]");
  const save = (notes) => localStorage.setItem(NOTES, JSON.stringify(notes));

  async function ask(key) {
    if (asking.has(key)) return;
    asking.add(key);
    const answer = await request(key);
    asking.delete(key);
    save(list().map((note) => (note.key === key && note.status === "waiting" ? { key, readAt: note.readAt, ...answer } : note)));
    onChange(key);
  }

  const find = (key) => list().find((note) => note.key === key);
  const drop = (key) => save(list().filter((note) => note.key !== key));

  return {
    list,
    find,
    drop,
    putBack: (note) => save([note, ...list()]),

    // An invoice read from a file needs no answer from anyone.
    keep(receipt) {
      drop(receipt.key);
      save([{ key: receipt.key, readAt: new Date().toISOString(), status: "ready", fromFile: true, receipt }, ...list()]);
    },

    // Kept before Sefaz answers, so the paper can go away even if the app closes now.
    async read(key) {
      const readAt = find(key)?.readAt ?? new Date().toISOString();
      drop(key);
      save([{ key, readAt, status: "waiting" }, ...list()]);
      await ask(key);
    },
    retry: () => Promise.all(list().filter(({ status }) => status === "waiting").map(({ key }) => ask(key))),
    // After someone signs out, the items must not stay on the device. The keys do, and are asked again, except a file's, which Sefaz would refuse.
    forgetAnswers: () => save(list().filter(({ fromFile }) => !fromFile).map(({ key, readAt }) => ({ key, readAt, status: "waiting" })))
  };
}

import { changes, isSealed } from "./documents.js";
import { seal, unseal } from "./seal.js";

// The cloud speaks in lists of [path, value], where a null value deletes; its first list is all there is.
export function startSync({ store, cloud, key, onChange, onUnreadable }) {
  let sent = store.documents();
  // Sealing takes time, so one queue keeps the order in which things happened.
  let queue = Promise.resolve();
  // Records changed here and not handed to the cloud yet: what arrives for them is already old.
  const waiting = new Map();

  const enqueue = (job) => { queue = queue.then(job); return queue; };

  function push() {
    const now = store.documents();
    const list = changes(sent, now);
    sent = now;
    if (!list.length) return queue;
    for (const [path] of list) waiting.set(path, (waiting.get(path) ?? 0) + 1);
    return enqueue(async () => {
      const out = await Promise.all(list.map(async ([path, value]) => [path, value && isSealed(path) ? await seal(key, path, value) : value]));
      for (const [path] of list) {
        if (waiting.get(path) === 1) waiting.delete(path);
        else waiting.set(path, waiting.get(path) - 1);
      }
      // Not awaited: with no signal the cloud answers only when the signal returns.
      cloud.write(out);
    });
  }

  async function open([path, value]) {
    if (!value || !isSealed(path)) return [path, value];
    try {
      return [path, await unseal(key, path, value)];
    } catch (error) {
      if (error.name !== "OperationError") throw error;
      onUnreadable(path);
      return null;
    }
  }

  let becomeReady;
  const ready = new Promise((done) => { becomeReady = done; });
  cloud.listen((arrived) => {
    const fresh = arrived.filter(([path]) => !waiting.has(path));
    enqueue(async () => {
      const opened = (await Promise.all(fresh.map(open))).filter((entry) => entry && !waiting.has(entry[0]));
      const before = store.documents();
      store.receive(opened);
      const now = store.documents();
      for (const [path] of opened) {
        if (now.has(path)) sent.set(path, now.get(path));
        else sent.delete(path);
      }
      if (changes(before, now).length) onChange();
      becomeReady();
    });
  });

  return { push, ready };
}

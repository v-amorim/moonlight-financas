import { createLock, openLock } from "./seal.js";
import { startSync } from "./sync.js";

const SHORTEST = 12;
const WRONG = new Set(["auth/invalid-credential", "auth/wrong-password", "auth/user-not-found", "auth/invalid-email"]);
const OFFLINE = new Set(["auth/network-request-failed", "unavailable"]);

function explain(error) {
  if (WRONG.has(error.code)) return "Nome ou senha errados";
  if (OFFLINE.has(error.code)) return "Sem internet. Conecte e tente de novo";
  if (error.code === "auth/too-many-requests") return "Muitas tentativas. Espere alguns minutos";
  if (error.code === "permission-denied") return "Sua conta não faz parte desta casa";
  console.error(error);
  return "Não deu certo. Tente de novo";
}

// The browser keeps the key itself, which no script can read back; the password is never stored.
async function keys(mode, act) {
  const db = await new Promise((done, fail) => {
    const request = indexedDB.open("moonlight-financas", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("keys");
    request.onsuccess = () => done(request.result);
    request.onerror = () => fail(request.error);
  });
  try {
    return await new Promise((done, fail) => {
      const transaction = db.transaction("keys", mode);
      const request = act(transaction.objectStore("keys"));
      transaction.oncomplete = () => done(request.result);
      transaction.onabort = () => fail(transaction.error);
    });
  } finally {
    db.close();
  }
}

// Takes a person from the login to the open house. `show` draws a stage: starting, signIn, createHouse, openHouse, stuck or open.
export function startSession({ account, store, show, onChange, onProblem }) {
  let user = null;
  let lock = null;
  let sync = null;

  async function open(key) {
    show("starting");
    sync = startSync({
      store, key, onChange, cloud: account.cloud((error) => (sync?.opened ? onProblem(explain(error)) : show("stuck", explain(error)))),
      onUnreadable: () => onProblem("Um registro foi salvo com outra senha da casa e não aparece aqui")
    });
    await sync.ready;
    sync.opened = true;
    show("open");
  }

  async function keep(key) {
    await keys("readwrite", (store) => store.put(key, user));
    await open(key);
  }

  account.onUser(async (uid) => {
    if (uid && uid === user) return;
    user = uid;
    if (!uid) return show("signIn");
    show("starting");
    try {
      const key = await keys("readonly", (store) => store.get(uid));
      if (key) return await open(key);
      lock = await account.readLock();
      show(lock ? "openHouse" : "createHouse");
    } catch (error) {
      show("stuck", explain(error));
    }
  });

  const SUBMIT = {
    signIn: ({ name, password }) => account.signIn(name, password),
    async openHouse({ password }) {
      const key = await openLock(password, lock);
      if (key) await keep(key);
      else show("openHouse", "Senha errada");
    },
    async createHouse({ password }) {
      if (password.length < SHORTEST) return show("createHouse", `Use pelo menos ${SHORTEST} caracteres`);
      const made = await createLock(password);
      const kept = await account.saveLock(made.lock);
      if (kept.salt === made.lock.salt) return keep(made.key);
      lock = kept;
      show("openHouse", "Outra pessoa já criou a senha da casa");
    }
  };

  return {
    push: () => sync?.push(),

    async submit(stage, fields) {
      try {
        await SUBMIT[stage](fields);
      } catch (error) {
        show(stage, explain(error));
      }
    },

    // False when changes are still waiting for the internet.
    async leave() {
      const leaving = user;
      if (!await account.signOut()) return false;
      await keys("readwrite", (store) => store.delete(leaving));
      return true;
    }
  };
}

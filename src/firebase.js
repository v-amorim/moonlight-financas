import { KINDS } from "./documents.js";
import { plain } from "./names.js";

// Public by design: the login and the Firestore rules are what protect the data.
const CONFIG = {
  apiKey: "AIzaSyBWQ0QnXzyfKSQyLKeknRXFYnb8oKWTDcE",
  authDomain: "moonlight-financas.firebaseapp.com",
  projectId: "moonlight-financas",
  storageBucket: "moonlight-financas.firebasestorage.app",
  messagingSenderId: "668577558801",
  appId: "1:668577558801:web:da937968aea2c01edbdcb0"
};
// The published Worker's address, ending in /receipt.
const WORKER = "https://moonlight-financas.v-moonlight.workers.dev/receipt";
const SDK = "https://www.gstatic.com/firebasejs/13.5.1";
// Firebase asks for an e-mail, and here a person has only a name.
const DOMAIN = "casa.local";
// Below the most writes Firestore takes in one batch.
const BATCH = 400;
const SEND_TIME = 5000;

export async function connect() {
  const [{ initializeApp }, auth, fire] = await Promise.all(["app", "auth", "firestore"].map((part) => import(`${SDK}/firebase-${part}.js`)));
  const app = initializeApp(CONFIG);
  const users = auth.getAuth(app);
  const db = fire.initializeFirestore(app, {
    ignoreUndefinedProperties: true, localCache: fire.persistentLocalCache({ tabManager: fire.persistentMultipleTabManager() })
  });
  const lockAt = fire.doc(db, "house/lock");

  return {
    onUser: (react) => auth.onAuthStateChanged(users, (user) => react(user?.uid ?? null)),
    signIn: (name, password) => auth.signInWithEmailAndPassword(users, `${plain(name.trim())}@${DOMAIN}`, password),
    worker: WORKER,
    token: () => users.currentUser.getIdToken(),

    // Leaving erases what this device keeps, so it first waits for what was not sent yet. False means it is still here.
    async signOut() {
      const sent = await Promise.race([fire.waitForPendingWrites(db).then(() => true), new Promise((done) => setTimeout(done, SEND_TIME, false))]);
      if (!sent) return false;
      await auth.signOut(users);
      await fire.terminate(db);
      await fire.clearIndexedDbPersistence(db);
      return true;
    },

    // Only the server's answer counts: an empty cache would look like a house with no password yet.
    async readLock() {
      const found = await fire.getDocFromServer(lockAt);
      return found.exists() ? found.data() : null;
    },

    // Returns the lock that stands, because two people can create it at once.
    saveLock: (lock) => fire.runTransaction(db, async (transaction) => {
      const found = await transaction.get(lockAt);
      if (found.exists()) return found.data();
      transaction.set(lockAt, lock);
      return lock;
    }),

    cloud: (onError) => ({
      listen(hear) {
        const first = new Map();
        let started = false;
        for (const kind of KINDS) {
          fire.onSnapshot(fire.collection(db, "house", "data", kind), (snapshot) => {
            const list = snapshot.docChanges().map(({ type, doc }) => [`${kind}/${doc.id}`, type === "removed" ? null : doc.data()]);
            if (started) return list.length && hear(list);
            first.set(kind, [...(first.get(kind) ?? []), ...list]);
            started = first.size === KINDS.length;
            if (started) hear([...first.values()].flat());
          }, onError);
        }
      },

      write(list) {
        for (let start = 0; start < list.length; start += BATCH) {
          const batch = fire.writeBatch(db);
          for (const [path, value] of list.slice(start, start + BATCH)) {
            const at = fire.doc(db, "house", "data", ...path.split("/"));
            if (value === null) batch.delete(at);
            else batch.set(at, value);
          }
          batch.commit().catch(onError);
        }
      }
    })
  };
}

// Stands in for src/firebase.js in the screen tests. Each tab is a device; localStorage plays the server.
const PEOPLE = { ana: "senha-da-ana", bia: "senha-da-bia" };
const read = () => JSON.parse(localStorage.getItem("cloud") ?? '{"lock":null,"documents":{}}');
const write = (cloud) => localStorage.setItem("cloud", JSON.stringify(cloud));
const fail = (code) => { throw Object.assign(new Error(code), { code }); };
const online = () => { if (localStorage.getItem("offline")) fail("unavailable"); };

export async function connect() {
  let react = null;
  return {
    onUser(callback) {
      react = callback;
      callback(sessionStorage.getItem("user"));
    },
    async signIn(name, password) {
      online();
      if (PEOPLE[name] !== password) fail("auth/invalid-credential");
      sessionStorage.setItem("user", name);
      react(name);
    },
    worker: "https://worker.test/receipt",
    token: async () => `token-${sessionStorage.getItem("user")}`,
    async signOut() {
      if (localStorage.getItem("offline")) return false;
      sessionStorage.removeItem("user");
      return true;
    },
    async readLock() {
      online();
      return read().lock;
    },
    async saveLock(lock) {
      const cloud = read();
      if (!cloud.lock) write({ ...cloud, lock });
      return cloud.lock ?? lock;
    },
    cloud: () => {
      let hear = null;
      return {
        listen(callback) {
          hear = callback;
          hear(Object.entries(read().documents));
          addEventListener("storage", ({ key, oldValue, newValue }) => {
            if (key !== "cloud") return;
            const [before, after] = [oldValue, newValue].map((text) => JSON.parse(text)?.documents ?? {});
            hear([...Object.entries(after).filter(([path, value]) => JSON.stringify(before[path]) !== JSON.stringify(value)),
              ...Object.keys(before).filter((path) => !(path in after)).map((path) => [path, null])]);
          });
        },
        write(list) {
          const cloud = read();
          for (const [path, value] of list) {
            if (value === null) delete cloud.documents[path];
            else cloud.documents[path] = value;
          }
          write(cloud);
          hear(structuredClone(list));
        }
      };
    }
  };
}

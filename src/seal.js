const ITERATIONS = 600000;
const CHECK = "house";

const bytesOf = (text) => new TextEncoder().encode(text);
const toBase64 = (bytes) => btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(""));
const fromBase64 = (text) => Uint8Array.from(atob(text), (char) => char.charCodeAt(0));

// Not extractable: the device can keep the key and use it, but no script can read it back.
async function deriveKey(password, salt, iterations) {
  // Phones and computers can write one accent in two ways, and both must open the same house.
  const typed = await crypto.subtle.importKey("raw", bytesOf(password.normalize("NFKC")), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt: fromBase64(salt), iterations }, typed,
    { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

// `place` is where the record is stored. A sealed record moved to another place does not open.
export async function seal(key, place, value) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const text = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: bytesOf(place) }, key, bytesOf(JSON.stringify(value)));
  return { iv: toBase64(iv), text: toBase64(new Uint8Array(text)) };
}

export async function unseal(key, place, { iv, text }) {
  const opened = await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromBase64(iv), additionalData: bytesOf(place) }, key, fromBase64(text));
  return JSON.parse(new TextDecoder().decode(opened));
}

// The lock is stored readable beside the data. It tells a right password from a wrong one and gives neither away.
export async function createLock(password) {
  const salt = toBase64(crypto.getRandomValues(new Uint8Array(16)));
  const key = await deriveKey(password, salt, ITERATIONS);
  return { key, lock: { salt, iterations: ITERATIONS, check: await seal(key, "lock", CHECK) } };
}

// The key, or null for a wrong password.
export async function openLock(password, { salt, iterations, check }) {
  const key = await deriveKey(password, salt, iterations);
  try {
    await unseal(key, "lock", check);
    return key;
  } catch (error) {
    if (error.name === "OperationError") return null;
    throw error;
  }
}

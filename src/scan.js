import { findKey } from "../worker/src/nfce.js";
import { localToday } from "./format.js";
import { isPlausibleKey } from "./key.js";
import { readPayment } from "./pix-receipt.js";

// Chrome on Android reads codes by itself; iPhones and computers need this library.
const LIBRARY = "https://cdn.jsdelivr.net/npm/barcode-detector@3.2.6/+esm";
// The bars of an online purchase's note and of a bank slip are drawn in different formats.
const FORMATS = ["qr_code", "code_128", "itf", "ean_13", "ean_8"];
const PAUSE = 100;
const REOPEN = 500;
const WRONG_SURE = 800;
const WRONG_GONE = 2000;

const wait = (time) => new Promise((done) => setTimeout(done, time));

let opening = null;

export const readerError = (cause) => Object.assign(new Error("The code reader did not load", { cause }), { name: "ReaderError" });

async function openReader() {
  const native = await globalThis.BarcodeDetector?.getSupportedFormats();
  if (FORMATS.every((format) => native?.includes(format))) return new BarcodeDetector({ formats: FORMATS });
  const library = await import(LIBRARY);
  return new library.BarcodeDetector({ formats: FORMATS });
}

function getReader() {
  opening ??= openReader().catch((cause) => {
    opening = null;
    throw readerError(cause);
  });
  return opening;
}

// A bank slip has as many digits as a key, and some pass for one by the check digit alone.
export function readCode(text) {
  const [key, payment] = [findKey(text), readPayment(text, localToday())];
  return key && (!payment || isPlausibleKey(key)) ? { key } : payment;
}

async function readCodes(image, read) {
  const codes = await (await getReader()).detect(image);
  const found = codes.map(({ rawValue }) => read(rawValue)).filter(Boolean);
  return { code: found.find(({ key }) => key) ?? found[0] ?? null, seen: codes.length > 0 };
}

export const findCode = async (image, read = readCode) => (await readCodes(image, read)).code;

// Tells when the only codes in sight, for a while, are of another kind. A box can show its QR code a moment before its bars.
export function watchWrong(tell) {
  let [since, last, told] = [null, 0, false];
  return (isWrong, now) => {
    if (isWrong) {
      since ??= now;
      last = now;
    } else if (since !== null && now - last > WRONG_GONE) since = null;
    const is = since !== null && last - since >= WRONG_SURE;
    if (is !== told) tell(told = is);
  };
}

function lastFrame(video) {
  const still = Object.assign(document.createElement("canvas"), { width: video.videoWidth, height: video.videoHeight });
  still.getContext("2d").drawImage(video, 0, 0);
  return still;
}

// A phone may take a moment to let go of a camera that was just closed.
async function openCamera(signal) {
  if (!navigator.mediaDevices) throw Object.assign(new Error("No camera"), { name: "NotFoundError" });
  const open = () => navigator.mediaDevices.getUserMedia({
    audio: false, video: { facingMode: "environment", width: { ideal: 1920 }, height: { ideal: 1080 } }
  });
  try {
    return await open();
  } catch (error) {
    if (error.name !== "NotReadableError" || signal.aborted) throw error;
    await wait(REOPEN);
    return open();
  }
}

async function watchVideo(video, stream, signal, read, watch, loading, settle) {
  video.srcObject = stream;
  await video.play();
  await loading;
  while (!signal.aborted) {
    const { code, seen } = await readCodes(video, read);
    if (signal.aborted) return null;
    const found = settle(code);
    if (found) return { code: found, still: lastFrame(video) };
    watch(seen && !code, performance.now());
    await wait(PAUSE);
  }
  return null;
}

// Resolves with the first code the camera sees and the picture it was in, or null once the signal aborts. `settle` may hold a code until more is known.
export async function readCamera(video, signal, read, { onWrong = () => {}, settle = (code) => code } = {}) {
  const loading = getReader();
  loading.catch(() => {});
  const stream = await openCamera(signal);
  // With a weak signal the reader may never answer, and the camera cannot wait for it to be let go.
  const closed = new Promise((done) => {
    if (signal.aborted) done(null);
    signal.addEventListener("abort", () => done(null), { once: true });
  });
  try {
    return await Promise.race([closed, watchVideo(video, stream, signal, read, watchWrong(onWrong), loading, settle)]);
  } finally {
    for (const track of stream.getTracks()) track.stop();
  }
}

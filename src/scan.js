import { findKey } from "../worker/src/nfce.js";
import { localToday } from "./format.js";
import { isPlausibleKey } from "./key.js";
import { readPayment } from "./pix-receipt.js";

// Chrome on Android reads codes by itself; iPhones and computers need this library.
const LIBRARY = "https://cdn.jsdelivr.net/npm/barcode-detector@3.2.6/+esm";
// The bars of an online purchase's note and of a bank slip are drawn in different formats.
const FORMATS = ["qr_code", "code_128", "itf", "ean_13", "ean_8"];
const PAUSE = 100;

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

export async function findCode(image, read = readCode) {
  const codes = await (await getReader()).detect(image);
  const found = codes.map(({ rawValue }) => read(rawValue)).filter(Boolean);
  return found.find(({ key }) => key) ?? found[0] ?? null;
}

function lastFrame(video) {
  const still = Object.assign(document.createElement("canvas"), { width: video.videoWidth, height: video.videoHeight });
  still.getContext("2d").drawImage(video, 0, 0);
  return still;
}

// Resolves with the first code the camera sees and the picture it was in, or null once the signal aborts.
export async function readCamera(video, signal, read) {
  const loading = getReader();
  loading.catch(() => {});
  if (!navigator.mediaDevices) throw Object.assign(new Error("No camera"), { name: "NotFoundError" });
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: false, video: { facingMode: "environment", width: { ideal: 1920 }, height: { ideal: 1080 } }
  });
  try {
    if (signal.aborted) return null;
    video.srcObject = stream;
    await video.play();
    await loading;
    while (!signal.aborted) {
      const code = await findCode(video, read);
      if (signal.aborted) return null;
      if (code) return { code, still: lastFrame(video) };
      await new Promise((done) => setTimeout(done, PAUSE));
    }
    return null;
  } finally {
    for (const track of stream.getTracks()) track.stop();
  }
}

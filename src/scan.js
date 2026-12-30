import { findKey, isFetchableKey } from "../worker/src/nfce.js";

// Chrome on Android reads codes by itself; iPhones and computers need this library.
const LIBRARY = "https://cdn.jsdelivr.net/npm/barcode-detector@3.2.6/+esm";
// A shop's receipt carries a QR Code, and the note of an online purchase a barcode.
const FORMATS = ["qr_code", "code_128"];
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

// Any other code in sight, such as a Pix one, is not a receipt.
export async function findCode(image) {
  const codes = await (await getReader()).detect(image);
  return codes.map(({ rawValue }) => findKey(rawValue)).find(Boolean) ?? null;
}

function lastFrame(video) {
  const still = Object.assign(document.createElement("canvas"), { width: video.videoWidth, height: video.videoHeight });
  still.getContext("2d").drawImage(video, 0, 0);
  return still;
}

// Resolves with the first key Sefaz can answer, or null once the signal aborts; any other key goes to `refuse` once.
export async function readCamera(video, signal, refuse) {
  let refused = null;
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
      const key = await findCode(video);
      if (signal.aborted) return null;
      if (key && isFetchableKey(key)) return { key, still: lastFrame(video) };
      if (key && key !== refused) refuse(refused = key);
      await new Promise((done) => setTimeout(done, PAUSE));
    }
    return null;
  } finally {
    for (const track of stream.getTracks()) track.stop();
  }
}

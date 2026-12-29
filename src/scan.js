import { readKey } from "../worker/src/nfce.js";

// Chrome on Android reads codes by itself; iPhones and computers need this library.
const LIBRARY = "https://cdn.jsdelivr.net/npm/barcode-detector@3.2.6/+esm";
const QR = { formats: ["qr_code"] };
const PAUSE = 100;

let opening = null;

async function openReader() {
  const native = await globalThis.BarcodeDetector?.getSupportedFormats();
  if (native?.includes("qr_code")) return new BarcodeDetector(QR);
  const library = await import(LIBRARY);
  return new library.BarcodeDetector(QR);
}

function getReader() {
  opening ??= openReader().catch((cause) => {
    opening = null;
    throw Object.assign(new Error("The QR Code reader did not load", { cause }), { name: "ReaderError" });
  });
  return opening;
}

// Any other code in sight, such as a Pix one, is not a receipt.
function findKey(codes) {
  for (const { rawValue } of codes) {
    try {
      return readKey(rawValue);
    } catch { /* not a receipt */ }
  }
  return null;
}

export const readImage = async (image) => findKey(await (await getReader()).detect(image));

function lastFrame(video) {
  const still = Object.assign(document.createElement("canvas"), { width: video.videoWidth, height: video.videoHeight });
  still.getContext("2d").drawImage(video, 0, 0);
  return still;
}

// Resolves with the first receipt key the camera sees and the picture it was in, or null once the signal aborts.
export async function readCamera(video, signal) {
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
    const reader = await loading;
    while (!signal.aborted) {
      const key = findKey(await reader.detect(video));
      if (signal.aborted) return null;
      if (key) return { key, still: lastFrame(video) };
      await new Promise((done) => setTimeout(done, PAUSE));
    }
    return null;
  } finally {
    for (const track of stream.getTracks()) track.stop();
  }
}

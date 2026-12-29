import { isKey, ReceiptError } from "../worker/src/nfce.js";
import { isPlausibleKey } from "./key.js";

const CODES = "https://cdn.jsdelivr.net/npm/barcode-detector@3.2.6/+esm";
const DIGITS = "https://cdn.jsdelivr.net/npm/tesseract.js@7.0.0/dist/tesseract.esm.min.js";
const FORMATS = ["qr_code", "code_128"];
// An iPhone draws nothing on a canvas above 16.7 million pixels.
const MOST_PIXELS = 16e6;
const BANDS = 4;
const KEY_LENGTH = 44;
const KEY_GROUPS = 11;
const LINES = 3;
// In glyph heights. A receipt printer leaves a whole character between two groups.
const WIDEST_GAP = 1.8;

let opening = null;

const unavailable = (cause) => new ReceiptError("reader-unavailable", cause.message);

async function openDetector() {
  const native = await globalThis.BarcodeDetector?.getSupportedFormats();
  if (FORMATS.every((format) => native?.includes(format))) return new BarcodeDetector({ formats: FORMATS });
  const library = await import(CODES);
  return new library.BarcodeDetector({ formats: FORMATS });
}

function getDetector() {
  opening ??= openDetector().catch((cause) => {
    opening = null;
    throw unavailable(cause);
  });
  return opening;
}

function makeCanvas(width, height) {
  const canvas = Object.assign(document.createElement("canvas"), { width: Math.round(width), height: Math.round(height) });
  const context = canvas.getContext("2d", { willReadFrequently: true });
  context.imageSmoothingQuality = "high";
  return { canvas, context };
}

function resize(image, scale, top = 0, height = image.height) {
  const { canvas, context } = makeCanvas(image.width * scale, height * scale);
  context.drawImage(image, 0, top, image.width, height, 0, 0, canvas.width, canvas.height);
  return canvas;
}

function turnSideways(image) {
  const { canvas, context } = makeCanvas(image.height, image.width);
  context.translate(canvas.width, 0);
  context.rotate(Math.PI / 2);
  context.drawImage(image, 0, 0);
  return canvas;
}

async function findCode(image) {
  for (const { rawValue } of await (await getDetector()).detect(image)) {
    const key = rawValue.match(/[?&]p=(\d{44})/i)?.[1] ?? rawValue;
    if (isKey(key)) return key;
  }
  return null;
}

async function readCodes(image) {
  const key = await findCode(image);
  if (key) return key;
  const scale = Math.min(2, Math.sqrt(MOST_PIXELS / (image.width * image.height)));
  if (scale > 1.3) return findCode(resize(image, scale));
  const step = image.height / BANDS;
  for (let top = 0; top < image.height - step; top += step) {
    const found = await findCode(resize(image, 1, top, Math.min(step * 1.5, image.height - top)));
    if (found) return found;
  }
  return null;
}

// Dark marks against the paper right around them, since a photo is never lit evenly.
function findInk(canvas) {
  const { width, height } = canvas;
  const { data } = canvas.getContext("2d").getImageData(0, 0, width, height);
  const gray = new Uint8Array(width * height);
  const line = width + 1;
  const sums = new Uint32Array(line * (height + 1));
  for (let y = 0; y < height; y++) {
    for (let x = 0, sum = 0; x < width; x++) {
      const i = y * width + x;
      gray[i] = data[i * 4] * .3 + data[i * 4 + 1] * .59 + data[i * 4 + 2] * .11;
      sum += gray[i];
      sums[(y + 1) * line + x + 1] = sums[y * line + x + 1] + sum;
    }
  }
  const sample = gray.filter((_, i) => i % 97 === 0).sort();
  const contrast = Math.max(6, (sample[Math.floor(sample.length * .7)] - sample[Math.floor(sample.length * .005)]) * .14);
  const ink = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    const top = Math.max(0, y - 12) * line;
    const bottom = Math.min(height, y + 13) * line;
    for (let x = 0; x < width; x++) {
      const left = Math.max(0, x - 12);
      const right = Math.min(width, x + 13);
      const mean = (sums[bottom + right] - sums[top + right] - sums[bottom + left] + sums[top + left]) / ((bottom - top) / line * (right - left));
      ink[y * width + x] = gray[y * width + x] < mean - contrast;
    }
  }
  return ink;
}

function findGlyphs(canvas) {
  const { width, height } = canvas;
  const ink = findInk(canvas);
  const glyphs = [];
  for (let start = 0; start < ink.length; start++) {
    if (!ink[start]) continue;
    let [left, right, top, bottom] = [width, 0, height, 0];
    const pending = [start];
    ink[start] = 0;
    while (pending.length) {
      const i = pending.pop();
      const x = i % width;
      const y = (i - x) / width;
      left = Math.min(left, x);
      right = Math.max(right, x + 1);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y + 1);
      for (let ny = Math.max(0, y - 1); ny <= Math.min(height - 1, y + 1); ny++) {
        for (let nx = Math.max(0, x - 1); nx <= Math.min(width - 1, x + 1); nx++) {
          if (!ink[ny * width + nx]) continue;
          ink[ny * width + nx] = 0;
          pending.push(ny * width + nx);
        }
      }
    }
    const tall = bottom - top;
    if (tall >= 6 && tall <= 60 && right - left <= tall * 6) glyphs.push({ left, right, middle: (top + bottom) / 2, tall });
  }
  return glyphs.sort((a, b) => a.left - b.left);
}

function follows(last, glyph) {
  const gap = glyph.left - last.right;
  return gap > last.tall * -.4 && gap < last.tall * WIDEST_GAP
    && Math.abs(glyph.middle - last.middle) < last.tall * .3 && Math.abs(glyph.tall / last.tall - 1) < .3;
}

function describeRow(row) {
  const first = row[0];
  const last = row.at(-1);
  const tall = row.map((glyph) => glyph.tall).sort((a, b) => a - b)[row.length >> 1];
  const groups = 1 + row.filter((glyph, i) => i && glyph.left - row[i - 1].right > tall * .27).length;
  const long = last.right - first.left;
  return {
    tall, long, groups, x: (first.left + last.right) / 2, y: (first.middle + last.middle) / 2, angle: Math.atan2(last.middle - first.middle, long),
    // Digits that touch count as one glyph, so the groups weigh more than the glyphs.
    distance: Math.abs(groups - KEY_GROUPS) + Math.abs(row.length - KEY_LENGTH) / 10
  };
}

// A key is the one line of a note made of 11 even groups of 4 digits.
function findKeyLines(page) {
  const rows = [];
  for (const glyph of findGlyphs(page)) {
    const row = rows.filter((other) => follows(other.at(-1), glyph)).sort((a, b) => b.at(-1).right - a.at(-1).right)[0];
    if (row) row.push(glyph);
    else rows.push([glyph]);
  }
  return rows.filter((row) => row.length >= KEY_GROUPS).map(describeRow)
    .filter(({ long, tall, groups }) => long > tall * 24 && long < tall * 60 && Math.abs(groups - KEY_GROUPS) <= 4)
    .sort((a, b) => a.distance - b.distance).slice(0, LINES);
}

function cutLine(image, scale, line, glyphSize, upsideDown) {
  const zoom = glyphSize / line.tall;
  const { canvas, context } = makeCanvas((line.long + line.tall * 2) * zoom, line.tall * 2.2 * zoom);
  context.fillStyle = "#fff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.translate(canvas.width / 2, canvas.height / 2);
  context.rotate((upsideDown ? Math.PI : 0) - line.angle);
  context.scale(zoom * scale, zoom * scale);
  context.drawImage(image, -line.x / scale, -line.y / scale);
  return canvas;
}

async function openDigitReader() {
  try {
    const { default: library } = await import(DIGITS);
    const reader = await library.createWorker("eng");
    await reader.setParameters({ tessedit_char_whitelist: "0123456789", tessedit_pageseg_mode: library.PSM.SINGLE_LINE });
    return reader;
  } catch (cause) {
    throw unavailable(cause instanceof Error ? cause : new Error(String(cause)));
  }
}

async function readDigits(image) {
  let reader = null;
  const read = async (canvas) => {
    reader ??= await openDigitReader();
    return (await reader.recognize(canvas)).data.text.replace(/\D/g, "");
  };
  const sizes = Math.max(image.width, image.height) > 2000 ? [2000, 3600] : [2000, 1400];
  try {
    for (const size of sizes) {
      for (const sideways of [false, true]) {
        const page = sideways ? turnSideways(image) : image;
        const scale = size / Math.max(page.width, page.height);
        for (const line of findKeyLines(resize(page, scale))) {
          for (const upsideDown of [false, true]) {
            const key = await read(cutLine(page, scale, line, 22, upsideDown));
            // The two sizes rarely share a mistake.
            if (isPlausibleKey(key) && key === await read(cutLine(page, scale, line, 32, upsideDown))) return key;
          }
        }
      }
    }
    return null;
  } finally {
    await reader?.terminate();
  }
}

// Takes a photo file or any picture a canvas can draw. A wrong key is worse than none, so a doubt gives null.
export async function readKeyFrom(picture) {
  const original = await createImageBitmap(picture);
  try {
    const scale = Math.sqrt(MOST_PIXELS / (original.width * original.height));
    const image = scale < 1 ? resize(original, scale) : original;
    return await readCodes(image) ?? await readDigits(image);
  } finally {
    original.close();
  }
}

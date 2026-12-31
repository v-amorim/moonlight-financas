// Reads the text of a picture on the device itself, away from the page so the camera never freezes. The models are PP-OCRv6 tiny (Apache-2.0).
const RUNTIME = "https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist/";
const MODELS = new URL("../models/v6/", import.meta.url);
const STEP = 32;
const INK = 0.2;
const SURE_BOX = 0.4;
const GROWTH = 1.4;
const SMALLEST_SIDE = 3;
// Shorter than this against its height, a mark says nothing about how the label is tilted.
const LONG = 3;
const LINE_HEIGHT = 48;
const LINE_WIDTH = 320;
const WIDEST_LINE = 1600;
const SURE_TEXT = 0.5;
const MEAN = [0.485, 0.456, 0.406];
const SPREAD = [0.229, 0.224, 0.225];

const median = (list) => [...list].sort((a, b) => a - b)[list.length >> 1] ?? 0;

async function open() {
  const [runtime, ...files] = await Promise.all([
    import(`${RUNTIME}ort.wasm.min.mjs`),
    ...["find-text.onnx", "read-text.onnx", "letters.json"].map(async (name) => {
      const response = await fetch(new URL(name, MODELS));
      if (!response.ok) throw new Error(`${name}: ${response.status}`);
      return name.endsWith(".json") ? response.json() : response.arrayBuffer();
    })
  ]);
  runtime.env.wasm.numThreads = 1;
  runtime.env.wasm.wasmPaths = RUNTIME;
  const [finder, reader] = await Promise.all(files.slice(0, 2).map((model) => runtime.InferenceSession.create(model, { executionProviders: ["wasm"] })));
  return { Tensor: runtime.Tensor, finder, reader, letters: files[2] };
}

// The models learned from pictures with blue first.
function toPlanes({ data }, width, height, mean, spread) {
  const size = width * height;
  const planes = new Float32Array(size * 3);
  for (let i = 0; i < size; i++) {
    for (let plane = 0; plane < 3; plane++) planes[plane * size + i] = (data[i * 4 + 2 - plane] / 255 - mean[plane]) / spread[plane];
  }
  return planes;
}

function draw(width, height, paint) {
  const context = new OffscreenCanvas(width, height).getContext("2d", { willReadFrequently: true });
  context.imageSmoothingQuality = "high";
  paint(context);
  return context.getImageData(0, 0, width, height);
}

async function run(Tensor, model, planes, height, width) {
  const answer = await model.run({ [model.inputNames[0]]: new Tensor("float32", planes, [1, 3, height, width]) });
  return answer[model.outputNames[0]];
}

// Every blob of probable text, with its centre, its size along its own direction and how it is tilted.
function findBlobs(chance, width, height) {
  const seen = new Uint8Array(chance.length);
  const blobs = [];
  for (let start = 0; start < chance.length; start++) {
    if (seen[start] || chance[start] <= INK) continue;
    const points = [start];
    seen[start] = 1;
    let sum = 0;
    for (const i of points) {
      sum += chance[i];
      const x = i % width;
      const y = (i - x) / width;
      for (let ny = Math.max(0, y - 1); ny <= Math.min(height - 1, y + 1); ny++) {
        for (let nx = Math.max(0, x - 1); nx <= Math.min(width - 1, x + 1); nx++) {
          const next = ny * width + nx;
          if (seen[next] || chance[next] <= INK) continue;
          seen[next] = 1;
          points.push(next);
        }
      }
    }
    if (sum / points.length >= SURE_BOX) blobs.push(points.map((i) => [i % width, Math.floor(i / width)]));
  }
  return blobs;
}

function tiltOf(points) {
  const count = points.length;
  const [cx, cy] = [0, 1].map((axis) => points.reduce((sum, point) => sum + point[axis], 0) / count);
  let [xx, yy, xy] = [0, 0, 0];
  for (const [x, y] of points) {
    xx += (x - cx) ** 2;
    yy += (y - cy) ** 2;
    xy += (x - cx) * (y - cy);
  }
  return Math.atan2(2 * xy, xx - yy) / 2;
}

function boxAlong(points, angle) {
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  let [left, right, top, bottom] = [Infinity, -Infinity, Infinity, -Infinity];
  for (const [x, y] of points) {
    const [along, across] = [x * cos + y * sin, y * cos - x * sin];
    left = Math.min(left, along);
    right = Math.max(right, along);
    top = Math.min(top, across);
    bottom = Math.max(bottom, across);
  }
  const [width, height, along, across] = [right - left + 1, bottom - top + 1, (left + right + 1) / 2, (top + bottom + 1) / 2];
  // The model marks only the heart of a line, so the box grows back around it.
  const grown = width * height * GROWTH / (width + height);
  return { x: along * cos - across * sin, y: along * sin + across * cos, width: width + grown, height: height + grown, core: Math.min(width, height), angle };
}

function findLines(chance, width, height) {
  const blobs = findBlobs(chance, width, height).map((points) => ({ points, own: boxAlong(points, tiltOf(points)) }));
  const tilt = median(blobs.filter(({ own }) => own.width > own.height * LONG && Math.abs(own.angle) < Math.PI / 4).map(({ own }) => own.angle));
  return blobs.map(({ points, own }) => (own.width > own.height * LONG ? own : boxAlong(points, tilt))).filter(({ core }) => core >= SMALLEST_SIDE);
}

function readLetters({ data, dims: [, steps, count] }, letters) {
  let [text, last, sum, kept] = ["", 0, 0, 0];
  for (let step = 0; step < steps; step++) {
    let best = 0;
    for (let i = 1; i < count; i++) if (data[step * count + i] > data[step * count + best]) best = i;
    if (best && best !== last) {
      text += letters[best - 1] ?? " ";
      sum += data[step * count + best];
      kept++;
    }
    last = best;
  }
  return { text: text.trim(), score: kept ? sum / kept : 0 };
}

async function readText(engine, image, side) {
  const { Tensor, finder, reader, letters } = engine;
  const scale = Math.min(1, side / Math.max(image.width, image.height));
  const [width, height] = [image.width, image.height].map((side) => Math.max(STEP, Math.round(side * scale / STEP) * STEP));
  const page = draw(width, height, (context) => context.drawImage(image, 0, 0, width, height));
  const { data } = await run(Tensor, finder, toPlanes(page, width, height, MEAN, SPREAD), height, width);
  const [zoomX, zoomY] = [image.width / width, image.height / height];
  const items = [];
  for (const line of findLines(data, width, height)) {
    const box = { x: line.x * zoomX, y: line.y * zoomY, width: line.width * zoomX, height: line.height * zoomY, angle: line.angle };
    const long = Math.min(WIDEST_LINE, Math.max(1, Math.round(LINE_HEIGHT * box.width / box.height)));
    const wide = Math.max(LINE_WIDTH, long);
    const strip = draw(wide, LINE_HEIGHT, (context) => {
      // What the model sees as empty is the middle grey.
      context.fillStyle = "#808080";
      context.fillRect(0, 0, wide, LINE_HEIGHT);
      context.beginPath();
      context.rect(0, 0, long, LINE_HEIGHT);
      context.clip();
      context.translate(long / 2, LINE_HEIGHT / 2);
      context.scale(long / box.width, LINE_HEIGHT / box.height);
      context.rotate(-box.angle);
      context.drawImage(image, -box.x, -box.y);
    });
    const { text, score } = readLetters(await run(Tensor, reader, toPlanes(strip, wide, LINE_HEIGHT, [0.5, 0.5, 0.5], [0.5, 0.5, 0.5]), LINE_HEIGHT, wide), letters);
    if (text && score >= SURE_TEXT) items.push({ text, score, ...box });
  }
  return items;
}

const opening = open();
opening.then(() => postMessage({ ready: true }), (error) => postMessage({ failed: String(error) }));

addEventListener("message", async ({ data: { id, image, side } }) => {
  try {
    postMessage({ id, items: await readText(await opening, image, side) });
  } catch (error) {
    postMessage({ id, failed: String(error) });
  } finally {
    image.close();
  }
});

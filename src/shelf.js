import { readLabel } from "./label.js";

// The larger size reads small letters and the smaller one a price that fills the label, so they take turns.
const SIDES = [640, 416];
// A label is wider than the frame drawn on the camera, and a name cut at the edge is a wrong name.
const MARGIN = 0.4;
const EMPTY_READS = 2;
// With the code in hand, a price that keeps changing stops holding it.
const MOST_READS = 6;

let reader = null;

// Starts the reader once and tells how it is: "opening", "ready" or "failed".
export function openLabelReader() {
  if (reader && reader.state !== "failed") return reader;
  const worker = new Worker(new URL("./label-worker.js", import.meta.url), { type: "module" });
  const waiting = new Map();
  const own = { state: "opening", read(image, side) {
    const id = crypto.randomUUID();
    worker.postMessage({ id, image, side }, [image]);
    return new Promise((done) => waiting.set(id, done));
  } };
  const fail = (cause) => {
    console.error(cause);
    own.state = "failed";
    worker.terminate();
  };
  worker.onerror = (event) => fail(event.message);
  worker.onmessage = ({ data: { id, items, ready, failed } }) => {
    if (ready) own.state = "ready";
    else if (!id) fail(failed);
    else {
      waiting.get(id)(items ?? []);
      waiting.delete(id);
    }
  };
  reader = own;
  return own;
}

// The part of the camera's picture under the frame, which the page shows cropped to fill the screen.
function cropOf(video, frame) {
  const [shown, wanted] = [video, frame].map((element) => element.getBoundingClientRect());
  const { videoWidth, videoHeight } = video;
  const zoom = Math.max(shown.width / videoWidth, shown.height / videoHeight);
  const [hiddenX, hiddenY] = [(videoWidth * zoom - shown.width) / 2, (videoHeight * zoom - shown.height) / 2];
  const more = wanted.width * MARGIN;
  const left = Math.max(0, (wanted.left - shown.left - more + hiddenX) / zoom);
  const right = Math.min(videoWidth, (wanted.right - shown.left + more + hiddenX) / zoom);
  const top = Math.max(0, (wanted.top - shown.top + hiddenY) / zoom);
  const bottom = Math.min(videoHeight, (wanted.bottom - shown.top + hiddenY) / zoom);
  return [left, top, right - left, bottom - top].map(Math.round);
}

// Joins the bar code with what the label says. A price counts once two pictures agree on it, and a code alone counts when no price is near it or none settles.
export function watchShelf(labels, picture) {
  let [ean, last, empty, tries, reads, busy, found] = [null, null, 0, 0, 0, false, null];

  async function look() {
    busy = true;
    try {
      const image = await picture();
      const size = { width: image.width, height: image.height };
      const label = readLabel(await labels.read(image, SIDES[reads++ % SIDES.length]), size);
      if (label && label.cents === last?.cents) found = { ean, label: label.text.length >= last.text.length ? label : last };
      else if (ean && (++tries >= MOST_READS || (!label && ++empty >= EMPTY_READS))) found = { ean };
      if (label) last = label;
    } finally {
      busy = false;
    }
  }

  return (code) => {
    ean = code?.ean ?? ean;
    if (labels.state !== "ready") return code;
    if (!busy && !found) look().catch(console.error);
    return found;
  };
}

export const watchLabels = (video, frame) => watchShelf(openLabelReader(), () => createImageBitmap(video, ...cropOf(video, frame)));

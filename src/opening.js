import { html } from "./html.js";
import { DRAWINGS } from "./signs.js";

const TURN = Math.PI * 2;
// How long the moon takes to cover the sun, the same as in the style sheet.
const COVER = 2600;
const LEAST_WAIT = 600;
const CLEAR = 98;
const AREA_PER_STAR = 2100;
const MOST_STARS = 260;
const MOST_PIXELS = 2_000_000;
const STEPS = 6;
const FLIGHT = 600;
const FADE = 500;
const reducesMotion = matchMedia("(prefers-reduced-motion: reduce)");

const enlarged = (name, times) => html`<g transform="scale(${times.toFixed(3)}) translate(-12 -12)">${DRAWINGS[name]}</g>`;
// The sun waits, and the full moon passes in front of it until only a ring of light is left.
const eclipse = html`<svg class="eclipse" viewBox="-80 -80 160 160" aria-hidden="true"><defs><radialGradient id="glow"><stop offset=".3"/><stop offset=".5" stop-opacity=".4"/><stop offset="1" stop-opacity="0"/></radialGradient></defs>
  <circle class="warm" r="130" fill="url(#glow)"/><circle class="corona" r="130" fill="url(#glow)"/>${enlarged("sun", 56 / 5)}
  <g class="passing">${enlarged("moon", 57 / 9)}<circle class="shadow" r="58"/></g></svg>`;

// The sky turns around the moon, and each star leaves a trail that grows in the first seconds.
function drawSky(canvas) {
  const { clientWidth: width, clientHeight: height } = canvas;
  const sharp = Math.min(devicePixelRatio, 2, Math.sqrt(MOST_PIXELS / (width * height)));
  Object.assign(canvas, { width: width * sharp, height: height * sharp });
  const pen = canvas.getContext("2d");
  const [dim, bright] = ["--on-surface-muted", "--secondary"].map((name) => getComputedStyle(canvas).getPropertyValue(name));
  const far = Math.hypot(width, height) / 2;
  const count = Math.min(MOST_STARS, Math.round(Math.PI * far ** 2 / AREA_PER_STAR));
  const stars = Array.from({ length: count }, () => ({
    angle: Math.random() * TURN, away: Math.sqrt(CLEAR ** 2 + Math.random() * (far ** 2 - CLEAR ** 2)), size: 0.5 + Math.random() ** 3 * 1.3, light: 0.35 + Math.random() * 0.65
  }));
  pen.setTransform(sharp, 0, 0, sharp, width / 2 * sharp, height / 2 * sharp);
  return (seconds) => {
    pen.clearRect(-width / 2, -height / 2, width, height);
    const trail = 0.42 * Math.min(1, 0.15 + seconds / 2.5);
    for (const { angle, away, size, light } of stars) {
      const head = angle + seconds * 0.11;
      pen.strokeStyle = dim;
      pen.lineWidth = size * 1.1;
      for (let i = 0; i < STEPS; i++) {
        pen.globalAlpha = light * 0.5 * (1 - i / STEPS) ** 1.6;
        pen.beginPath();
        pen.arc(0, 0, away, head - trail * (i + 1) / STEPS, head - trail * i / STEPS);
        pen.stroke();
      }
      pen.globalAlpha = light;
      pen.fillStyle = bright;
      pen.beginPath();
      pen.arc(Math.cos(head) * away, Math.sin(head) * away, size, 0, TURN);
      pen.fill();
    }
  };
}

let opening = null;
let startedAt = 0;

export function startOpening() {
  if (opening) return;
  startedAt = performance.now();
  opening = document.createElement("div");
  opening.id = "opening";
  opening.setAttribute("role", "status");
  opening.ariaLabel = "Abrindo";
  opening.innerHTML = html`<canvas aria-hidden="true"></canvas>${eclipse}`;
  document.body.append(opening);
  const own = opening;
  const draw = drawSky(own.querySelector("canvas"));
  const start = startedAt;
  const frame = (now) => {
    if (!own.isConnected) return;
    draw(Math.max(0, now - start) / 1000);
    requestAnimationFrame(frame);
  };
  if (reducesMotion.matches) draw(2);
  else requestAnimationFrame(frame);
}

// The app is ready. The eclipse still ends, unless a tap or a key skips it, and a wait too short to skip says nothing.
export function endOpening(findTarget) {
  if (!opening) return;
  const own = opening;
  opening = null;
  const wait = reducesMotion.matches ? 0 : startedAt + COVER - performance.now();
  if (wait <= 0) return leave(own, findTarget());
  own.classList.add("ready");
  if (wait > LEAST_WAIT) own.insertAdjacentHTML("beforeend", html`<p class="skip">${matchMedia("(hover: hover)").matches ? "Clique" : "Toque"} para pular</p>`);
  const done = new AbortController();
  const go = () => {
    done.abort();
    clearTimeout(timer);
    leave(own, findTarget());
  };
  const timer = setTimeout(go, wait);
  own.addEventListener("click", go, { signal: done.signal });
  addEventListener("keydown", (event) => {
    if (!["Enter", " ", "Escape"].includes(event.key)) return;
    event.preventDefault();
    event.stopPropagation();
    go();
  }, { capture: true, signal: done.signal });
}

// The eclipse flies to `target`, the small moon at the top of the page. With no moon to reach, everything fades.
function leave(own, target) {
  own.classList.add("leaving");
  own.removeAttribute("role");
  own.querySelector(".skip")?.remove();
  const flying = own.querySelector(".eclipse");
  const timing = { duration: FADE, easing: "cubic-bezier(.4, 0, .2, 1)", fill: "forwards" };
  const fade = [{ opacity: 1 }, { opacity: 0 }];
  own.querySelector("canvas").animate(fade, timing);
  own.animate([{ backgroundColor: getComputedStyle(own).backgroundColor }, { backgroundColor: "transparent" }], timing);
  const to = target?.getBoundingClientRect();
  if (reducesMotion.matches || !to?.width) {
    flying.animate(fade, timing).finished.then(() => own.remove());
    return;
  }
  const from = flying.getBoundingClientRect();
  const move = [to.left + to.width / 2 - from.left - from.width / 2, to.top + to.height / 2 - from.top - from.height / 2];
  const flight = { ...timing, duration: FLIGHT };
  const path = [{ transform: "none" }, { transform: `translate(${move[0]}px, ${move[1]}px) scale(${to.width / from.width})` }];
  // On the way it turns into the month's real phase.
  const real = target.cloneNode(true);
  own.append(real);
  real.animate(path.map((step, i) => ({ ...step, opacity: i })), flight);
  flying.animate(path, flight).finished.then(() => {
    target.style.visibility = "";
    own.remove();
  });
  target.style.visibility = "hidden";
}

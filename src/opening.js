import { moon } from "./charts.js";
import { html } from "./html.js";

const TURN = Math.PI * 2;
const RADIUS = 72;
const HALF_CIRCLE = 0.5523;
const CLEAR = 98;
const AREA_PER_STAR = 2100;
const MOST_STARS = 260;
const MOST_PIXELS = 2_000_000;
const STEPS = 6;
const FLIGHT = 600;
const FADE = 500;
const reducesMotion = matchMedia("(prefers-reduced-motion: reduce)");

// The lit part, from none (-1) to the whole moon (1), growing from the right or shrinking to the left. The commands never change, so the shape can move.
function phase(lit, side) {
  const [x, bend] = [-lit * RADIUS * side, -lit * RADIUS * HALF_CIRCLE * side].map((value) => value.toFixed(1));
  const rise = RADIUS * HALF_CIRCLE;
  return `M0 -${RADIUS}A${RADIUS} ${RADIUS} 0 0 ${side > 0 ? 1 : 0} 0 ${RADIUS}C${bend} ${RADIUS} ${x} ${rise} ${x} 0C${x} -${rise} ${bend} -${RADIUS} 0 -${RADIUS}Z`;
}

const animate = (name, values, times) => html`<animate attributeName="${name}" values="${values.join(";")}" keyTimes="${times.join(";")}" dur="4s" repeatCount="indefinite" calcMode="spline" keySplines="${times.slice(1).map(() => ".4 0 .2 1").join(";")}"/>`;
const [NEW, FULL] = [-1, 1];
const phases = () => html`<svg class="moon" viewBox="-80 -80 160 160" aria-hidden="true"><circle r="${RADIUS}"/>
  <path d="${phase(NEW, 1)}">${animate("d", [phase(NEW, 1), phase(FULL, 1), phase(FULL, 1)], [0, 0.46, 1])}${animate("opacity", [1, 1, 0, 0], [0, 0.499, 0.5, 1])}</path>
  <path d="${phase(FULL, -1)}" opacity="0">${animate("d", [phase(FULL, -1), phase(FULL, -1), phase(NEW, -1), phase(NEW, -1)], [0, 0.52, 0.96, 1])}${animate("opacity", [0, 0, 1, 1], [0, 0.499, 0.5, 1])}</path></svg>`;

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

export function startOpening() {
  if (opening) return;
  opening = document.createElement("div");
  opening.id = "opening";
  opening.setAttribute("role", "status");
  opening.ariaLabel = "Abrindo";
  opening.innerHTML = html`<canvas aria-hidden="true"></canvas>${reducesMotion.matches ? moon(1) : phases()}`;
  document.body.append(opening);
  const own = opening;
  const draw = drawSky(own.querySelector("canvas"));
  const start = performance.now();
  const frame = (now) => {
    if (!own.isConnected) return;
    draw((now - start) / 1000);
    requestAnimationFrame(frame);
  };
  if (reducesMotion.matches) draw(2);
  else requestAnimationFrame(frame);
}

// The moon flies to `target`, the small one at the top of the page. With no moon to reach, everything fades.
export function endOpening(target) {
  if (!opening) return;
  const own = opening;
  opening = null;
  own.classList.add("leaving");
  own.removeAttribute("role");
  const flying = own.querySelector(".moon");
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

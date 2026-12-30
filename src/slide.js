const EDGE = 24;
const SLACK = 10;
const FLICK_LENGTH = 40;
const FLICK_SPEED = 0.4;
const root = document.documentElement;
const $ = (selector) => document.querySelector(selector);
const reducesMotion = matchMedia("(prefers-reduced-motion: reduce)");

// A finger sliding sideways drags the page, and the tab beside it comes along. `draw` gives the markup of a tab's page.
export function startSlide(draw) {
  let slide = null;

  function begin(side) {
    const link = side > 0 ? slide.current.nextElementSibling : slide.current.previousElementSibling;
    if (!link) return false;
    const beside = document.createElement("div");
    beside.className = "beside";
    beside.inert = true;
    beside.innerHTML = draw(link.getAttribute("href").slice(1));
    beside.style.setProperty("--side", side);
    beside.classList.toggle("tabless", scrollY === 0);
    pinFoot();
    $("#page").after(beside);
    root.classList.add("sliding");
    Object.assign(slide, { side, link, beside });
    return true;
  }

  // What is fixed to the screen follows the box that moves, so the button keeps its place inside it.
  function pinFoot() {
    const foot = $("#page .foot");
    const moved = foot?.closest("#page > *");
    if (!foot || moved === foot || getComputedStyle(foot).position !== "fixed") return;
    const [from, to] = [foot, moved].map((element) => element.getBoundingClientRect());
    Object.assign(foot.style, { top: `${from.top - to.top}px`, left: `${from.left - to.left}px`, bottom: "auto", width: `${from.width}px`, translate: "none" });
  }

  function move(across) {
    const inside = slide.side > 0 ? Math.min(0, across) : Math.max(0, across);
    slide.across = Math.max(-innerWidth, Math.min(innerWidth, inside));
    root.style.setProperty("--slide", `${slide.across}px`);
    root.style.setProperty("--slid", -slide.across / innerWidth);
    slide.link.classList.toggle("near", Math.abs(slide.across) > innerWidth / 2);
  }

  function clear() {
    const { beside, link } = slide;
    slide = null;
    beside.remove();
    link.classList.remove("near");
    root.classList.remove("sliding", "landing");
    root.style.removeProperty("--slide");
    root.style.removeProperty("--slid");
    $("#page .foot")?.removeAttribute("style");
  }

  function finish() {
    const { opens, link } = slide;
    clear();
    if (opens) $(`#page .tabs [href="${link.getAttribute("href")}"]`)?.click();
  }

  function land(opens) {
    slide.opens = opens;
    root.classList.add("landing");
    move(opens ? -slide.side * innerWidth : 0);
    const moving = slide.beside.getAnimations();
    if (reducesMotion.matches || !moving.length) return finish();
    const landed = slide;
    Promise.allSettled(moving.map((animation) => animation.finished)).then(() => { if (slide === landed) finish(); });
  }

  document.addEventListener("touchstart", ({ touches, target }) => {
    if (slide?.beside) finish();
    const [{ clientX: x, clientY: y }] = touches;
    // The phone keeps its screen edges for going back, and while someone types a finger moves the text.
    const isTyping = document.activeElement.matches("input:not([type=checkbox]), textarea");
    const isFree = touches.length === 1 && x > EDGE && x < innerWidth - EDGE && !isTyping && !target.closest("dialog, #bar, #popup");
    const current = $("#page .tabs [aria-current]");
    slide = isFree && current?.offsetWidth ? { x, y, current, last: x, at: performance.now(), speed: 0 } : null;
  }, { passive: true });

  document.addEventListener("touchmove", ({ touches }) => {
    if (!slide || slide.opens !== undefined) return;
    const [{ clientX: x, clientY: y }] = touches;
    const [across, down] = [x - slide.x, y - slide.y];
    if (!slide.beside) {
      if (Math.max(Math.abs(across), Math.abs(down)) < SLACK) return;
      if (Math.abs(across) < Math.abs(down) * 2 || !begin(across < 0 ? 1 : -1)) {
        slide = null;
        return;
      }
    }
    const now = performance.now();
    if (now > slide.at) Object.assign(slide, { speed: (x - slide.last) / (now - slide.at), last: x, at: now });
    move(across);
  }, { passive: true });

  document.addEventListener("touchend", () => {
    if (!slide?.beside || slide.opens !== undefined) {
      if (!slide?.beside) slide = null;
      return;
    }
    const isStill = performance.now() - slide.at > 100;
    const isFlick = !isStill && Math.abs(slide.across) > FLICK_LENGTH && -slide.side * slide.speed > FLICK_SPEED;
    land(isFlick || Math.abs(slide.across) > innerWidth / 2);
  });

  document.addEventListener("touchcancel", () => {
    if (slide?.beside) land(false);
    else slide = null;
  });
}

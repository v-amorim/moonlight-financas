import { html } from "./html.js";

const RAYS = Array.from({ length: 8 }, (_, i) => {
  const at = (far) => `${(12 + far * Math.sin(i * Math.PI / 4)).toFixed(2)} ${(12 - far * Math.cos(i * Math.PI / 4)).toFixed(2)}`;
  return `M${at(8.25)}L${at(10.25)}`;
}).join("");

export const DRAWINGS = {
  sun: html`<path class="rays" d="${RAYS}"/><circle class="sunlit" cx="12" cy="12" r="5"/>`,
  moon: html`<circle class="moonlit" cx="12" cy="12" r="9"/><g class="craters"><circle cx="8.5" cy="9" r="2.6"/><circle cx="15" cy="14.5" r="2"/><circle cx="9.5" cy="16.2" r="1.3"/></g>`,
  eclipse: html`<circle class="sunlit" cx="12" cy="12" r="10"/><circle class="shadow" cx="12" cy="12" r="7.9"/>`
};
export const SIGNS = [["sun", "Sol"], ["moon", "Lua"]];
export const sign = (name) => html`<svg class="sign" viewBox="0 0 24 24" aria-hidden="true">${DRAWINGS[name]}</svg>`;

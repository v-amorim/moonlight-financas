class Markup {
  constructor(text) { this.text = text; }
  toString() { return this.text; }
}

const ESCAPES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

function draw(value) {
  if (value instanceof Markup) return value.text;
  if (Array.isArray(value)) return value.map(draw).join("");
  if (value === null || value === undefined || value === false) return "";
  return String(value).replace(/[&<>"']/g, (character) => ESCAPES[character]);
}

// Receipts and typed names reach the page, so every value is escaped unless it is markup made here.
export const html = (strings, ...values) => new Markup(strings.reduce((text, part, i) => text + draw(values[i - 1]) + part));

const PATHS = {
  home: "M3 11l9-8 9 8M5 9.5V21h14V9.5M10 21v-6h4v6",
  bag: "M6 8h12l1 13H5zM9 8V6a3 3 0 016 0v2",
  box: "M3 8l9-5 9 5v8l-9 5-9-5zM3 8l9 5 9-5M12 13v8",
  scan: "M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4M8 8h3v3H8zM13 8h3v3h-3zM8 13h3v3H8zM13 13h1M16 16h0M16 13v0M13 16h0",
  plus: "M12 5v14M5 12h14",
  pen: "M4 20l1-4L16 5l3 3L8 19z",
  back: "M15 5l-7 7 7 7",
  next: "M9 5l7 7-7 7",
  pin: "M12 21s7-6 7-12a7 7 0 00-14 0c0 6 7 12 7 12zM12 11a2 2 0 100-4 2 2 0 000 4",
  date: "M4 6h16v15H4zM4 11h16M8 3v5M16 3v5",
  wallet: "M4 7h15v12H4zM4 7l11-3v3M15 13h1",
  cap: "M4 17a8 8 0 1116 0M12 17l4-5",
  sliders: "M4 7h10M18 7h2M16 5v4M4 17h2M10 17h10M8 15v4",
  list: "M9 6h11M9 12h11M9 18h11M4 6h1M4 12h1M4 18h1",
  trash: "M5 7h14M9 7V4h6v3M7 7l1 14h8l1-14",
  Mercado: "M6 8h12l1 13H5zM9 8V6a3 3 0 016 0v2",
  Lanches: "M5 8h12v6a5 5 0 01-5 5h-2a5 5 0 01-5-5zM17 9h2a2 2 0 010 5h-2M9 2v3M13 2v3",
  Limpeza: "M8 10h7v11H8zM9 10V6h5v4M9 6V3h6l2 2",
  Higiene: "M12 3s7 7 7 12a7 7 0 01-14 0c0-5 7-12 7-12z",
  Casa: "M3 11l9-8 9 8M5 9.5V21h14V9.5M10 21v-6h4v6",
  Outros: "M4 4h8l8 8-8 8-8-8zM8 8h0"
};
export const icon = (name) => html`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${PATHS[name]}"/></svg>`;
export const tile = (name) => html`<span class="tile">${icon(name)}</span>`;

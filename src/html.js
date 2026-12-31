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
  cart: "M3 4h2.2l2.3 11.5h10L20 7.5H6M9 20a1 1 0 100-2 1 1 0 000 2zM16.5 20a1 1 0 100-2 1 1 0 000 2z",
  box: "M3 8l9-5 9 5v8l-9 5-9-5zM3 8l9 5 9-5M12 13v8",
  scan: "M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4M8 8h3v3H8zM13 8h3v3h-3zM8 13h3v3H8zM13 13h1M16 16h0M16 13v0M13 16h0",
  photo: "M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M15 9h0",
  file: "M6 3h8l4 4v14H6zM14 3v4h4",
  warning: "M12 4L2.5 20h19zM12 10v5M12 17.5h0",
  digits: "M9 4L7 20M17 4l-2 16M4 9h16M4 15h16",
  close: "M6 6l12 12M18 6L6 18",
  eye: "M2 12s4-7 10-7 10 7 10 7-4 7-10 7-10-7-10-7zM12 15a3 3 0 100-6 3 3 0 000 6",
  eyeOff: "M10 5.2A9 9 0 0112 5c6 0 10 7 10 7a17 17 0 01-3 3.7M6.5 6.7A17 17 0 002 12s4 7 10 7a9 9 0 005-1.5M10 10a3 3 0 004 4M3 3l18 18",
  plus: "M12 5v14M5 12h14",
  pen: "M4 20l1-4L16 5l3 3L8 19z",
  back: "M15 5l-7 7 7 7",
  next: "M9 5l7 7-7 7",
  down: "M6 9l6 6 6-6",
  up: "M12 19V5M6 11l6-6 6 6",
  flowIn: "M17 7L7 17M7 9v8h8",
  flowOut: "M7 17L17 7M9 7h8v8",
  flowPut: "M5 12h14M13 6l6 6-6 6",
  flowTake: "M19 12H5M11 6l-6 6 6 6",
  check: "M5 12l5 5L20 7",
  minus: "M5 12h14",
  pin: "M12 21s7-6 7-12a7 7 0 00-14 0c0 6 7 12 7 12zM12 11a2 2 0 100-4 2 2 0 000 4",
  date: "M4 6h16v15H4zM4 11h16M8 3v5M16 3v5",
  wallet: "M4 7h15v12H4zM4 7l11-3v3M15 13h1",
  cap: "M4 17a8 8 0 1116 0M12 17l4-5",
  sliders: "M4 7h10M18 7h2M16 5v4M4 17h2M10 17h10M8 15v4",
  list: "M9 6h11M9 12h11M9 18h11M4 6h1M4 12h1M4 18h1",
  bill: "M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6",
  card: "M5 5h14a2 2 0 012 2v10a2 2 0 01-2 2H5a2 2 0 01-2-2V7a2 2 0 012-2zM3 10h18M7 15h3",
  chart: "M4 20V4M4 20h16M8 16v-4M12 16V8M16 16v-6",
  goal: "M5 21V4M5 4h13l-3 4 3 4H5",
  safe: "M4 5h16v14H4zM12 15a3 3 0 100-6 3 3 0 000 6zM7 19v2M17 19v2",
  person: "M12 12a4 4 0 100-8 4 4 0 000 8zM4 21a8 8 0 0116 0",
  repeat: "M4 11V9a3 3 0 013-3h12M16 3l3 3-3 3M20 13v2a3 3 0 01-3 3H5M8 21l-3-3 3-3",
  power: "M13 3L5 14h6l-1 7 8-11h-6z",
  drop: "M12 3s7 7 7 12a7 7 0 01-14 0c0-5 7-12 7-12z",
  wifi: "M3 9a14 14 0 0118 0M6 13a9 9 0 0112 0M9 17a4 4 0 016 0",
  key: "M14 10a4 4 0 11-4-4 4 4 0 014 4zM13 13l7 7M17 17l2-2",
  gym: "M4 9v6M7 7v10M17 7v10M20 9v6M7 12h10",
  play: "M7 4l13 8-13 8z",
  plane: "M3 13l18-9-7 17-3-7z",
  shield: "M12 3l8 3v6c0 5-4 8-8 9-4-1-8-4-8-9V6z",
  trash: "M5 7h14M9 7V4h6v3M7 7l1 14h8l1-14",
  Mercado: "M6 8h12l1 13H5zM9 8V6a3 3 0 016 0v2",
  "Comidas e lanches": "M5 8h12v6a5 5 0 01-5 5h-2a5 5 0 01-5-5zM17 9h2a2 2 0 010 5h-2M9 2v3M13 2v3",
  Limpeza: "M8 10h7v11H8zM9 10V6h5v4M9 6V3h6l2 2",
  Higiene: "M12 3s7 7 7 12a7 7 0 01-14 0c0-5 7-12 7-12z",
  Casa: "M3 11l9-8 9 8M5 9.5V21h14V9.5M10 21v-6h4v6",
  Saúde: "M12 20s-8-4.7-8-10.5A4.5 4.5 0 0112 7a4.5 4.5 0 018 2.5C20 15.3 12 20 12 20z",
  Transporte: "M3 17v-5l2-6h14l2 6v5zM3 12h18M6 17v2M18 17v2M7 14.5h0M17 14.5h0",
  Educação: "M12 7C10 5.5 7 5 3 5.5v13c4-.5 7 0 9 1.5 2-1.5 5-2 9-1.5v-13c-4-.5-7 0-9 1.5zM12 7v13",
  Lazer: "M3 6h18v4a2 2 0 000 4v4H3v-4a2 2 0 000-4zM14 6v2M14 11v2M14 16v2",
  Roupas: "M8 4L3 7l2 5 2-1v9h10v-9l2 1 2-5-5-3a4 4 0 01-8 0z",
  Pets: "M12 12c-3 0-6 4-6 6a2 2 0 003 2c1-.5 2-.7 3-.7s2 .2 3 .7a2 2 0 003-2c0-2-3-6-6-6zM5 13a1.5 2 0 100-4 1.5 2 0 000 4zM9 8a1.5 2 0 100-4 1.5 2 0 000 4zM15 8a1.5 2 0 100-4 1.5 2 0 000 4zM19 13a1.5 2 0 100-4 1.5 2 0 000 4z",
  Eletrônicos: "M3 4h18v12H3zM8 20h8M12 16v4",
  Outros: "M4 4h8l8 8-8 8-8-8zM8 8h0"
};
export const icon = (name) => html`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${PATHS[name]}"/></svg>`;
export const tile = (name) => html`<span class="tile">${icon(name)}</span>`;

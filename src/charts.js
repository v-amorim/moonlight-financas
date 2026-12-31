import { addDays, daysBetween, daysInMonth, money, monthName, monthOf, reais, shortDate } from "./format.js";
import { html, icon } from "./html.js";
import { sum } from "./parts.js";

const MOON = 72;
const POINT = 4.4;

// One total per day, from day 1 to the given day.
export function runningTotals(purchases, today) {
  const totals = Array(Number(today.slice(8))).fill(0);
  for (const { date, totalCents } of purchases) {
    if (monthOf(date) !== monthOf(today)) continue;
    for (let day = Number(date.slice(8)); day <= totals.length; day++) totals[day - 1] += totalCents;
  }
  return totals;
}

export function monthChart(totals, cap, month, { width, height, kind }) {
  const days = daysInMonth(month);
  const spent = totals.at(-1);
  const top = Math.max(cap, spent, 1);
  const x = (day) => (4 + (day - 1) / (days - 1) * (width - 8)).toFixed(1);
  const y = (cents) => Number((height - 24 - cents / top * (height - 48)).toFixed(1));
  const number = Number(month.slice(5));
  return html`<svg class="chart ${kind}" viewBox="0 0 ${width} ${height}" role="img" aria-label="Gasto acumulado no mês: ${reais(spent)}${cap > 0 && `, teto ${reais(cap)}`}">
    ${cap > 0 && html`<line x1="4" x2="${width - 4}" y1="${y(cap)}" y2="${y(cap)}"/><text x="4" y="${y(cap) - 8}">Teto ${reais(cap)}</text>`}
    <path d="M${totals.map((cents, i) => `${x(i + 1)} ${y(cents)}`).join("L")}"/>
    <circle cx="${x(totals.length)}" cy="${y(spent)}" r="${POINT}"/>
    <text x="4" y="${height - 4}">1/${number}</text><text x="${width - 4}" y="${height - 4}" text-anchor="end">${days}/${number}</text></svg>`;
}

const COLORS = ["#7386d0", "#e9af90", "#b86cb3"];
const LABEL_GAP = 14;
const LABEL_LETTERS = 10;

// One line per store, for the three stores with the most purchases.
export function priceChart(entries) {
  const [width, height, tail] = [308, 168, 72];
  const prices = entries.map((entry) => entry.cents);
  const [low, top] = [Math.min(...prices), Math.max(...prices)];
  const first = `${monthOf(entries[0].date)}-01`;
  const lastMonth = monthOf(entries.at(-1).date);
  const span = daysBetween(first, `${lastMonth}-01`) + daysInMonth(lastMonth);
  const x = (date) => 6 + daysBetween(first, date) / span * (width - 12 - tail);
  const y = (cents) => 12 + (top === low ? 0.5 : (top - cents) / (top - low)) * (height - 44);

  const lines = [...Map.groupBy(entries, (entry) => entry.store)].sort(([, a], [, b]) => b.length - a.length).slice(0, COLORS.length)
    .map(([store, own], i) => ({ store, own, color: COLORS[i], end: y(own.at(-1).cents) })).sort((a, b) => a.end - b.end);
  lines.forEach((line, i) => { line.label = i ? Math.max(line.end, lines[i - 1].label + LABEL_GAP) : line.end; });

  const months = [];
  for (let day = first; day <= entries.at(-1).date; day = addDays(day, daysInMonth(monthOf(day)))) months.push(day);
  const step = Math.ceil(months.length / 6);
  const spoken = lines.map(({ store, own }) => `${store}, ${[...new Set([own[0], own.at(-1)])].map(({ date, cents }) => `R$ ${money(cents)} em ${shortDate(date)}`).join(" e ")}`);
  return html`<svg class="prices" viewBox="0 0 ${width} ${height}" role="img" aria-label="Preço em cada compra: ${spoken.join("; ")}">
    ${lines.map(({ store, own, color, end, label }) => html`<path d="M${own.map(({ date, cents }) => `${x(date).toFixed(1)} ${y(cents).toFixed(1)}`).join("L")}" stroke="${color}"/>
      ${own.map(({ date, cents }) => html`<circle cx="${x(date).toFixed(1)}" cy="${y(cents).toFixed(1)}" r="${POINT}" fill="${color}"/>`)}
      <circle cx="${width - tail + 4}" cy="${label.toFixed(1)}" r="${POINT}" fill="${color}"/><text x="${width - tail + 12}" y="${(label + 4).toFixed(1)}">${store.length > LABEL_LETTERS ? `${store.slice(0, LABEL_LETTERS - 1)}…` : store}</text>`)}
    ${months.map((day, i) => i % step === 0 && html`<text x="${(x(day) + x(addDays(day, 28))) / 2}" y="${height - 4}" text-anchor="middle">${monthName(monthOf(day), day).slice(0, 3).toLowerCase()}</text>`)}</svg>`;
}

const BAR = 40;

export function monthBars(totals) {
  const [width, height] = [308, 140];
  const top = Math.max(...totals.map(({ cents }) => cents), 1);
  const step = width / totals.length;
  return html`<svg class="bars" viewBox="0 0 ${width} ${height}" role="img" aria-label="Gasto por mês: ${totals.map(({ month, cents }) => `${monthName(month, month).toLowerCase()} ${reais(cents)}`).join(", ")}">
    ${totals.map(({ month, cents }, i) => {
      const middle = (i + 0.5) * step;
      const size = cents / top * (height - 40);
      return html`<rect x="${(middle - BAR / 2).toFixed(1)}" y="${(height - 20 - size).toFixed(1)}" width="${BAR}" height="${size.toFixed(1)}"/>
      <text x="${middle.toFixed(1)}" y="${(height - 26 - size).toFixed(1)}">${Math.round(cents / 100).toLocaleString("pt-BR")}</text>
      <text x="${middle.toFixed(1)}" y="${height - 4}">${monthName(month, month).slice(0, 3).toLowerCase()}</text>`;
    })}</svg>`;
}

// Cuts the frame in two parts of about the same value, again and again, so each item's area is in proportion to its value.
export function splitArea(items, { x = 0, y = 0, width, height }) {
  if (items.length < 2) return items.map((item) => ({ ...item, x, y, width, height }));
  const total = sum(items);
  const uneven = (cut) => Math.abs(sum(items.slice(0, cut)) - total / 2);
  const cut = items.slice(1).map((_, i) => i + 1).reduce((best, each) => (uneven(each) < uneven(best) ? each : best));
  const [first, rest] = [items.slice(0, cut), items.slice(cut)];
  const share = sum(first) / total;
  return width >= height
    ? [...splitArea(first, { x, y, width: width * share, height }), ...splitArea(rest, { x: x + width * share, y, width: width * (1 - share), height })]
    : [...splitArea(first, { x, y, width, height: height * share }), ...splitArea(rest, { x, y: y + height * share, width, height: height * (1 - share) })];
}

// The page scales the layout, so what fits in a block is judged on the narrowest phone.
const FRAME = 342;
const NARROW = 272 / FRAME;
const [LETTER, NAME_LINE, VALUE_LINE, ICON] = [7.5, 17, 19, 24];

function blockKind({ category, cents, width, height }) {
  const fits = (sides, rest) => {
    const inner = width * NARROW - 2 - sides;
    const longest = Math.max(...[...category.split(" "), reais(cents)].map((word) => word.length)) * LETTER;
    return inner >= longest && height >= (category.length * LETTER > inner ? 2 : 1) * NAME_LINE + VALUE_LINE + rest;
  };
  if (fits(20, 54)) return "roomy";
  if (fits(12, 10)) return "tight";
  return Math.min(width * NARROW, height) >= ICON ? "bare" : "thin";
}

const percent = (part, whole) => `${(part / whole * 100).toFixed(3)}%`;

function blockLink({ category, cents, kind, share, x, y, width, height }, isLargest, frameHeight, pageOf) {
  const picture = ["roomy", "bare"].includes(kind) && icon(category);
  const tag = isLargest && html`<em>Maior gasto</em>`;
  return html`<a class="${kind} ${isLargest && width >= 200 && height >= 110 && "large"}" href="#${pageOf(category)}" aria-label="${category}, ${reais(cents)}, ${share}${isLargest && ", maior gasto"}"
    style="left:${percent(x, FRAME)};top:${percent(y, frameHeight)};width:${percent(width, FRAME)};height:${percent(height, frameHeight)}"><span>
    ${(picture || tag) && html`<span class="top">${picture}${tag}</span>`}${["roomy", "tight"].includes(kind) && html`<span>${category}<b class="num">${reais(cents)}</b>${kind === "roomy" && share}</span>`}</span></a>`;
}

const UNNAMED = { bare: ["O bloco só com o ícone é ", "Os blocos só com o ícone são "], thin: ["A faixa fina no canto é ", "As faixas finas no canto são "] };

// One block per category, the largest first. The ones too small for words are named below.
export function spendingBlocks(categories, pageOf) {
  const height = Math.max(380, 40 * categories.length);
  const total = sum(categories);
  const blocks = splitArea(categories, { width: FRAME, height }).map((block) => ({ ...block, kind: blockKind(block), share: `${Math.round(block.cents / total * 100)}% do mês` }));
  const named = Object.entries(UNNAMED).map(([kind, [one, many]]) => {
    const own = blocks.filter((block) => block.kind === kind);
    return own.length > 0 && html`<p class="mute">${own.length === 1 ? one : many}${own.map(({ category, cents }, i) =>
      html`${i > 0 && (i === own.length - 1 ? " e " : "; ")}<a href="#${pageOf(category)}">${category}, ${reais(cents)}</a>`)}.</p>`;
  });
  return html`<div class="blocks" style="height:${height}px">${blocks.map((block, i) => blockLink(block, i === 0, height, pageOf))}</div>${named}`;
}

// The lit part shrinks from full to new as `lit` goes from 1 to 0.
export function moon(lit) {
  const part = Math.max(0, Math.min(1, lit));
  const curve = (Math.abs(1 - 2 * part) * MOON).toFixed(1);
  return html`<svg class="moon" viewBox="-80 -80 160 160" aria-hidden="true"><circle r="${MOON}"/><path d="M0 -${MOON}A${MOON} ${MOON} 0 0 1 0 ${MOON}A${curve} ${MOON} 0 0 ${part > 0.5 ? 1 : 0} 0 -${MOON}Z"/></svg>`;
}

export const stars = html`<svg class="stars" viewBox="0 0 390 230" preserveAspectRatio="xMidYMid slice" aria-hidden="true">${Array.from({ length: 28 }, (_, i) =>
  html`<circle cx="${(i * 97 + 23) % 384 + 3}" cy="${(i * 61 + 11) % 200 + 3}" r="${i % 9 ? 1 : 1.5}"/>`)}</svg>`;

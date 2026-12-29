import { addDays, daysBetween, daysInMonth, money, monthName, monthOf, reais, shortDate } from "./format.js";
import { html } from "./html.js";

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

// The lit part shrinks from full to new as `lit` goes from 1 to 0.
export function moon(lit) {
  const part = Math.max(0, Math.min(1, lit));
  const curve = (Math.abs(1 - 2 * part) * MOON).toFixed(1);
  return html`<svg class="moon" viewBox="-80 -80 160 160" aria-hidden="true"><circle r="${MOON}"/><path d="M0 -${MOON}A${MOON} ${MOON} 0 0 1 0 ${MOON}A${curve} ${MOON} 0 0 ${part > 0.5 ? 1 : 0} 0 -${MOON}Z"/></svg>`;
}

export const stars = html`<svg class="stars" viewBox="0 0 390 230" preserveAspectRatio="xMidYMid slice" aria-hidden="true">${Array.from({ length: 28 }, (_, i) =>
  html`<circle cx="${(i * 97 + 23) % 384 + 3}" cy="${(i * 61 + 11) % 200 + 3}" r="${i % 9 ? 1 : 1.5}"/>`)}</svg>`;

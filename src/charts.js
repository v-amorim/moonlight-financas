import { monthOf, reais } from "./format.js";
import { html } from "./html.js";

const MOON = 72;

export const daysInMonth = (month) => new Date(Date.UTC(...month.split("-").map(Number), 0)).getUTCDate();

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
    <rect x="${x(totals.length) - 4}" y="${y(spent) - 4}" width="8" height="8"/>
    <text x="4" y="${height - 4}">1/${number}</text><text x="${width - 4}" y="${height - 4}" text-anchor="end">${days}/${number}</text></svg>`;
}

// The lit part shrinks from full to new as `lit` goes from 1 to 0.
export function moon(lit) {
  const part = Math.max(0, Math.min(1, lit));
  const curve = (Math.abs(1 - 2 * part) * MOON).toFixed(1);
  return html`<svg class="moon" viewBox="-80 -80 160 160" aria-hidden="true"><circle r="${MOON}"/><path d="M0 -${MOON}A${MOON} ${MOON} 0 0 1 0 ${MOON}A${curve} ${MOON} 0 0 ${part > 0.5 ? 1 : 0} 0 -${MOON}Z"/></svg>`;
}

export const stars = html`<svg class="stars" viewBox="0 0 390 230" preserveAspectRatio="xMidYMid slice" aria-hidden="true">${Array.from({ length: 28 }, (_, i) =>
  html`<circle cx="${(i * 97 + 23) % 384 + 3}" cy="${(i * 61 + 11) % 200 + 3}" r="${i % 9 ? 1 : 1.5}"/>`)}</svg>`;

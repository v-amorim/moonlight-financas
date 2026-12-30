import { SIGNS } from "./boxes.js";
import { addDays } from "./format.js";

const KEPT = "moonlight-financas:cdi";
// Banco Central's series of the CDI of each working day, in % a day.
const SERIES = "https://api.bcb.gov.br/dados/serie/bcdata.sgs.12/dados";
const written = (date) => date.split("-").reverse().join("/");
const EMPTY = { from: null, askedOn: null, days: {} };

// The last day the value was known for sure: when it was typed in, or when a yield was noted.
export function anchorOf({ since, moves }) {
  const known = moves.filter(({ kind }) => kind === "start" || kind === "yield").map(({ date }) => date);
  return [...known, ...(since ? [since] : [])].sort().at(-1) ?? moves.map(({ date }) => date).sort()[0];
}

// What a box should have earned since then, before tax. Today's rate only counts tomorrow.
export function estimateYield(box, days, today) {
  const from = anchorOf(box);
  if (!box.cdi || !from) return 0;
  const changeIn = (test) => box.moves.filter(({ date }) => test(date)).reduce((all, { kind, cents }) => all + SIGNS[kind] * cents, 0);
  let [value, last] = [changeIn((date) => date <= from), from];
  const put = value;
  let moved = 0;
  for (const day of Object.keys(days).filter((date) => date >= from && date < today).sort()) {
    const change = changeIn((date) => date > last && date <= day);
    [value, moved, last] = [value + change, moved + change, day];
    if (value > 0) value *= 1 + days[day] / 100 * box.cdi / 100;
  }
  return Math.max(0, Math.round(value - put - moved));
}

function read() {
  try {
    return { ...EMPTY, ...JSON.parse(localStorage.getItem(KEPT)) };
  } catch {
    return EMPTY;
  }
}

// The rates stay on the device, and a request carries only dates.
export function createRates(onChange) {
  let kept = read();

  async function ask(from, today) {
    const isLonger = !kept.from || from < kept.from;
    const last = Object.keys(kept.days).sort().at(-1);
    const start = isLonger || !last ? from : addDays(last, 1);
    const response = await fetch(`${SERIES}?formato=json&dataInicial=${written(start)}&dataFinal=${written(today)}`);
    // Days with no rate yet come back as not found.
    if (!response.ok && response.status !== 404) return;
    const found = response.ok ? await response.json() : [];
    const days = Object.fromEntries(found.map(({ data, valor }) => [data.split("/").reverse().join("-"), Number(valor)]));
    kept = { from: isLonger ? from : kept.from, askedOn: today, days: { ...kept.days, ...days } };
    localStorage.setItem(KEPT, JSON.stringify(kept));
    if (found.length) onChange();
  }

  let asking = false;
  return {
    days: () => kept.days,
    async refresh(boxes, today) {
      const from = boxes.filter(({ cdi }) => cdi).map(anchorOf).filter(Boolean).sort()[0];
      if (!from || from >= today || asking || (kept.askedOn === today && kept.from <= from)) return;
      asking = true;
      // With no signal the kept rates still serve.
      await ask(from, today).catch(() => {});
      asking = false;
    }
  };
}

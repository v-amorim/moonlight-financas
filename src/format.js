const DAY = 86400000;
const WEEKDAYS = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];
export const MONTHS = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];

const toTime = (date) => Date.parse(`${date}T00:00:00Z`);
export const addDays = (date, days) => new Date(toTime(date) + days * DAY).toISOString().slice(0, 10);
export const daysBetween = (from, to) => Math.round((toTime(to) - toTime(from)) / DAY);
export const monthOf = (date) => date.slice(0, 7);
export const daysInMonth = (month) => new Date(Date.UTC(...month.split("-").map(Number), 0)).getUTCDate();
export const monthsBetween = (from, to) => (to.slice(0, 4) - from.slice(0, 4)) * 12 + (to.slice(5) - from.slice(5));
export function addMonths(month, count) {
  const [year, number] = month.split("-").map(Number);
  return new Date(Date.UTC(year, number - 1 + count, 1)).toISOString().slice(0, 7);
}
// Day 31 falls on the last day of a shorter month.
export const dateIn = (month, day) => `${month}-${String(Math.min(day, daysInMonth(month))).padStart(2, "0")}`;

export function localToday(now = new Date()) {
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

export const money = (cents) => (cents / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const wholeReais = (cents) => Math.round(cents / 100).toLocaleString("pt-BR");
export const reais = (cents) => `R$ ${wholeReais(cents)}`;

export const shortDate = (date) => `${date.slice(8)}/${date.slice(5, 7)}`;

export function monthName(month, today) {
  const [year, number] = month.split("-");
  return MONTHS[number - 1] + (year === today.slice(0, 4) ? "" : ` de ${year}`);
}

export function dayName(date, today) {
  const ago = daysBetween(date, today);
  if (ago === 0) return "Hoje";
  if (ago === 1) return "Ontem";
  return `${WEEKDAYS[new Date(toTime(date)).getUTCDay()]}, ${Number(date.slice(8))}`;
}

export function longDate(date, today) {
  const ago = daysBetween(date, today);
  if (ago === 0 || ago === 1) return dayName(date, today);
  return `${Number(date.slice(8))} de ${monthName(monthOf(date), today).toLowerCase()}`;
}

export const onDay = (date, today) => longDate(date, today).toLowerCase().replace(/^(?=\d)/, "em ");

export const weekdayDate = (date) => `${WEEKDAYS[new Date(toTime(date)).getUTCDay()]}, ${Number(date.slice(8))} de ${monthName(monthOf(date), date).toLowerCase()}`;

export const shortWeekday = (date) => WEEKDAYS[new Date(toTime(date)).getUTCDay()].slice(0, 3).toLowerCase();

export function dueName(date, today) {
  const days = daysBetween(today, date);
  if (days < 0) return `Venceu ${days < -1 ? "em " : ""}${longDate(date, today).toLowerCase()}`;
  if (days <= 1) return daysLeft(days);
  return days < 7 ? WEEKDAYS[new Date(toTime(date)).getUTCDay()] : `Dia ${Number(date.slice(8))}`;
}

export function daysLeft(days) {
  if (days <= 0) return "Hoje";
  return days === 1 ? "Amanhã" : `${days} dias`;
}

export const endsIn = (days) => `Acaba ${days > 1 ? "em " : ""}${daysLeft(days).toLowerCase()}`;

export function sizeText(size) {
  if (!size) return "";
  if (size.unit === "un") return `${size.amount} un`;
  const [amount, unit] = size.amount >= 1000 ? [size.amount / 1000, size.unit === "g" ? "kg" : "L"] : [size.amount, size.unit];
  return `${amount.toLocaleString("pt-BR")} ${unit}`;
}

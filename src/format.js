const DAY = 86400000;
const WEEKDAYS = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];
const MONTHS = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];

const toTime = (date) => Date.parse(`${date}T00:00:00Z`);
export const addDays = (date, days) => new Date(toTime(date) + days * DAY).toISOString().slice(0, 10);
export const daysBetween = (from, to) => Math.round((toTime(to) - toTime(from)) / DAY);
export const monthOf = (date) => date.slice(0, 7);

export function localToday(now = new Date()) {
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

export const money = (cents) => (cents / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const reais = (cents) => `R$ ${Math.round(cents / 100).toLocaleString("pt-BR")}`;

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
  if (daysBetween(date, today) <= 1) return dayName(date, today);
  return `${Number(date.slice(8))} de ${monthName(monthOf(date), today).toLowerCase()}`;
}

export function daysLeft(days) {
  if (days <= 0) return "Hoje";
  return days === 1 ? "Amanhã" : `${days} dias`;
}

export function sizeText(size) {
  if (!size) return "";
  if (size.unit === "un") return `${size.amount} un`;
  const [amount, unit] = size.amount >= 1000 ? [size.amount / 1000, size.unit === "g" ? "kg" : "L"] : [size.amount, size.unit];
  return `${amount.toLocaleString("pt-BR")} ${unit}`;
}

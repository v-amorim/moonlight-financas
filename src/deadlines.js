import { isOnlineKey } from "../worker/src/nfce.js";
import { addDays, addMonths, dateIn, daysBetween, daysInMonth, monthOf } from "./format.js";

export const RETURN_DAYS = 7;
export const RETURN_WARNING_DAYS = 3;
export const WARRANTY_WARNING_DAYS = 30;
export const AWAITING_DAYS = 60;

// A typed expense has a random id, which can hold the online model digits by chance.
const isOnline = ({ id }) => id.length === 44 && isOnlineKey(id);

export const awaiting = (purchases, today) => purchases
  .filter((purchase) => isOnline(purchase) && !purchase.arrivedOn && daysBetween(purchase.date, today) <= AWAITING_DAYS)
  .sort((a, b) => b.date.localeCompare(a.date));

// Holidays can only move the legal last day later, so this date is never too late.
export const returnDeadline = (purchase) => (isOnline(purchase) && purchase.arrivedOn ? addDays(purchase.arrivedOn, RETURN_DAYS) : null);

const plainText = (text) => text.replace(/[\\;,]/g, "\\$&").replace(/\s+/g, " ");
const packed = (date) => date.replaceAll("-", "");

// The last day to return, for the phone's calendar, with a reminder at 9 in the morning of the day before.
export const returnEvent = (purchase, now = new Date()) => [
  "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Moonlight Financas//PT", "BEGIN:VEVENT",
  `UID:return-${purchase.id}@moonlight-financas`, `DTSTAMP:${now.toISOString().replace(/[-:]|\.\d+/g, "")}`,
  `DTSTART;VALUE=DATE:${packed(returnDeadline(purchase))}`, `DTEND;VALUE=DATE:${packed(addDays(returnDeadline(purchase), 1))}`,
  `SUMMARY:${plainText(`Último dia para devolver: ${purchase.store}`)}`,
  "BEGIN:VALARM", "ACTION:DISPLAY", "DESCRIPTION:Prazo para devolver", "TRIGGER:-PT15H", "END:VALARM", "END:VEVENT", "END:VCALENDAR", ""
].join("\r\n");

// By the Civil Code, a month without the starting day ends the term on the next day.
function monthsAfter(date, months) {
  const month = addMonths(monthOf(date), months);
  const day = Number(date.slice(8));
  return day > daysInMonth(month) ? dateIn(addMonths(month, 1), 1) : dateIn(month, day);
}

export function warrantyEnd(purchase, line) {
  const from = isOnline(purchase) ? purchase.arrivedOn : purchase.date;
  return line.warrantyMonths && from ? monthsAfter(from, line.warrantyMonths) : null;
}

const deadlinesOf = (purchase) => [
  { kind: "return", purchase, line: null, date: returnDeadline(purchase), within: RETURN_WARNING_DAYS },
  ...purchase.lines.map((line) => ({ kind: "warranty", purchase, line, date: warrantyEnd(purchase, line), within: WARRANTY_WARNING_DAYS }))
];

export const deadlinesSoon = (purchases, today) => purchases.flatMap(deadlinesOf)
  .filter(({ date }) => date)
  .map(({ within, ...entry }) => ({ within, entry: { ...entry, daysLeft: daysBetween(today, entry.date) } }))
  .filter(({ within, entry }) => entry.daysLeft >= 0 && entry.daysLeft <= within)
  .map(({ entry }) => entry)
  .sort((a, b) => a.date.localeCompare(b.date));

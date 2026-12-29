import { BANK_ROWS } from "./banks.js";

const DAY = 86_400_000;

const fail = (code) => Object.assign(new Error(code), { code });

const addDays = (date, days) => new Date(Date.parse(date) + days * DAY).toISOString().slice(0, 10);

const isDate = (date) => !Number.isNaN(Date.parse(date)) && addDays(date, 0) === date;

// The banks' billing window: overdue slips reach back less far than future ones reach ahead.
const inDueWindow = (date, today) => date >= addDays(today, -3000) && date <= addDays(today, 5500);

const weightedDigits = (digits, weightAt) =>
  [...digits].reverse().map((digit, index) => Number(digit) * weightAt(index));

const sum = (numbers) => numbers.reduce((total, number) => total + number, 0);

function mod10(digits) {
  const products = weightedDigits(digits, (index) => (index % 2 ? 1 : 2));
  return (10 - (sum(products.map((product) => (product > 9 ? product - 9 : product))) % 10)) % 10;
}

const mod11Rest = (digits) => sum(weightedDigits(digits, (index) => (index % 8) + 2)) % 11;

function bankMod11(digits) {
  const digit = 11 - mod11Rest(digits);
  return digit > 9 ? 1 : digit;
}

function utilityMod11(digits) {
  const rest = mod11Rest(digits);
  if (rest < 2) return 0;
  return rest === 10 ? 1 : 11 - rest;
}

const UTILITY_CHECKS = { 6: mod10, 7: mod10, 8: utilityMod11, 9: utilityMod11 };

const cut = (text, ...ranges) => ranges.map(([start, end]) => text.slice(start, end)).join("");

const checked = (block, check) => check(block.slice(0, -1)) === Number(block.at(-1));

function bankBarcode(line) {
  const fields = [cut(line, [0, 10]), cut(line, [10, 21]), cut(line, [21, 32])];
  if (!fields.every((field) => checked(field, mod10))) throw fail("invalid-boleto");
  return cut(line, [0, 4], [32, 47], [4, 9], [10, 20], [21, 31]);
}

function utilityBarcode(line) {
  const blocks = line.match(/\d{12}/g);
  const check = UTILITY_CHECKS[line[2]];
  if (!check || !blocks.every((block) => checked(block, check))) throw fail("invalid-boleto");
  return blocks.map((block) => block.slice(0, 11)).join("");
}

function toBarcode(digits) {
  if (digits.length === 44) return digits;
  if (digits.length === 47) return bankBarcode(digits);
  if (digits.length === 48 && digits[0] === "8") return utilityBarcode(digits);
  throw fail("invalid-boleto");
}

function dueFromFactor(factor, today) {
  if (factor < 1000) return null;
  // The factor restarts when it runs out of digits, so each number names one date per cycle.
  const bases = ["1997-10-07", "2022-05-29", addDays("2022-05-29", 9000)];
  return bases.map((base) => addDays(base, factor)).find((date) => inDueWindow(date, today)) ?? null;
}

function readBankBarcode(barcode, today) {
  const rest = cut(barcode, [0, 4], [5, 44]);
  if (barcode[3] !== "9" || bankMod11(rest) !== Number(barcode[4])) throw fail("invalid-boleto");
  return {
    kind: "bank",
    bankCode: barcode.slice(0, 3),
    cents: Number(barcode.slice(9, 19)) || null,
    due: dueFromFactor(Number(barcode.slice(5, 9)), today),
    barcode,
  };
}

function utilityDue(barcode, today) {
  // This segment names the company by CNPJ, which is longer and pushes the free field forward.
  const start = barcode[1] === "6" ? 23 : 19;
  const date = barcode.slice(start, start + 8).replace(/(\d{4})(\d{2})(\d{2})/, "$1-$2-$3");
  return isDate(date) && inDueWindow(date, today) ? date : null;
}

function readUtilityBarcode(barcode, today) {
  const check = UTILITY_CHECKS[barcode[2]];
  if (!check || check(cut(barcode, [0, 3], [4, 44])) !== Number(barcode[3])) throw fail("invalid-boleto");
  const isMoney = barcode[2] === "6" || barcode[2] === "8";
  return {
    kind: "utility",
    bankCode: null,
    cents: (isMoney && Number(barcode.slice(4, 15))) || null,
    due: utilityDue(barcode, today),
    barcode,
  };
}

export function readBoleto(text, today) {
  const digits = String(text).replace(/[\s.-]/g, "");
  if (!/^\d+$/.test(digits)) throw fail("invalid-boleto");
  const barcode = toBarcode(digits);
  return barcode[0] === "8" ? readUtilityBarcode(barcode, today) : readBankBarcode(barcode, today);
}

function crc16(text) {
  let crc = 0xffff;
  for (const byte of new TextEncoder().encode(text)) {
    crc ^= byte << 8;
    for (let bit = 0; bit < 8; bit++) crc = ((crc & 0x8000 ? (crc << 1) ^ 0x1021 : crc << 1) & 0xffff);
  }
  return crc.toString(16).toUpperCase().padStart(4, "0");
}

function readTags(text) {
  const tags = new Map();
  let at = 0;
  while (at < text.length) {
    const header = /^(\d{2})(\d{2})$/.exec(text.slice(at, at + 4));
    if (!header) throw fail("invalid-pix");
    const [, id, size] = header;
    const value = text.slice(at + 4, at + 4 + Number(size));
    if (value.length !== Number(size) || tags.has(id)) throw fail("invalid-pix");
    tags.set(id, value);
    at += 4 + value.length;
  }
  return tags;
}

function pixAccount(tags) {
  for (const [id, value] of tags) {
    if (Number(id) < 26 || Number(id) > 51) continue;
    const account = readTags(value);
    if (account.get("00")?.toLowerCase() === "br.gov.bcb.pix") return account;
  }
  throw fail("invalid-pix");
}

function pixCents(amount) {
  if (amount === undefined) return null;
  const parts = /^(\d+)(?:\.(\d{0,2}))?$/.exec(amount);
  if (!parts) throw fail("invalid-pix");
  return Number(parts[1]) * 100 + Number((parts[2] ?? "").padEnd(2, "0")) || null;
}

export function readPixCode(text) {
  const code = String(text).trim();
  const signed = code.slice(0, -4);
  if (!signed.endsWith("6304") || crc16(signed) !== code.slice(-4).toUpperCase()) throw fail("invalid-pix");
  const tags = readTags(code);
  const account = pixAccount(tags);
  const key = account.get("01") ?? null;
  const url = account.get("25") ?? null;
  const name = tags.get("59");
  const city = tags.get("60");
  if (tags.get("00") !== "01" || tags.get("53") !== "986" || !name || !city || !(key || url)) {
    throw fail("invalid-pix");
  }
  const txid = tags.has("62") ? (readTags(tags.get("62")).get("05") ?? null) : null;
  return {
    name,
    city,
    cents: pixCents(tags.get("54")),
    txid: txid === "***" ? null : txid,
    key,
    url,
    isDynamic: url !== null,
  };
}

const END_TO_END_ID = /(?<![a-zA-Z0-9])E([0-9A-Z]{8})(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})[a-zA-Z0-9]{11}(?![a-zA-Z0-9])/g;

export function readEndToEndId(text) {
  for (const [id, ispb, year, month, day, hour, minute] of String(text).matchAll(END_TO_END_ID)) {
    const date = `${year}-${month}-${day}`;
    if (isDate(date) && hour < 24 && minute < 60) return { id, ispb, at: `${date}T${hour}:${minute}:00.000Z` };
  }
  return null;
}

const BANKS = BANK_ROWS.trim()
  .split("\n")
  .map((row) => {
    const [ispb, code, name] = row.split("|");
    return { code: code || null, ispb, name };
  });

export function bankByCode(code) {
  if (!code) return null;
  const wanted = String(code).padStart(3, "0");
  return BANKS.find((bank) => bank.code === wanted) ?? null;
}

export function bankByIspb(ispb) {
  return BANKS.find((bank) => bank.ispb === ispb) ?? null;
}

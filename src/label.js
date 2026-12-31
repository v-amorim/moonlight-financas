import { plain } from "./names.js";

const PRICE = /(?<!\d)(\d{1,4}) ?[,.:] ?(\d{2})(?!\d)/g;
const WHOLE = /^(?:r?\$ ?)?(\d{1,4})[,.:]?$/;
const CENTS = /^[,.:]? ?(\d{2})(?!\d)/;
const OFFER = /\b(cada|clube|app|sai por)\b/;
const PER_UNIT = /\bpor (kg|quilo|l|litro|metro|unidade)\b|\/ ?(kg|l|m|un)\b|\bpreco (por|do|da) (kg|quilo|litro|unidade)|\b100 ?(g|ml)\b/;
const BY_WEIGHT = /^(\/|o|por)? ?(kg|quilo)$/;
const OLD_PRICE = /^de:? ?(r?\$)? ?\d/;
const STORE_WORDS = /^(codigo|cod|ean|un|und|unidade|preco|oferta|promocao|validade|r\$|leve|pague|clube)\b/;
// Against the tallest number of the label: the price is what a label prints biggest.
const NEARLY_AS_TALL = 0.7;
const NAME_LETTERS = 4;
const SAME_LINE_SIZE = 0.75;
const FAR = 5;

const top = ({ y, height }) => y - height / 2;
const lettersIn = (text) => text.replace(/[^\p{L}]/gu, "").length;

// The cents are often printed small, high up beside the number.
function splitPrice(whole, items) {
  const [, units] = plain(whole.text).match(WHOLE) ?? [];
  if (!units) return null;
  const right = whole.x + whole.width / 2;
  const small = items.filter((item) => item !== whole && item.height < whole.height * .85 && Math.abs(item.x - item.width / 2 - right) < whole.height * .5
    && item.y > top(whole) - whole.height * .2 && item.y < whole.y + whole.height / 2 && CENTS.test(item.text));
  return small.length ? { ...whole, cents: Number(units) * 100 + Number(small[0].text.match(CENTS)[1]) } : null;
}

const printedIn = (text) => [...text.replace(/(\d)\.(\d{3})(?=,)/g, "$1$2").matchAll(PRICE)].map(([, units, cents]) => Number(units) * 100 + Number(cents));

function pricesIn(items) {
  return items.flatMap((item) => {
    const said = plain(item.text);
    if (PER_UNIT.test(said) || OLD_PRICE.test(said) || OFFER.test(said)) return [];
    const whole = printedIn(said).map((cents) => ({ ...item, cents }));
    return whole.length ? whole : [splitPrice(item, items)].filter(Boolean);
  }).filter(({ cents }) => cents > 0);
}

// What the club, the app or a larger quantity pays, printed small under the price.
const offersIn = (items) => items.map(({ text }) => plain(text)).filter((text) => OFFER.test(text)).flatMap(printedIn);

// The line of letters nearest above the price, with the one it continues on.
function nameFor(price, items) {
  const near = items.filter((item) => lettersIn(item.text) >= NAME_LETTERS && !STORE_WORDS.test(plain(item.text)) && item.y < price.y && price.y - item.y < price.height * FAR
    && Math.abs(item.x - price.x) < (item.width + price.width) / 2 + price.height);
  const tallest = Math.max(...near.map(({ height }) => height));
  return near.filter(({ height }) => height >= tallest * SAME_LINE_SIZE).sort((a, b) => a.y - b.y).map(({ text }) => text).join(" ");
}

// What a shelf label says: the price, any other price as big, and the product. Null while the price is not sure.
export function readLabel(items, { width, height }) {
  const tallest = Math.max(0, ...items.filter(({ text }) => /\d/.test(text)).map((item) => item.height));
  const away = ({ x, y }) => Math.hypot(x - width / 2, y - height / 2);
  const prices = pricesIn(items).filter((price) => price.height >= tallest * NEARLY_AS_TALL).sort((a, b) => away(a) - away(b));
  if (!prices.length) return null;
  const [price] = prices;
  const others = [...new Set([...prices.map(({ cents }) => cents), ...offersIn(items)])].filter((cents) => cents !== price.cents);
  return { cents: price.cents, others, text: nameFor(price, items), byWeight: items.some(({ text }) => BY_WEIGHT.test(plain(text))) };
}

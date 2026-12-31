// Phrases run first, in order, because the same abbreviation changes meaning with its neighbours.
const PHRASES = [
  [/\bla aco\b/g, "lã de aço"],
  [/\b(l|lte|leite) cond\b/g, "leite condensado"],
  [/\b(cr|creme) (l|lte|leite)\b/g, "creme de leite"],
  [/\bpap hig\b/g, "papel higiênico"],
  [/\bsab (em )?po\b/g, "sabão em pó"],
  [/\bcar bistec\b/g, "bisteca"],
  [/\bcoxin asa\b/g, "coxinha da asa"],
  [/\ba granel\b/g, ""],
  [/\bsac assa\b/g, "saco para assar"],
  [/\bmac che\b/g, "macarrão com queijo"],
  [/\bmacarrão com queijo (.*)\bche\b/g, "macarrão com queijo $1"],
  [/\bcr croc\b/g, "creme crocante"],
  [/\bmolho soja\b/g, "molho de soja"],
  [/\boleo (.*)\bsoja\b/g, "óleo de soja $1"],
  [/\bs g\b/g, "sem gás"],
  [/\b(s|sem) lact?\b/g, "sem lactose"],
  [/\bc creme\b/g, "com creme"],
  [/\bc s$/g, "com sal"],
  [/\bh dog\b/g, "hot dog"],
  [/\bt1\b/g, "tipo 1"],
  [/^ref\b/g, "refrigerante"],
  [/^ch\b/g, "chocolate"]
];

const WORDS = {
  abobr: "abobrinha", abobora: "abóbora", acucar: "açúcar", agua: "água", amac: "amaciante", arr: "arroz", avela: "avelã",
  bac: "bacon", bat: "batata", bco: "branco", beb: "bebida", bisc: "biscoito", bisn: "bisnaga", bolonhesa: "à bolonhesa", brig: "brigadeiro",
  cafe: "café", carret: "carreteiro", choc: "chocolate", conc: "concentrado", cong: "congelado", classico: "clássico",
  desid: "desidratado", det: "detergente", essencia: "essência", feijao: "feijão", fg: "frango", fgo: "frango", file: "filé",
  guard: "guardanapo", hamb: "hambúrguer", hamburguer: "hambúrguer", int: "integral", integ: "integral", iog: "iogurte",
  laran: "laranja", lamp: "lâmpada", lav: "lavada",limao: "limão", ling: "linguiça", lte: "leite", maca: "maçã", manjericao: "manjericão", maracuja: "maracujá",
  mist: "mistura", mor: "morango", mara: "maracujá", nac: "nacional", nat: "natural", oleo: "óleo", oregano: "orégano",
  pao: "pão", parm: "parmesão", pimentao: "pimentão", polp: "polpa", pres: "presunto", qj: "queijo", qjo: "queijo", ref: "refil", req: "requeijão",
  sab: "sabonete", sals: "salsicha", salg: "salgadinho", sbt: "sabonete", scox: "sobrecoxa", sobrecox: "sobrecoxa", tayti: "taiti", tom: "tomate",
  trad: "tradicional", vd: "verde"
};

const BRANDS = [
  "adria", "aji no moto", "alegra", "ariel", "assolan", "aurora", "auro", "aur", "bauducco", "benassi", "bic", "cailler", "camil", "castelo", "cepera", "cibal",
  "comfort", "cooper", "crystal", "dove", "dr oetker", "oetk", "fantastico", "flor de ype", "frigol", "guaranita", "hellmanns", "italac", "itambe", "jussara", "lacta",
  "lactopar", "levissi", "liza", "neugebauer", "norte", "pamplona", "pamp", "panco", "panut", "passatempo", "piracanjuba", "pocos caldas", "pomarola",
  "power life", "pratica", "predilecta", "sacciali", "sadia", "sad", "sakura", "santa isabel", "santo goumert", "scala", "scott duramax", "seara", "sea",
  "serra", "taruma", "tay", "triangulo", "vigor", "vig", "watanabe", "yoki", "ype"
];

const NOISE = new Set(["bdj", "flv", "kg", "lt", "pai", "pc", "pct", "pet", "sac", "sache", "tp", "un"]);
const BASE = { kg: ["g", 1000], g: ["g", 1], gr: ["g", 1], l: ["ml", 1000], lt: ["ml", 1000], ml: ["ml", 1], un: ["un", 1], fls: ["un", 1] };
const SIZE = /(?:(\d+) ?x ?)?(\d+(?:,\d+)?) ?(kg|gr|g|ml|lt|l|un|fls)\b/g;

export const plain = (text) => text.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");

function toSize([, packs = "1", number, label]) {
  const [unit, factor] = BASE[label];
  // Stores print 1.26 kg as "1,260G".
  const scale = label === "g" && /^\d,\d{3}$/.test(number) ? 1000 : factor;
  return { amount: Math.round(Number(packs) * Number(number.replace(",", ".")) * scale * 100) / 100, unit };
}

export function cleanName(raw) {
  let text = plain(raw).replace(/\d+ ?x ?\d+(,\d+)? ?cm\b/g, " ").replace(/\blv\d+pg\d+\b/g, " ");
  const sizes = [...text.matchAll(SIZE)].map(toSize);
  const size = sizes.find(({ unit }) => unit !== "un") ?? sizes[0] ?? null;

  text = ` ${text.replace(SIZE, " ").replace(/[^a-z0-9,]+/g, " ")} `;
  const [brand] = BRANDS.filter((name) => text.includes(` ${name} `)).sort((a, b) => text.indexOf(` ${a} `) - text.indexOf(` ${b} `));
  if (brand) text = text.replace(` ${brand} `, " ");
  text = text.replace(/\s+/g, " ").trim();

  for (const [pattern, words] of PHRASES) text = text.replace(pattern, words);
  const name = text.split(/\s+/).filter((word) => word && !NOISE.has(word)).map((word) => WORDS[word] ?? word).join(" ");
  return { name: name.charAt(0).toUpperCase() + name.slice(1), size };
}

// An online note brings the whole advert, already well written unless it is all in capitals. Its name ends at the first comma or dash.
export function advertName(raw) {
  const [first, mark = "", second = ""] = raw.split(/(, | - )/);
  // "Livro - Dom Casmurro" says nothing in its first word.
  const name = first.includes(" ") ? first : `${first}${mark}${second}`;
  return name === name.toUpperCase() ? cleanName(name).name : name;
}

export const withoutSize = (name) => name.replace(new RegExp(SIZE, "gi"), " ").replace(/\s+/g, " ").trim();

// Some shops print a count glued to the unit: "UN0006", "KG0001".
export const soldUnit = (unit) => unit.replace(/(?<=[a-z])0\d{3}$/i, "");

export function stockAmount({ quantity, unit }, size) {
  const [base, factor] = BASE[plain(unit)] ?? BASE.un;
  if (base !== "un") return { amount: Math.round(quantity * factor), unit: base };
  return size ? { amount: quantity * size.amount, unit: size.unit } : { amount: quantity, unit: "un" };
}

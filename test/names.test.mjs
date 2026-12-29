import assert from "node:assert/strict";
import { test } from "node:test";
import { advertName, cleanName, stockAmount } from "../src/names.js";

const g = (amount) => ({ amount, unit: "g" });
const ml = (amount) => ({ amount, unit: "ml" });
const un = (amount) => ({ amount, unit: "un" });

test("turns the store's abbreviations into words and takes the size out", () => {
  const cases = [
    ["LTE INTEG 1L", "Leite integral", ml(1000)],
    ["CAFE 500G", "Café", g(500)],
    ["PAP HIG 12UN", "Papel higiênico", un(12)],
    ["DETERGENTE YPE 500ML MACA", "Detergente maçã", ml(500)],
    ["ACUCAR SANTA ISABEL 1KG CRISTAL", "Açúcar cristal", g(1000)],
    ["OLEO LIZA 900ML SOJA PET", "Óleo de soja", ml(900)],
    ["LA ACO ASSOLAN 45G 8UN", "Lã de aço", g(45)],
    ["SAC ASSA VD PO 58X70", "Saco para assar verde po 58x70", null],
    ["COXIN ASA AU 800G", "Coxinha da asa au", g(800)],
    ["APARELHO BIC COMFORT 3", "Aparelho comfort 3", null],
    ["ALHO A GRANEL kg", "Alho", null],
    ["FLV CEBOLA ROXA KG", "Cebola roxa", null]
  ];
  for (const [raw, name, size] of cases) {
    const cleaned = cleanName(raw);
    assert.deepEqual([cleaned.name, cleaned.size], [name, size], raw);
  }
});

test("gives one name to the same product from two stores or two brands", () => {
  const pairs = [
    ["ARROZ CARRETEIRO SEARA 300G", "ARR CARRET SEARA 300G"],
    ["LEITE COND.ITAMBE 395G TP", "L COND ITALAC 395G"],
    ["CREME LEITE PIRACANJUBA 200G", "CR LEITE ITALAC 200G"],
    ["REF.GUARANITA 2L", "REF GUARANITA 2LT"],
    ["FLV TOMATE ITALIANO PAI KG", "TOMATE ITALIANO kg"]
  ];
  for (const [one, other] of pairs) {
    assert.equal(cleanName(one).name, cleanName(other).name);
    assert.deepEqual(cleanName(one).size, cleanName(other).size);
  }
});

test("reads REF by its place in the name", () => {
  assert.equal(cleanName("REF.CIBAL 2L CITRUS").name, "Refrigerante citrus");
  assert.match(cleanName("AMAC.COMFORT 900ML REF.CONC.PURO CUIDADO").name, /^Amaciante refil concentrado/);
});

test("reads packs, decimals and kilos printed as grams", () => {
  assert.deepEqual(cleanName("SAB DOVE 8X90G CUIDA").size, g(720));
  assert.deepEqual(cleanName("BAT MC SMILE 1,05kg").size, g(1050));
  assert.deepEqual(cleanName("IOG VIGOR 1,260G MOR").size, g(1260));
  assert.deepEqual(cleanName("BOMBOM NEUGEBAUER 205,05G NOIG SORTIDO").size, g(205.05));
  assert.deepEqual(cleanName("GUARD.PAPEL PRATICA 50UN 22X22,5CM").size, un(50));
});

test("keeps a word it does not know instead of guessing", () => {
  assert.equal(cleanName("TEKITOS SEARA 300G QUEIJO OREGANO").name, "Tekitos queijo orégano");
  assert.equal(cleanName("ARR CARRET SEARA 300").size, null);
});

test("an advert's name ends at the first mark that leaves more than one word", () => {
  const adverts = ["SSD Exemplo NV3, 1TB, M.2", "Livro - Dom Casmurro - Capa dura", "Organizador Exemplo", "CABO HDMI EXEMPLO, 2M"];
  assert.deepEqual(adverts.map(advertName), ["SSD Exemplo NV3", "Livro - Dom Casmurro", "Organizador Exemplo", "Cabo hdmi exemplo"]);
});

test("adds up what a purchase puts in the stock", () => {
  assert.deepEqual(stockAmount({ quantity: 12, unit: "UN" }, ml(1000)), ml(12000));
  assert.deepEqual(stockAmount({ quantity: 0.345, unit: "KG" }, null), g(345));
  assert.deepEqual(stockAmount({ quantity: 2, unit: "PC" }, null), un(2));
});

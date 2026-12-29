import { plain } from "./names.js";

export const CATEGORIES = ["Mercado", "Lanches", "Limpeza", "Higiene", "Casa", "Outros"];
export const STOCKED = new Set(["Mercado", "Limpeza", "Higiene"]);

// The first list with a match wins, and food is the default because most items on a receipt are food.
const RULES = [
  ["Limpeza", ["agua sanitaria", "alvejante", "amaciante", "cloro", "desinfetante", "detergente", "esponja", "la de aco", "lava roupas", "limpador", "pano", "sabao", "saco de lixo"]],
  ["Higiene", ["absorvente", "aparelho", "condicionador", "creme dental", "desodorante", "escova", "fio dental", "papel higienico", "sabonete", "shampoo"]],
  ["Casa", ["guardanapo", "lampada", "pilha", "vela"]],
  ["Lanches", ["biscoito", "bombom", "chocolate", "coxinha", "refrigerante", "salgadinho", "salgado", "sorvete"]]
];

export function guessCategory(name) {
  const text = ` ${plain(name)} `;
  return RULES.find(([, words]) => words.some((word) => text.includes(` ${word} `)))?.[0] ?? "Mercado";
}

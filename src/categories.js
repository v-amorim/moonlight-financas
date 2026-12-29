import { plain } from "./names.js";

export const CATEGORIES = ["Mercado", "Lanches", "Limpeza", "Higiene", "Casa", "Eletrônicos", "Outros"];
export const STOCKED = new Set(["Mercado", "Limpeza", "Higiene"]);

// The first list with a match wins. Food is the default because most items on a shop's receipt are food.
const RULES = [
  ["Eletrônicos", ["cabo hdmi", "cabo usb", "caixa de som", "carregador", "celular", "console", "cooler", "fone", "fonte atx", "gabinete", "hd", "headset", "impressora", "memoria ram", "monitor", "mouse", "notebook", "pen drive", "pendrive", "placa de video", "placa mae", "processador", "roteador", "smart tv", "smartphone", "ssd", "teclado", "webcam"]],
  ["Limpeza", ["agua sanitaria", "alvejante", "amaciante", "cloro", "desinfetante", "detergente", "esponja", "la de aco", "lava roupas", "limpador", "pano", "sabao", "saco de lixo"]],
  ["Higiene", ["absorvente", "aparelho", "condicionador", "creme dental", "desodorante", "escova", "fio dental", "papel higienico", "sabonete", "shampoo"]],
  ["Casa", ["guardanapo", "lampada", "pilha", "vela"]],
  ["Lanches", ["biscoito", "bombom", "chocolate", "coxinha", "refrigerante", "salgadinho", "salgado", "sorvete"]]
];

export function guessCategory(name, unknown = "Mercado") {
  const text = ` ${plain(name)} `;
  return RULES.find(([, words]) => words.some((word) => text.includes(` ${word} `)))?.[0] ?? unknown;
}

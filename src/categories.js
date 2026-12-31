import { plain } from "./names.js";

export const CATEGORIES = ["Mercado", "Comidas e lanches", "Limpeza", "Higiene", "Casa", "Saúde", "Transporte", "Educação", "Lazer", "Roupas", "Pets", "Eletrônicos", "Outros"];
export const STOCKED = new Set(["Mercado", "Limpeza", "Higiene"]);

// First match wins, so look-alikes come first. Food is the default since most items are food.
const RULES = [
  ["Mercado", ["racao humana", "pipoca( \\w+)* cinema", "calda", "coxinha da asa"]],
  ["Eletrônicos", ["cabo hdmi", "cabo usb", "caixa de som", "carregador", "celular", "console", "cooler", "fone", "fonte atx", "gabinete", "hd", "headset", "impressora", "memoria ram", "monitor", "mouse", "notebook", "pen drive", "pendrive", "placa de video", "placa mae", "processador", "roteador", "smart tv", "smartphone", "ssd", "teclado", "webcam"]],
  ["Pets", ["racao", "rac (pedigree|whiskas)", "areia (higienica|sanitaria)", "antipulgas", "whiskas", "pedigree", "caes", "gatos", "petisco( \\w+)* (cao|gato)", "tapete higienico", "coleira"]],
  ["Higiene", ["lapis (de )?(olho|sobrancelha|labial|boca)", "tenis pe", "fralda"]],
  ["Limpeza", ["agua sanitaria", "alvejante", "amaciante", "cloro", "desinfetante", "detergente", "esponja", "la de aco", "lava roupas", "limpador", "pano", "sabao", "saco de lixo"]],
  ["Higiene", ["absorvente", "aparelho", "condicionador", "creme dental", "desodorante", "escova", "fio dental", "papel hig", "papel higienico", "barbear", "barbeador", "enxaguante", "antitranspirante", "lenco umedecido", "protetor solar", "sabonete", "shampoo"]],
  // Pharmacies print the dose and the form more reliably than the drug's name.
  ["Saúde", ["\\d+ ?mg", "\\d* ?(cpr|cprs|drg)", "(cp|com|comp) rev", "comprimidos?", "dipirona", "paracetamol", "ibuprofeno", "losartana", "amoxicilina", "omeprazol", "nimesulida", "simeticona", "loratadina", "metformina", "sinvastatina", "anlodipino", "dorflex", "neosaldina", "novalgina", "buscopan", "curativos?", "band aid", "esparadrapo", "gaze", "soro fisiologico", "termometro", "agua oxigenada", "colirio", "pomada", "preservativo"]],
  ["Transporte", ["gasolina", "gas( c)? (comum|aditivada)", "etanol", "diesel", "gnv", "oleo (de )?motor", "oleo lubrif(icante)?", "\\d+w\\d+", "estacionamento", "pedagio", "aditivo( de)? radiador", "arla", "fluido de freio", "vela de ignicao", "pneu"]],
  ["Casa", ["jogo (de )?(cama|panelas|toalhas?|copos|pratos|talheres|lencol|americano)", "guardanapo", "lampada", "pilha", "vela"]],
  ["Comidas e lanches", ["biscoito", "bolacha", "bombom", "chocolate", "coxinha", "refrigerante", "salgadinho", "salgado", "sorvete"]],
  ["Educação", ["cadernos?", "cad univ", "lapis", "lapiseira", "canetas?", "apontador", "mochila", "livros?", "apostila", "marca texto", "regua", "cola (bastao|branca)", "sulfite", "giz de cera", "estojo escolar", "mensalidade"]],
  ["Lazer", ["cinema", "ingressos?", "brinquedos?", "jogo", "quebra cabeca", "baralho", "boneca", "boneco", "lego", "pelucia", "bola (de )?(futebol|volei|basquete)"]],
  ["Roupas", ["camisetas?", "camisas?", "calcas?", "cuecas?", "calcinhas?", "meias", "meia (soquete|cano|calca|masc|fem|inf)", "par(es)? (de )?meia", "sapatos?", "sapatilha", "tenis", "sandalia", "chinelos?", "bermuda", "shorts?", "vestido", "saia", "blusa", "jaqueta", "moletom", "botas", "bota (fem|masc|inf|couro)"]]
].map(([category, words]) => [category, new RegExp(` (${words.join("|")}) `)]);

export function guessCategory(name, unknown = "Mercado") {
  const text = ` ${plain(name)} `;
  return RULES.find(([, words]) => words.test(text))?.[0] ?? unknown;
}

// Phrases run first, in order, because the same abbreviation changes meaning with its neighbours.
const PHRASES = [
  [/\bla aco\b/g, "lã de aço"],
  [/\b(l|lte|leite) cond\b/g, "leite condensado"],
  [/\b(cr|creme) (l|lte|leite)\b/g, "creme de leite"],
  [/\b(pap|papel) hig\b/g, "papel higiênico"],
  [/\bpap (?=toalha|alum|manteiga)/g, "papel "],
  [/\bsab (em )?po\b/g, "sabão em pó"],
  [/\bsab (?=barra|pedra|coco)/g, "sabão "],
  [/\bcar bistec\b/g, "bisteca"],
  [/\bcoxin asa\b/g, "coxinha da asa"],
  [/\bcoxa? (scox|sobrecox|sobrecoxa)\b/g, "coxa e sobrecoxa"],
  [/\ba granel\b/g, ""],
  [/\bsac assa\b/g, "saco para assar"],
  [/\b(sc|saco) (p )?lixo\b/g, "saco de lixo"],
  [/\bmac che\b/g, "macarrão com queijo"],
  [/\bmacarrão com queijo (.*)\bche\b/g, "macarrão com queijo $1"],
  [/\bmac (inst|instant|instantaneo)\b/g, "macarrão instantâneo"],
  [/\bmac (?=esp|paraf|penne|talharim|padre|fusilli|semola|ovos|c ovos|com ovos|lamen|gravat|rigat|conch|cabelo|integral)/g, "macarrão "],
  [/\bmacarrão esp\b/g, "macarrão espaguete"],
  [/\bmac(?= (gala|fuji|nac|nacional|argentina|verde|red|importada)\b)/g, "maçã"],
  [/\b(cr|cream) crack(er)?\b/g, "cream cracker"],
  [/\bcr croc\b/g, "creme crocante"],
  [/\b(cr|creme|fio|esc|escova|gel) dent\b/g, "$1 dental"],
  [/\bcr (?=dental|hidratante|barbear)/g, "creme "],
  [/\bcr (hidr|hidrat)\b/g, "creme hidratante"],
  [/\bcr (pent|pentear|p pentear)\b/g, "creme para pentear"],
  [/\bcr trat\b/g, "creme de tratamento"],
  [/\bcr barb\b/g, "creme de barbear"],
  [/\besc dental\b/g, "escova dental"],
  [/\benx bucal\b/g, "enxaguante bucal"],
  [/\bap (?=gillette|prestobarba|venus|mach3|bozzano|probak|barb|depil)/g, "aparelho "],
  [/\bprot solar\b/g, "protetor solar"],
  [/\bprot diario\b/g, "protetor diário"],
  [/^abs\b/g, "absorvente"],
  [/^sh\b/g, "shampoo"],
  [/^cond\b/g, "condicionador"],
  [/^(fr|frald|fralda) desc\b/g, "fralda descartável"],
  [/^fr (?=pampers|huggies|babysec|pom pom|cremer|geriat|calca)/g, "fralda "],
  [/\b(copo|prato|talher|garfo|colher|faca|luva|lenco) desc\b/g, "$1 descartável"],
  [/\bagua (min|miner)\b/g, "água mineral"],
  [/\bagua sanit\b/g, "água sanitária"],
  [/\bbeb (lact|lactea)\b/g, "bebida láctea"],
  [/\bleite ferm\b/g, "leite fermentado"],
  [/\b(leite[a-z ]*?) edge\b/g, "$1"],
  [/\bsemi desn(atado)?\b/g, "semidesnatado"],
  [/\bsal (ref|refin)\b/g, "sal refinado"],
  [/\bsal gros\b/g, "sal grosso"],
  [/\b(qj|qjo|queijo) pto\b/g, "queijo prato"],
  [/\b(pres|presunto) coz\b/g, "presunto cozido"],
  [/\b(feijao|feij|cha) (pt|pto)\b/g, "$1 preto"],
  [/\b(azeitona|azeiton) (pt|pto)\b/g, "azeitona preta"],
  [/\b(feijao|feij) (car|carioq)\b/g, "$1 carioca"],
  [/\bcha de (dentro|fora)\b/g, "chã de $1"],
  [/\bpao (fr|franc|frances)\b/g, "pão francês"],
  [/\bcarne mo\b/g, "carne moída"],
  [/\bcafe sol\b/g, "café solúvel"],
  [/\b(ext|extr) (?=tom)/g, "extrato "],
  [/\b(far|farinha) mand\b/g, "farinha mandioca"],
  [/\bfar (?=trigo|mandioca|rosca|milho|lactea|tapioca|aveia|arroz)/g, "farinha "],
  [/\besp (?=aco|multiuso|limp|dupla|banho|louca)/g, "esponja "],
  [/\blimp (?=mult|vidros?|perf|geral|pesada)/g, "limpador "],
  [/\blimpador mult\b/g, "limpador multiuso"],
  [/\blav (?=roupas?|loucas?)/g, "lava "],
  [/\balc (?=gel|liq|etilico|\d)/g, "álcool "],
  [/\bp (?=pentear|assar|barbear|caes|gatos|churrasco|bolo|cabelos?|roupas?)/g, "para "],
  [/\brefr (?=po|tang|clight|mid|fresh|frisco)/g, "refresco "],
  [/^(refr|refri|refrig)\b/g, "refrigerante"],
  [/^temp\b/g, "tempero"],
  [/\bmolho soja\b/g, "molho de soja"],
  [/\boleo (?!de soja\b)(.*)\bsoja\b/g, "óleo de soja $1"],
  [/\ba bolonhesa\b/g, "bolonhesa"],
  [/^po\b|\bpo(?= (de|para)\b)/g, "pó"],
  [/\bs g\b/g, "sem gás"],
  [/\b(s|sem) lact?\b/g, "sem lactose"],
  [/\bs (?=(acucar|sal|gas|lactose|osso|pele|gluten|casca|alcool|sementes?|caroco|perfume|gordura|corante|cafeina|espinha|abas|sabor)\b)/g, "sem "],
  [/\bc creme\b/g, "com creme"],
  [/\bc s$/g, "com sal"],
  // "Gasolina C" and "vitamina C" are names, not "com".
  [/(?<!\b(?:vitamina|vit|gasolina|gas|tipo|classe|grupo) )\bc (?=[a-z])/g, "com "],
  [/\bh dog\b/g, "hot dog"],
  [/\bt1\b/g, "tipo 1"],
  [/\bt2\b/g, "tipo 2"],
  [/^ref\b/g, "refrigerante"],
  [/^ch(?= |$)/g, "chocolate"]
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
  trad: "tradicional", vd: "verde",

  abac: "abacaxi", abacax: "abacaxi", abacat: "abacate", absorv: "absorvente", acem: "acém", achoc: "achocolatado", achocol: "achocolatado",
  achocolat: "achocolatado", acuc: "açúcar", adoc: "adoçante", adocante: "adoçante", adult: "adulto", aer: "aerossol", aeros: "aerossol",
  alcat: "alcatra", algod: "algodão", alim: "alimento", alum: "alumínio", alvej: "alvejante", amacian: "amaciante", amend: "amendoim",
  antibac: "antibacteriano", anticasp: "anticaspa", antitransp: "antitranspirante", apres: "apresuntado", azeiton: "azeitona",
  bacal: "bacalhau", banan: "banana", barb: "barbear", batat: "batata", baun: "baunilha", bauni: "baunilha", berinj: "berinjela",
  beterr: "beterraba", blanq: "blanquet", bov: "bovino", brocol: "brócolis",
  calab: "calabresa", calabr: "calabresa", camar: "camarão", camom: "camomila", cappuc: "cappuccino", capuc: "cappuccino", caram: "caramelo",
  carioq: "carioca", catup: "catupiry", cenour: "cenoura", cerej: "cereja", cerv: "cerveja", ched: "cheddar", chicl: "chiclete",
  chocol: "chocolate", churr: "churrasco", cob: "cobertura", colon: "colônia", condic: "condicionador", costel: "costela", coxin: "coxinha",
  cremos: "cremoso", crist: "cristal",
  def: "defumado", deo: "desodorante", descasc: "descascado", desengord: "desengordurante", desf: "desfiado", desinf: "desinfetante",
  desn: "desnatado", desod: "desodorante", desodor: "desodorante", deterg: "detergente",
  empan: "empanado", energ: "energético", ervil: "ervilha", escov: "escova", espag: "espaguete", espin: "espinafre", espon: "esponja",
  farin: "farinha", fat: "fatiado", feij: "feijão", ferm: "fermento", filh: "filhote", frald: "fralda", fraldin: "fraldinha",
  framb: "framboesa", frang: "frango",
  gde: "grande", gelat: "gelatina", gengib: "gengibre", geriat: "geriátrica", gfa: "garrafa", gorg: "gorgonzola", grel: "grelhado",
  hidrat: "hidratante", hortel: "hortelã", inset: "inseticida", inseti: "inseticida", inst: "instantâneo", iogur: "iogurte", isot: "isotônico",
  ketch: "ketchup", lagart: "lagarto", lasan: "lasanha", lenc: "lenço", liq: "líquido", lta: "lata",
  macar: "macarrão", maion: "maionese", mamad: "mamadeira", maminh: "maminha", mandioq: "mandioquinha", mant: "manteiga", marac: "maracujá",
  margar: "margarina", marg: "margarina", melanc: "melancia", merl: "merluza", mexer: "mexerica", milh: "milho", miner: "mineral", moid: "moído",
  molh: "molho", morang: "morango", mort: "mortadela", mortad: "mortadela", most: "mostarda", mozarela: "mussarela", mucar: "mussarela",
  mucarela: "mussarela", multiu: "multiuso", musc: "músculo", muss: "mussarela", mussa: "mussarela", mussar: "mussarela", muzzarela: "mussarela",
  nect: "néctar", org: "orgânico", orig: "original",
  papin: "papinha", paraf: "parafuso", parb: "parboilizado", parbo: "parboilizado", parboil: "parboilizado", patin: "patinho", peit: "peito",
  peq: "pequeno", pess: "pêssego", petisc: "petisco", pican: "picanha", pipoc: "pipoca", pirul: "pirulito", polv: "polvilho", prem: "premium",
  prov: "provolone", pud: "pudim", queij: "queijo",
  rac: "ração", ral: "ralado", rech: "recheado", refin: "refinado", refres: "refresco", refri: "refrigerante", refrig: "refrigerante",
  repol: "repolho", requeij: "requeijão", resf: "resfriado", ricot: "ricota", rosq: "rosquinha",
  sabon: "sabonete", salam: "salame", salsich: "salsicha", sard: "sardinha", semidesn: "semidesnatado", shamp: "shampoo", sobrem: "sobremesa",
  sort: "sortido", sorv: "sorvete", suav: "suave", suin: "suíno",
  tabl: "tablete", tanger: "tangerina", tapioc: "tapioca", tilap: "tilápia", tomat: "tomate", torr: "torrado", tosc: "toscana", touc: "toucinho",
  umed: "umedecido", vass: "vassoura", veget: "vegetal", vinag: "vinagre", waf: "wafer",

  acafrao: "açafrão", acai: "açaí", aco: "aço", agriao: "agrião", alcool: "álcool", algodao: "algodão", almondega: "almôndega",
  aluminio: "alumínio", amendoa: "amêndoa", amendoas: "amêndoas", balsamico: "balsâmico", bastao: "bastão", bebe: "bebê", biologico: "biológico",
  brocolis: "brócolis", bufala: "búfala", cachaca: "cachaça", caes: "cães", cafeina: "cafeína", caja: "cajá", calcio: "cálcio", camarao: "camarão",
  cao: "cão", capsula: "cápsula", capsulas: "cápsulas", cha: "chá", chao: "chão", colonia: "colônia", coloracao: "coloração", coracao: "coração",
  cupuacu: "cupuaçu", descartavel: "descartável", energetico: "energético", figado: "fígado", flexiveis: "flexíveis", formula: "fórmula",
  fosforo: "fósforo", frances: "francês", fuba: "fubá", gas: "gás", grao: "grão", graos: "grãos", guarana: "guaraná", higienica: "higiênica",
  higienico: "higiênico", hortela: "hortelã", instantaneo: "instantâneo", intima: "íntima", intimo: "íntimo", isotonico: "isotônico", jilo: "jiló",
  lactea: "láctea", lacteo: "lácteo", lamen: "lámen", lamina: "lâmina", lampada: "lâmpada", lapis: "lápis", lenco: "lenço", lencos: "lenços",
  linguica: "linguiça", liquida: "líquida", liquido: "líquido", louca: "louça", loucas: "louças", macarrao: "macarrão", mamao: "mamão",
  melao: "melão", mocoto: "mocotó", moida: "moída", moido: "moído", moveis: "móveis", musculo: "músculo", nectar: "néctar", organica: "orgânica",
  organico: "orgânico", pacoca: "paçoca", paes: "pães", parmesao: "parmesão", pate: "patê", pessego: "pêssego", picole: "picolé", porcao: "porção",
  pure: "purê", racao: "ração", requeijao: "requeijão", rucula: "rúcula", sabao: "sabão", salmao: "salmão", sanduiche: "sanduíche",
  sanitaria: "sanitária", soluvel: "solúvel", suina: "suína", suino: "suíno", tenis: "tênis", tilapia: "tilápia", tonica: "tônica", umido: "úmido"
};

// An abbreviated adjective follows the gender of the item, which the first word says.
const ADJECTIVES = new Set([
  "bco", "bov", "cong", "def", "descasc", "desf", "desid", "desn", "empan", "fat", "grel", "liq", "moid", "org", "peq", "ral", "rech", "refin",
  "resf", "suin", "torr", "umed"
]);

const FEMININE = new Set([
  "abobora", "abobrinha", "agua", "alcatra", "alface", "almondega", "ameixa", "asa", "aveia", "azeitona", "banana", "batata", "bebida", "berinjela",
  "bisteca", "bolacha", "calabresa", "carne", "castanha", "cebola", "cenoura", "cerveja", "costela", "costelinha", "couve", "coxa", "coxinha",
  "ervilha", "esponja", "farinha", "fralda", "fraldinha", "geleia", "goiaba", "granola", "laranja", "lasanha", "lingua", "linguica", "maca",
  "maminha", "mandioca", "manga", "manteiga", "margarina", "massa", "melancia", "merluza", "moela", "mortadela", "mussarela", "paleta", "palheta",
  "pera", "pescada", "picanha", "pimenta", "pipoca", "pizza", "polpa", "ricota", "salada", "salsicha", "sardinha", "sobrecoxa", "sopa", "tapioca",
  "tilapia", "toalha", "toalhas", "torrada", "torta", "uva", "vagem"
]);

const FRUITS = "abacaxi acerola caju goiaba laranja limao maca manga maracuja morango pessego tangerina uva";

// The word a store leaves out between two others, only for pairs that have one reading.
const LINKS = Object.entries({
  de: {
    agua: "coco", amido: "milho", aparelho: "barbear", asa: "frango", azeite: "oliva dende", bebida: "soja arroz aveia amendoas",
    biscoito: "polvilho arroz aveia leite", bolo: "chocolate cenoura laranja fuba milho coco limao banana", calda: "chocolate morango caramelo",
    caldo: "galinha carne legumes costela bacon frango", carne: "sol porco", castanha: "caju", cha: "camomila hortela boldo hibisco",
    coracao: "frango", costela: "porco", coxa: "frango", creme: "avela cebola ricota milho barbear", doce: "leite goiaba abobora banana amendoim",
    escova: "dente dentes cabelo", espuma: "barbear", esponja: "aco", extrato: "tomate", farelo: "aveia trigo", farinha: "trigo mandioca rosca milho arroz aveia tapioca",
    feijao: "corda", file: "peito frango peixe tilapia merluza pescada salmao", flocos: "milho arroz aveia", gel: "barbear",
    gelatina: `${FRUITS} framboesa cereja`, geleia: `${FRUITS} damasco amora pimenta`, grao: "bico", iogurte: "morango coco pessego ameixa",
    leite: "coco cabra soja aveia amendoas", lombo: "porco", moela: "frango", molho: "tomate pimenta alho mostarda", nectar: FRUITS,
    oleo: "girassol milho canola coco algodao", pano: "chao prato pia", pao: "forma queijo alho mel leite batata hamburguer cachorro hot milho centeio",
    pasta: "amendoim dente alho", peito: "frango peru", pernil: "porco", pizza: "calabresa mussarela frango presunto", polpa: "tomate fruta acerola maracuja goiaba",
    pure: "batata tomate", queijo: "cabra bufala", refresco: FRUITS, sabao: "coco", sobrecoxa: "frango", sorvete: "creme chocolate morango flocos baunilha",
    suco: `${FRUITS} tomate`, torta: "frango limao morango palmito", vinagre: "maca alcool vinho arroz", xarope: "guarana groselha milho"
  },
  em: {
    abacaxi: "calda", achocolatado: "po", adocante: "po", atum: "oleo pedacos", aveia: "flocos", cacau: "po", cafe: "po graos grao capsula capsulas",
    canela: "pau po", chocolate: "po barra", detergente: "po", ervilha: "conserva", fermento: "po", figo: "calda", gelatina: "po", leite: "po",
    milho: "conserva", palmito: "conserva", pepino: "conserva", pessego: "calda", pimenta: "po conserva", refresco: "po", sabao: "po barra pedra",
    sabonete: "barra", sardinha: "oleo", suco: "po", tempero: "po"
  },
  do: { castanha: "para", pimenta: "reino", queijo: "reino" },
  para: { biscoito: "caes", racao: "caes gatos cao gato", shampoo: "caes" }
}).map(([link, heads]) => [link, Object.fromEntries(Object.entries(heads).map(([head, words]) => [head, words.split(" ")]))]);

const linkOf = (word, next) => LINKS.find(([, heads]) => Object.hasOwn(heads, word) && heads[word].includes(next))?.[0];

// A brand here leaves the name, so the same product of two brands is one product.
const BRANDS = [
  "adria", "aji no moto", "alegra", "ariel", "assolan", "aurora", "auro", "aur", "bauducco", "benassi", "bic", "cailler", "camil", "castelo", "cepera", "cibal",
  "comfort", "cooper", "crystal", "dove", "dr oetker", "oetk", "fantastico", "flor de ype", "frigol", "guaranita", "hellmanns", "italac", "itambe", "jussara", "lacta",
  "lactopar", "levissi", "liza", "neugebauer", "norte", "pamplona", "pamp", "panco", "panut", "passatempo", "piracanjuba", "pocos caldas", "pomarola",
  "power life", "pratica", "predilecta", "sacciali", "sadia", "sad", "sakura", "santa isabel", "santo goumert", "scala", "scott duramax", "seara", "sea",
  "serra", "taruma", "tay", "triangulo", "vigor", "vig", "watanabe", "yoki", "ype"
];

// A brand here stays in the name, written as the brand writes it. No punctuation, so a name still reads the same after plain().
const SHOWN = [
  "Activia", "Ajax", "Antarctica", "Aptamil", "Arisco", "Barilla", "Batavo", "Baygon", "Becel", "Betânia", "Bombril", "Bono", "Bozzano", "Brahma",
  "Budweiser", "Cheetos", "Cif", "Clight", "Closeup", "Coca Cola", "Colgate", "Danone", "Del Valle", "Dog Chow", "Dolly", "Dona Benta", "Doriana",
  "Doritos", "Downy", "Duracell", "Elege", "Elma Chips", "Elseve", "Energizer", "Fandangos", "Fanta", "Fleischmann", "Friboi", "Friskies", "Fugini",
  "Galo", "Garnier", "Gillette", "Glade", "Halls", "Heineken", "Heinz", "Hemmer", "Huggies", "Intimus", "Itaipava", "Kicaldo", "Kit Kat", "Kitano",
  "Knorr", "Kuat", "Limpol", "Listerine", "Mabel", "Mach3", "Mãe Terra", "Maggi", "Maguary", "Maizena", "Marilan", "Melitta", "Mentos", "Mili",
  "Minuano", "Moça", "Mon Bijou", "Mucilon", "Negresco", "Nescafé", "Nescau", "Nestlé", "Neve", "Ninho", "Nissin", "Nivea", "Nutella", "Omo",
  "Oral B", "Oreo", "Palmolive", "Pampers", "Pantene", "Parmalat", "Pedigree", "Pepsi", "Perdigão", "Perfex", "Personal", "Pilão", "Pinho Sol",
  "Piraquê", "Polenghi", "Prestobarba", "Primor", "Pringles", "Protex", "Pullman", "Purina", "Qualy", "Quero", "Raid", "Rayovac", "Red Bull",
  "Rexona", "Ruffles", "Santa Amália", "Sazón", "Sbp", "Schweppes", "Scotch Brite", "Seda", "Sempre Livre", "Seven Boys", "Skol", "Soya", "Sprite",
  "Swift", "Tang", "Tio João", "Tirolez", "Tixan", "Toddy", "Trakinas", "Três Corações", "Trident", "União", "Urbano", "Vanish", "Veja", "Venus",
  "Visconti", "Vitarella", "Whiskas", "Wickbold", "Yakult"
];

const NOISE = new Set(["bdj", "cx", "fd", "flv", "kg", "lt", "pai", "pc", "pct", "pcte", "pet", "sac", "sache", "tp", "un", "und", "unid"]);
const BASE = { kg: ["g", 1000], g: ["g", 1], gr: ["g", 1], l: ["ml", 1000], lt: ["ml", 1000], ml: ["ml", 1], un: ["un", 1], fls: ["un", 1] };
const SIZE = /(?:(\d+) ?x ?)?(\d+(?:,\d+)?) ?(kg|gr|g|ml|lt|l|un|fls)\b/g;
// The length of a roll says nothing the stock counts.
const LENGTH = /\b\d+(,\d+)? ?(mts?|metros)\b|\b\d{2,} ?m\b/g;

export const plain = (text) => text.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");

const SPELLING = Object.fromEntries(SHOWN.map((brand) => [plain(brand), brand]));
const SHOWN_WORDS = new RegExp(`\\b(${SHOWN.map(plain).sort((a, b) => b.length - a.length).join("|")})\\b`, "g");

function toSize([, packs = "1", number, label]) {
  const [unit, factor] = BASE[label];
  // Stores print 1.26 kg as "1,260G".
  const scale = label === "g" && /^\d,\d{3}$/.test(number) ? 1000 : factor;
  return { amount: Math.round(Number(packs) * Number(number.replace(",", ".")) * scale * 100) / 100, unit };
}

export function cleanName(raw) {
  let text = plain(raw).replace(/\d+ ?x ?\d+(,\d+)? ?cm\b/g, " ").replace(/\blv\d+pg\d+\b/g, " ").replace(LENGTH, " ");
  const sizes = [...text.matchAll(SIZE)].map(toSize);
  const size = sizes.find(({ unit }) => unit !== "un") ?? sizes[0] ?? null;

  text = ` ${text.replace(SIZE, " ").replace(/[^a-z0-9,]+/g, " ")} `;
  const [brand] = BRANDS.filter((name) => text.includes(` ${name} `)).sort((a, b) => text.indexOf(` ${a} `) - text.indexOf(` ${b} `));
  if (brand) text = text.replace(` ${brand} `, " ");
  text = text.replace(/\s+/g, " ").trim();

  for (const [pattern, words] of PHRASES) text = text.replace(pattern, words);
  const short = text.replace(SHOWN_WORDS, (brand) => SPELLING[brand]).split(/\s+/).filter((word) => word && !NOISE.has(word));
  const feminine = FEMININE.has(plain(WORDS[short[0]] ?? short[0] ?? ""));
  const words = short.map((word) => (feminine && ADJECTIVES.has(word) ? WORDS[word].replace(/o$/, "a") : WORDS[word] ?? word));
  const name = words.flatMap((word, i) => [word, linkOf(plain(word), plain(words[i + 1] ?? ""))].filter(Boolean)).join(" ").replace(/ em po\b/g, " em pó").replace(/ do para\b/g, " do pará");
  return { name: name.charAt(0).toUpperCase() + name.slice(1), size };
}

const hasBrand = (text) => BRANDS.some((brand) => ` ${plain(text)} `.includes(` ${brand} `));

const cleaned = new Map();
function cleanedOnce(text) {
  if (!cleaned.has(text)) cleaned.set(text, cleanName(text).name);
  return cleaned.get(text);
}

// The app never wrote a brand, a size or a second capital in a name it took from a note, so a name with one was typed.
const isTyped = (name) => hasBrand(name) || name.slice(1) !== name.slice(1).toLowerCase() || plain(name).search(SIZE) >= 0;

// The name a product gets when the words it was read from are better known now. Null when a person wrote it or nothing changes.
export function betterName(name, rawsOf) {
  if (isTyped(name)) return null;
  const better = cleanedOnce(name);
  return better !== name && rawsOf().some((raw) => raw === raw.toUpperCase() && cleanedOnce(raw) === better) ? better : null;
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

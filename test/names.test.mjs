import assert from "node:assert/strict";
import { test } from "node:test";
import { advertName, cleanName, stockAmount } from "../src/names.js";
import { guessCategory } from "../src/categories.js";

const g = (amount) => ({ amount, unit: "g" });
const ml = (amount) => ({ amount, unit: "ml" });
const un = (amount) => ({ amount, unit: "un" });

// Receipt texts as stores print them, by the category each one belongs to.
const CORPUS = {
  Mercado: [
    "ARROZ CARRETEIRO 5KG", "FEIJAO PRETO 1KG", "AGUA MINERAL COM GAS 1,5L", "AGUA C GAS CRYSTAL 500ML", "OLEO DE SOJA LIZA 900ML",
    "OLEO LIZA 900ML SOJA", "QUEIJO MEIA CURA KG", "QJ MINAS MEIA CURA 500G", "BANANA PRATA KG", "MANGA PALMER KG", "MANGA TOMMY KG",
    "CALDA DE MORANGO 300G", "CALDA CHOC 300G", "FARINHA DE TRIGO 1KG", "FARINHA MANDIOCA 500G", "RACAO HUMANA 250G", "CANELA EM PO 30G",
    "CANELA PAU 20G", "PIPOCA YOKI CINEMA 100G", "PIPOCA MICRO CINEMA 100G", "LINGUA DE GATO 85G", "VINHO GATO NEGRO 750ML",
    "PAO CACHORRO QUENTE 500G", "PALHETA SUINA KG", "GUARANA ANTARCTICA 2L", "XAROPE DE GUARANA 900ML", "XAROPE GROSELHA 900ML",
    "ALGODAO DOCE 40G", "PIZZA MEIA CALABRESA", "PASTEL MEIA LUA KG", "LEITE INTEG 1L", "LTE DESN ITALAC 1L", "CAFE 500G",
    "CAFE CAPSULA 10UN", "ACUCAR REFINADO 1KG", "SAL GROSSO 1KG", "MACARRAO ESPAGUETE 500G", "MOLHO TOMATE 340G", "EXTRATO TOM 340G",
    "IOG VIGOR MOR 1,260G", "REQ CREMOSO 200G", "MANTEIGA C SAL 200G", "PRESUNTO COZIDO KG", "MUSSARELA FATIADA KG", "LING TOSCANA KG",
    "CAR BISTEC SUINA KG", "COXIN ASA 800G", "FILE PEITO FGO KG", "CARNE MOIDA KG", "OVOS BRANCOS 12UN", "FLV CEBOLA ROXA KG",
    "FLV TOMATE ITALIANO KG", "BATATA LAVADA KG", "CENOURA KG", "MACA GALA KG", "LARANJA PERA KG", "LIMAO TAHITI KG", "ALHO A GRANEL KG",
    "SUCO UVA INTEGRAL 1L", "CERVEJA PILSEN 350ML", "AZEITE EXTRA VIRGEM 500ML", "VINAGRE DE MACA 750ML", "GOIABADA 300G",
    "AVEIA FLOCOS 200G", "GRANOLA 800G", "ADOCANTE LIQUIDO 100ML", "SARDINHA OLEO 125G", "ATUM RALADO 170G", "MILHO VERDE 170G",
    "FERMENTO BIOLOGICO 10G", "GELATINA MORANGO 20G", "MAIONESE 500G", "CATCHUP 397G", "PEPINO CONSERVA 300G", "GAS DE COZINHA 13KG"
  ],
  "Comidas e lanches": ["BISC RECHEADO CHOC 130G", "BOMBOM SORTIDO 250G", "CH LACTA AO LEITE 90G", "REF COCA COLA 2L", "SALGADINHO MILHO 100G", "SORVETE NAPOLITANO 2L"],
  Limpeza: ["DETERGENTE YPE 500ML", "SABAO EM PO 1,6KG", "AMAC COMFORT 900ML", "AGUA SANITARIA 1L", "PANO DE CHAO", "LA ACO ASSOLAN 8UN"],
  Higiene: [
    "PAP HIG 12UN", "SAB DOVE 90G", "CREME DENTAL 90G", "SHAMPOO 350ML", "APARELHO BIC COMFORT 3", "FRALDA CALCA XG 30UN",
    "LAPIS DE OLHO PRETO", "TENIS PE BARUEL PO 100G", "DESODORANTE TENIS PE 150ML", "ABSORVENTE C ABAS 8UN"
  ],
  Casa: ["LAMPADA LED 9W", "PILHA ALCALINA AA 4UN", "VELA ANIVERSARIO", "GUARD PAPEL 50UN", "JOGO DE CAMA CASAL", "JOGO DE PANELAS 5PC", "JOGO AMERICANO 4PC"],
  Saúde: [
    "DIPIRONA 500MG 10CPR", "DIPIRONA SOD 1G 10 CP", "PARACETAMOL 750MG 20CPR", "IBUPROFENO 600MG 10 CP REV", "LOSARTANA POT 50MG 30CPR REV",
    "OMEPRAZOL 20MG 28CAPS", "SINVASTATINA 20MG COM 30", "ANLODIPINO 5MG C/30", "HIDROCLOROT 25 MG COM 30", "NEOSALDINA 30DRG",
    "DORFLEX 36CPR", "CURATIVO BAND AID 40UN", "ESPARADRAPO 10X4,5", "SORO FISIOLOGICO 500ML", "TERMOMETRO DIGITAL", "BUSCOPAN COMPOSTO 20CP REV",
    "AMOXICILINA 500MG 21CAPS", "LORATADINA XPE 100ML", "POMADA NEBACETIN 15G", "AGUA OXIGENADA 10VOL 100ML"
  ],
  Transporte: [
    "GASOLINA COMUM", "GASOLINA C COMUM", "GASOLINA ADITIVADA", "GAS COMUM", "GAS C COMUM", "ETANOL HIDRATADO COMUM", "ETANOL",
    "DIESEL S10", "OLEO DIESEL B S10", "GNV", "OLEO MOTOR 5W30 1L", "OLEO LUBRIF 15W40 1L", "ESTACIONAMENTO 2H", "PEDAGIO",
    "ADITIVO RADIADOR 1L", "ARLA 32 20L", "FLUIDO DE FREIO DOT4", "VELA DE IGNICAO"
  ],
  Educação: [
    "CADERNO UNIV 10MAT 160FLS", "CAD UNIV 1MAT", "LAPIS PRETO N2", "LAPIS DE COR 12 CORES", "CANETA ESF AZUL BIC", "LAPISEIRA 0,7",
    "MOCHILA ESCOLAR", "LIVRO DE RECEITAS", "LIVRO PORTUGUES 5 ANO", "APONTADOR C DEPOSITO", "MARCA TEXTO AMARELO", "REGUA 30CM",
    "COLA BASTAO 20G", "PAPEL SULFITE A4 500FLS", "GIZ DE CERA 12UN", "ESTOJO ESCOLAR"
  ],
  Lazer: ["INGRESSO CINEMA 2D", "INGRESSO INTEIRA", "BRINQUEDO CARRINHO", "JOGO UNO", "QUEBRA CABECA 500PC", "BARALHO PLASTICO", "BONECA BEBE", "LEGO CLASSIC", "BOLA FUTEBOL N5", "URSO PELUCIA"],
  Roupas: [
    "CAMISETA MASC M", "CAMISA SOCIAL ML", "CAMISETA MANGA LONGA", "CALCA JEANS FEM 40", "CUECA BOXER 3PC", "CALCINHA ALGODAO", "MEIA SOQUETE 3PAR",
    "MEIA CANO ALTO", "KIT MEIAS 3 PARES", "SAPATO SOCIAL 41", "TENIS CORRIDA 39", "SANDALIA FEM", "CHINELO HAVAIANAS 39/40", "BERMUDA TACTEL",
    "BLUSA MOLETOM", "VESTIDO INF", "BOTA FEM CANO CURTO"
  ],
  Pets: [
    "RACAO PEDIGREE CARNE 1KG", "RAC WHISKAS PEIXE 900G", "RACAO CAES ADULTOS 10KG", "AREIA HIGIENICA 4KG", "AREIA SANITARIA GATOS 4KG",
    "PETISCO CAO BIFINHO 60G", "ANTIPULGAS 10 A 25KG", "BISCOITO CAES 500G", "SHAMPOO CAES 500ML", "TAPETE HIGIENICO PET 30UN",
    "SACHE GATOS FRANGO 85G", "COLEIRA M"
  ]
};

test("puts each receipt text in its category and keeps food in food", () => {
  for (const [category, texts] of Object.entries(CORPUS)) {
    for (const raw of texts) assert.equal(guessCategory(cleanName(raw).name), category, raw);
  }
});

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

const SPELLED_OUT = [
  ["BISC RECH TRAKINAS 126G", "Biscoito recheado Trakinas"],
  ["QJO MUSS FAT KG", "Queijo mussarela fatiado"],
  ["MUSS FAT KG", "Mussarela fatiada"],
  ["QUEIJO MUSSARELA FATIADO KG", "Queijo mussarela fatiado"],
  ["QJO PTO FAT KG", "Queijo prato fatiado"],
  ["DESOD REXONA AER 150ML", "Desodorante Rexona aerossol"],
  ["REFRIG COCA COLA 2L", "Refrigerante Coca Cola"],
  ["REFR FANTA LARANJA 2L", "Refrigerante Fanta laranja"],
  ["REFRIGERANTE PEPSI ZERO CAFEINA 2L", "Refrigerante Pepsi zero cafeína"],
  ["REFR PO TANG UVA 25G", "Refresco em pó Tang uva"],
  ["ACHOC PO NESCAU 370G", "Achocolatado em pó Nescau"],
  ["PAO FORMA INTEG 500G", "Pão de forma integral"],
  ["PAO PULLMAN ARTESANO NA CHAPA 500G", "Pão Pullman artesano na chapa"],
  ["PAO DE QUEIJO 400G", "Pão de queijo"],
  ["PAO QUEIJO CONG 1KG", "Pão de queijo congelado"],
  ["PAO FRANCES KG", "Pão francês"],
  ["PEITO FRANGO CONG KG", "Peito de frango congelado"],
  ["FILE PEITO FGO C PELE KG", "Filé de peito de frango com pele"],
  ["COXA SOBRECOXA S OSSO KG", "Coxa e sobrecoxa sem osso"],
  ["FILE TILAP CONG 800G", "Filé de tilápia congelado"],
  ["MORT DEF FAT KG", "Mortadela defumada fatiada"],
  ["PRES COZ FAT SADIA KG", "Presunto cozido fatiado"],
  ["CARNE BOV MOIDA KG", "Carne bovina moída"],
  ["FIGADO BOV KG", "Fígado bovino"],
  ["COSTEL SUIN CONG KG", "Costela suína congelada"],
  ["LING TOSC RESF KG", "Linguiça toscana resfriada"],
  ["CHA DE DENTRO KG", "Chã de dentro"],
  ["HAMB BOV 672G", "Hambúrguer bovino"],
  ["PIZZA CALAB CONG 460G", "Pizza de calabresa congelada"],
  ["BATATA CONG 1KG", "Batata congelada"],
  ["SORV CREME 2L", "Sorvete de creme"],
  ["SABAO EM PO OMO 1,6KG", "Sabão em pó Omo"],
  ["SAB PO TIXAN 800G", "Sabão em pó Tixan"],
  ["LAV ROUPAS LIQ OMO 3L", "Lava roupas líquido Omo"],
  ["DET LIMPOL NEUTRO 500ML", "Detergente Limpol neutro"],
  ["AMAC DOWNY CONC 500ML", "Amaciante Downy concentrado"],
  ["DESINF PINHO SOL 1L", "Desinfetante Pinho Sol"],
  ["LIMP MULT VEJA 500ML", "Limpador multiuso Veja"],
  ["AGUA SANIT 2L", "Água sanitária"],
  ["ESP ACO BOMBRIL 8UN", "Esponja de aço Bombril"],
  ["ALC GEL 70 500G", "Álcool gel 70"],
  ["SACO LIXO 30UN", "Saco de lixo"],
  ["PAP TOALHA 2UN", "Papel toalha"],
  ["PAP ALUM ROLO", "Papel alumínio rolo"],
  ["PAPEL HIG MILI 30MT 12UN", "Papel higiênico Mili"],
  ["AP PRESTOBARBA 2UN", "Aparelho Prestobarba"],
  ["ESPUMA BARB BOZZANO 190G", "Espuma de barbear Bozzano"],
  ["SH PANTENE LISO 400ML", "Shampoo Pantene liso"],
  ["COND SEDA CACHOS 325ML", "Condicionador Seda cachos"],
  ["CR PENT ELSEVE 250ML", "Creme para pentear Elseve"],
  ["CR DENT COLGATE 90G", "Creme dental Colgate"],
  ["ENX BUCAL LISTERINE 500ML", "Enxaguante bucal Listerine"],
  ["SABONETE PALMOLIVE LIQ 250ML", "Sabonete Palmolive líquido"],
  ["PROT SOLAR NIVEA FPS50 200ML", "Protetor solar Nivea fps50"],
  ["ABS INTIMUS C ABAS 8UN", "Absorvente Intimus com abas"],
  ["FR PAMPERS XG 30UN", "Fralda Pampers xg"],
  ["FRALD DESC HUGGIES M 40UN", "Fralda descartável Huggies m"],
  ["LENCO UMED HUGGIES 48UN", "Lenço umedecido Huggies"],
  ["TOALHA UMED BEBE 50UN", "Toalha umedecida bebê"],
  ["ARROZ TIO JOAO PARB 5KG", "Arroz Tio João parboilizado"],
  ["ARROZ CAMIL T1 5KG", "Arroz tipo 1"],
  ["FEIJ CARIOQ KICALDO 1KG", "Feijão carioca Kicaldo"],
  ["FEIJAO PTO 1KG", "Feijão preto"],
  ["MACARRAO PARAFUSO 500G", "Macarrão parafuso"],
  ["MAC ESPAG BARILLA 500G", "Macarrão espaguete Barilla"],
  ["MAC INST NISSIN GALINHA 85G", "Macarrão instantâneo Nissin galinha"],
  ["MAC GALA KG", "Maçã gala"],
  ["FAR TRIGO DONA BENTA 1KG", "Farinha de trigo Dona Benta"],
  ["FAR MAND 500G", "Farinha de mandioca"],
  ["EXTR TOM 340G", "Extrato de tomate"],
  ["MOLHO TOM HEINZ 340G", "Molho de tomate Heinz"],
  ["MAION HEMMER 500G", "Maionese Hemmer"],
  ["OLEO GIRASSOL 900ML", "Óleo de girassol"],
  ["AZEITE OLIVA EXTRA VIRGEM 500ML", "Azeite de oliva extra virgem"],
  ["SAL REF 1KG", "Sal refinado"],
  ["ACUC REFIN UNIAO 1KG", "Açúcar refinado União"],
  ["TEMP SAZON CARNE 60G", "Tempero Sazón carne"],
  ["CANELA PO 30G", "Canela em pó"],
  ["AMENDOIM TORRADO C SAL 200G", "Amendoim torrado com sal"],
  ["LEITE NINHO NESTLE EDGE INTEGRAL 1L", "Leite Ninho Nestlé integral"],
  ["LEITE PO INTEG 400G", "Leite em pó integral"],
  ["L COND MOCA 395G", "Leite condensado Moça"],
  ["IOG NAT DESN 170G", "Iogurte natural desnatado"],
  ["BEB LACT MOR 900G", "Bebida láctea morango"],
  ["MARG QUALY C SAL 500G", "Margarina Qualy com sal"],
  ["MANT S SAL 200G", "Manteiga sem sal"],
  ["REQUEIJ CREMOS 200G", "Requeijão cremoso"],
  ["SUCO UVA INTEG 1L", "Suco de uva integral"],
  ["NECT DEL VALLE PESS 1L", "Néctar Del Valle pêssego"],
  ["AGUA MIN S GAS 500ML", "Água mineral sem gás"],
  ["AGUA COCO 1L", "Água de coco"],
  ["CERV HEINEKEN LTA 350ML", "Cerveja Heineken lata"],
  ["CAFE PILAO TORR MOIDO 500G", "Café Pilão torrado moído"],
  ["CAFE SOL NESCAFE 100G", "Café solúvel Nescafé"],
  ["CHA CAMOM 10UN", "Chá de camomila"],
  ["RAC PEDIGREE ADULT 10KG", "Ração Pedigree adulto"],
  ["RAC GATOS FILH 1KG", "Ração para gatos filhote"],
  ["CASTANHA PARA 150G", "Castanha do pará"],
  ["OLEO DE SOJA LIZA 900ML", "Óleo de soja"],
  ["LASANHA A BOLONHESA 600G", "Lasanha à bolonhesa"],
  ["PO PARA SORVETE 100G", "Pó para sorvete"]
];

test("spells out what a store abbreviates, with the brand as the brand writes it", () => {
  for (const [raw, name] of SPELLED_OUT) assert.equal(cleanName(raw).name, name, raw);
});

test("a name already clean stays as it is, so a saved product still matches its note", () => {
  for (const [, name] of SPELLED_OUT) assert.equal(cleanName(name).name, name);
});

test("an abbreviation with more than one reading stays as the store wrote it", () => {
  const kept = [
    ["CR NIVEA LATA 56G", "Cr Nivea lata"], ["FR MORANGO KG", "Fr morango"], ["PT ALHO 200G", "Pt alho"], ["ESP ITALIA 500G", "Esp italia"],
    ["GASOLINA C COMUM", "Gasolina c comum"], ["SUPLEMENTO VITAMINA C 30CAPS", "Suplemento vitamina c 30caps"], ["MAC CASEIRO 500G", "Mac caseiro"]
  ];
  for (const [raw, name] of kept) assert.equal(cleanName(raw).name, name, raw);
});

test("the length of a roll leaves the name and is not a stock size", () => {
  assert.deepEqual(cleanName("PAPEL HIG MILI 30MT 12UN"), { name: "Papel higiênico Mili", size: un(12) });
  assert.deepEqual(cleanName("PAP HIG FL DUPLA 20M"), { name: "Papel higiênico fl dupla", size: null });
  assert.deepEqual(stockAmount({ quantity: 2, unit: "UN" }, cleanName("PAPEL HIG 20MT").size), un(2));
});

test("toilet paper and razors are hygiene, however the store cut the words", () => {
  const texts = ["PAPEL HIG MILI 30MT", "AP GILLETTE MACH3 2UN", "ESPUMA BARB 190G", "ENX BUCAL 500ML", "LENCO UMED 48UN"];
  for (const raw of texts) assert.equal(guessCategory(cleanName(raw).name), "Higiene", raw);
  assert.equal(guessCategory("Papel hig mili 20mt"), "Higiene");
  assert.equal(guessCategory(cleanName("BOLACHA RECH 130G").name), "Comidas e lanches");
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

import { addDays, addMonths, dateIn, monthOf } from "./format.js";

const CNPJ = "00.000.000/0001-91";

const PRODUCTS = [
  { id: "coffee", name: "Café", category: "Mercado", raw: "CAFE 500G", code: "101", quantity: 1, amount: 500, unit: "g" },
  { id: "milk", name: "Leite integral", category: "Mercado", raw: "LTE INTEG 1L", code: "102", quantity: 12, amount: 12000, unit: "ml" },
  { id: "rice", name: "Arroz", category: "Mercado", raw: "ARROZ T1 5KG", code: "103", quantity: 1, amount: 5000, unit: "g" },
  { id: "dish-soap", name: "Detergente", category: "Limpeza", raw: "DET NEUTRO 500ML", code: "104", quantity: 3, amount: 1500, unit: "ml" },
  { id: "washing-powder", name: "Sabão em pó", category: "Limpeza", raw: "SAB PO 1,6KG", code: "105", quantity: 1, amount: 1600, unit: "g" },
  { id: "toilet-paper", name: "Papel higiênico", category: "Higiene", raw: "PAP HIG 12UN", code: "106", quantity: 1, amount: 12, unit: "un" }
];

const STORES = { Mercado: "00000000", Atacado: "11111111" };
const VISITS = [
  [37, "Mercado", { "washing-powder": 2490 }],
  [33, "Mercado", { "dish-soap": 897 }],
  [30, "Mercado", { "toilet-paper": 2290 }],
  [29, "Mercado", { coffee: 1790 }],
  [21, "Mercado", { milk: 5988 }],
  [14, "Atacado", { coffee: 1690, "dish-soap": 837 }],
  [9, "Mercado", { milk: 5988, "toilet-paper": 2290, rice: 2890 }]
];

const EXPENSES = [
  [2, "Feira", "Mercado", 4500],
  [3, "Farmácia", "Higiene", 6200],
  [5, "Padaria", "Comidas e lanches", 1850],
  [10, "Açougue", "Mercado", 21000],
  [12, "Farmácia", "Higiene", 5710],
  [17, "Pizzaria", "Comidas e lanches", 8900],
  [32, "Feira", "Mercado", 5200]
];

function sampleMoney(today) {
  const month = monthOf(today);
  const bill = (id, name, date, cents) => {
    const paid = date < today ? [{ month, cents, on: date }] : [];
    return { id, name, day: Number(date.slice(8)), cents, from: monthOf(date), paid, ended: false };
  };
  return {
    caps: { Mercado: 140000, "Comidas e lanches": 25000, Limpeza: 15000, Higiene: 14000 },
    bills: [
      bill("rent", "Aluguel", dateIn(month, 5), 180000), bill("water", "Água", dateIn(month, 10), 8430), bill("gym", "Academia", dateIn(month, 15), 9990),
      bill("power", "Energia", addDays(today, 1), 18740), bill("internet", "Internet", addDays(today, 2), 11990)
    ],
    incomes: [{ id: "salary", name: "Salário", date: dateIn(month, 5), cents: 650000, monthly: true }],
    goals: [
      { id: "trip", name: "Viagem", savedCents: 240000, targetCents: 600000, until: addMonths(month, 7) },
      { id: "reserve", name: "Reserva", savedCents: 500000, targetCents: 1000000, until: addMonths(month, 12) }
    ],
    cards: [], statements: [], decisions: [], payments: [], people: [], boxes: [], moves: []
  };
}

export function sampleData(today) {
  const receipts = VISITS.map(([ago, store, items]) => {
    const lines = Object.entries(items).map(([id, cents]) => {
      const { name, raw, code, category, quantity, amount, unit } = PRODUCTS.find((product) => product.id === id);
      return { link: `${STORES[store]}:${code}`, productId: id, name, raw, category, cents, fullCents: cents, quantity, soldBy: "UN", unitPrice: cents / quantity / 100, amount, unit };
    });
    return { id: `visit-${ago}`, store, date: addDays(today, -ago), totalCents: lines.reduce((sum, line) => sum + line.cents, 0), lines };
  });
  const expenses = EXPENSES.map(([ago, store, category, cents]) =>
    ({ id: `expense-${ago}`, store, date: addDays(today, -ago), totalCents: cents, lines: [{ category, cents }] }));
  return {
    products: PRODUCTS.map(({ id, name, category }) => ({ id, name, category })),
    purchases: [...receipts, ...expenses],
    links: Object.fromEntries(Object.values(STORES).flatMap((cnpj) => PRODUCTS.map(({ id, raw, code }) => [`${cnpj}:${code}`, { raw, productId: id }]))),
    endings: [{ productId: "washing-powder", date: addDays(today, -2) }],
    restocks: [],
    added: ["Ovos"],
    cart: [],
    codes: {},
    sealed: sampleMoney(today)
  };
}

export function sampleReceipt(today) {
  const item = (code, name, quantity, unitPrice) =>
    ({ name, code, quantity, unit: "UN", unitPrice, totalCents: Math.round(quantity * unitPrice * 100) });
  return {
    key: "sample-receipt",
    store: { name: "Mercado", cnpj: CNPJ },
    issuedAt: `${addDays(today, -1)}T19:30:00-03:00`,
    canceled: false,
    items: [
      item("102", "LTE INTEG 1L", 12, 4.99),
      item("103", "ARROZ T1 5KG", 1, 28.9),
      item("101", "CAFE 500G", 2, 18.9),
      item("104", "DET NEUTRO 500ML", 3, 2.99),
      item("106", "PAP HIG 12UN", 1, 22.9),
      item("201", "LAMP LED 9W", 2, 9.9),
      item("202", "SALG ASSADO", 1, 9.5)
    ],
    totalCents: 18000,
    discountCents: 775,
    payments: [{ method: "Cartão de Crédito", cents: 18000 }]
  };
}

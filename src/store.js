import { isKey, isOnlineKey } from "../worker/src/nfce.js";
import { CATEGORIES, guessCategory, STOCKED } from "./categories.js";
import { changes, fromDocuments, toDocuments } from "./documents.js";
import { dateIn, monthOf } from "./format.js";
import { billSchedule } from "./money.js";
import { advertName, cleanName, plain, stockAmount, withoutSize } from "./names.js";
import { readStock } from "./stock.js";

// Branches of one chain share the first 8 characters of the CNPJ and the item codes.
const linkKey = (cnpj, code) => `${cnpj.replace(/[^0-9A-Z]/g, "").slice(0, 8)}:${code}`;

const shopOf = (link) => link.split(":")[0];

// Each item takes its part of the freight and of the discount, so the lines add up to what was paid.
function spreadTotal(lines, totalCents) {
  const gross = lines.reduce((sum, line) => sum + line.cents, 0);
  let left = totalCents;
  return lines.map((line, i) => {
    const cents = i === lines.length - 1 ? left : Math.round(line.cents * totalCents / gross);
    left -= cents;
    return { ...line, cents };
  });
}

// How an item of a note is called before anyone corrects it.
function readItem(raw, online) {
  const { name, size } = cleanName(raw);
  return online ? { name: withoutSize(advertName(raw)), size, category: guessCategory(name, "Outros") } : { name, size, category: guessCategory(name) };
}

// The house in memory. `sealed` holds only what the house password encrypts before it leaves the device; `data` stays readable.
export function createStore(house) {
  let { sealed, ...data } = structuredClone(house);

  // A copy, because the actions change records in place.
  const documents = () => toDocuments(structuredClone({ ...data, sealed }));

  function receive(list) {
    const next = documents();
    for (const [path, value] of list) {
      if (value === null) next.delete(path);
      else next.set(path, structuredClone(value));
    }
    ({ sealed, ...data } = fromDocuments(next));
  }

  // Undoing touches only the records the action changed, so what another device sent meanwhile stays.
  function undoable(act) {
    const before = documents();
    act();
    const back = changes(documents(), before);
    return () => receive(back);
  }

  const sameName = (a, b) => plain(a) === plain(b);
  const findProduct = (name) => data.products.find((product) => sameName(product.name, name));
  const productById = (id) => data.products.find((product) => product.id === id);
  const purchaseById = (id) => data.purchases.find((purchase) => purchase.id === id);

  function saveProduct({ name, category }) {
    const existing = findProduct(name);
    if (existing) return Object.assign(existing, { category });
    const product = { id: crypto.randomUUID(), name: name.trim(), category };
    data.products.push(product);
    return product;
  }

  const allLines = () => data.purchases.flatMap((purchase) => purchase.lines);

  // Stores change item codes, so an unknown code falls back to the item's text in the same store.
  function linkedProduct(link, raw) {
    if (data.links[link]) return data.links[link].raw === raw ? data.links[link].productId : null;
    const found = new Set(Object.entries(data.links).filter(([other, entry]) => shopOf(other) === shopOf(link) && entry.raw === raw).map(([, entry]) => entry.productId));
    return found.size === 1 ? [...found][0] : null;
  }

  // The product of a store's item. Correcting it also corrects what this store sold before with the same text and product.
  function linkProduct(link, raw, choice, previous) {
    const product = saveProduct(choice);
    const isSame = (key, entry) => entry.raw === raw && entry.productId === previous && shopOf(key) === shopOf(link);
    for (const [key, entry] of Object.entries(data.links)) if (isSame(key, entry)) entry.productId = product.id;
    data.links[link] = { raw, productId: product.id };
    for (const line of allLines()) {
      if (line.productId && (line.productId === product.id || isSame(line.link, line))) {
        Object.assign(line, { productId: product.id, name: product.name, category: product.category });
      }
    }
    if (previous && previous !== product.id && !allLines().some((line) => line.productId === previous)) {
      for (const entry of [...data.endings, ...data.restocks]) if (entry.productId === previous) entry.productId = product.id;
      const linked = Object.values(data.links).some((other) => other.productId === previous);
      if (!linked) data.products = data.products.filter((other) => other.id !== previous);
    }
    return product;
  }

  function stock(today) {
    const bought = data.purchases.flatMap((purchase) => purchase.lines
      .filter((line) => line.productId)
      .map(({ productId, amount, unit }) => ({ productId, amount, unit, date: purchase.date })));
    const stocked = data.products.filter((product) => STOCKED.has(product.category));
    return readStock({ products: stocked, entries: [...bought, ...data.restocks], endings: data.endings }, today);
  }

  const lastLine = (product) => data.purchases.flatMap(({ date, lines }) => lines.map((line) => ({ ...line, date })))
    .filter((line) => line.productId === product.id).sort((a, b) => a.date.localeCompare(b.date)).at(-1);

  // What ran out or ends this week, then what was typed in. A tick lasts for the day, so a typed item leaves the day after it is ticked.
  function shoppingList(today) {
    const { out, soon } = stock(today);
    const ticked = (name) => data.cart.find((entry) => sameName(entry.name, name));
    const typed = data.added.filter((name) => !(ticked(name)?.date < today));
    const names = [...out, ...soon].map(({ product }) => product.name);
    return [...names, ...typed.filter((name) => !names.some((other) => sameName(other, name)))].map((name) => {
      const product = findProduct(name);
      const last = product && lastLine(product);
      return {
        name: product?.name ?? name, category: product?.category ?? guessCategory(name), size: last && { amount: last.amount, unit: last.unit },
        cents: last?.fullCents ?? null, ticked: ticked(name)?.date === today
      };
    });
  }

  function saveIn(kind, id, fields) {
    return undoable(() => {
      const known = sealed[kind].find((entry) => entry.id === id);
      if (known) Object.assign(known, fields);
      else sealed[kind].push({ id: crypto.randomUUID(), ...fields });
    });
  }

  // Running out and buying on one day means the purchase came after.
  function dropEndings(productIds, date) {
    data.endings = data.endings.filter((ending) => !(ending.date === date && productIds.includes(ending.productId)));
  }

  const removeFrom = (kind, id) => undoable(() => { sealed[kind] = sealed[kind].filter((entry) => entry.id !== id); });

  return {
    documents,
    receive,
    stock,
    shoppingList,
    products: () => data.products,
    findProduct,
    caps: () => sealed.caps,
    bills: () => sealed.bills,
    incomes: () => sealed.incomes,
    goals: () => sealed.goals,
    bill: (id) => sealed.bills.find((bill) => bill.id === id),
    income: (id) => sealed.incomes.find((income) => income.id === id),
    goal: (id) => sealed.goals.find((goal) => goal.id === id),
    purchases: () => [...data.purchases].sort((a, b) => b.date.localeCompare(a.date)),
    purchase: purchaseById,

    // The newest purchase of the same company, by the CNPJ inside both keys.
    lastFrom(key) {
      const company = (id) => id.slice(6, 14);
      return this.purchases().find(({ id }) => isKey(id) && company(id) === company(key));
    },

    spent(month) {
      const spent = {};
      for (const purchase of data.purchases) {
        if (monthOf(purchase.date) !== month) continue;
        for (const line of purchase.lines) spent[line.category] = (spent[line.category] ?? 0) + line.cents;
      }
      return spent;
    },

    draftReceipt(receipt) {
      return {
        receipt,
        lines: receipt.items.map((item) => {
          const read = readItem(item.name, isOnlineKey(receipt.key));
          const known = productById(linkedProduct(linkKey(receipt.store.cnpj, item.code), item.name));
          const product = known ?? findProduct(cleanName(item.name).name) ?? findProduct(read.name);
          return {
            item, isNew: !known, size: read.size, name: product?.name ?? read.name, category: product?.category ?? read.category
          };
        })
      };
    },

    saveReceipt({ receipt, lines, installments }) {
      const links = lines.map(({ item }) => linkKey(receipt.store.cnpj, item.code));
      const previous = lines.map(({ item }, i) => linkedProduct(links[i], item.name));
      const saved = lines.map(({ item, size, name, category }, i) => {
        const link = links[i];
        const product = linkProduct(link, item.name, { name, category }, previous[i]);
        return {
          link, productId: product.id, name: product.name, raw: item.name, category, cents: item.totalCents, fullCents: item.totalCents,
          quantity: item.quantity, soldBy: item.unit, unitPrice: item.unitPrice, ...stockAmount(item, size)
        };
      });
      const { freightCents, taxCents, payments } = receipt;
      // The same note may have been saved from its key alone, with no items.
      const { arrivedOn } = purchaseById(receipt.key) ?? {};
      data.purchases = data.purchases.filter(({ id }) => id !== receipt.key);
      data.purchases.push({
        id: receipt.key, store: receipt.store.name, date: receipt.issuedAt.slice(0, 10), totalCents: receipt.totalCents,
        ...(freightCents && { freightCents }), ...(taxCents && { taxCents }), ...(payments?.length && { payments }), ...(installments && { installments }), ...(arrivedOn && { arrivedOn }),
        lines: spreadTotal(saved, receipt.totalCents)
      });
      dropEndings(saved.map((line) => line.productId), receipt.issuedAt.slice(0, 10));
      // What is ticked in the list is in a shop's cart, which an online note says nothing about.
      const bought = isOnlineKey(receipt.key) ? saved : [...saved, ...data.cart];
      const wasBought = (name) => bought.some((entry) => sameName(entry.name, name));
      data.added = data.added.filter((name) => !wasBought(name));
      data.cart = data.cart.filter(({ name }) => !wasBought(name));
    },

    addToList(name, today) {
      const typed = name.trim();
      if (shoppingList(today).some((item) => sameName(item.name, typed))) return null;
      return undoable(() => {
        data.added = [...data.added.filter((other) => !sameName(other, typed)), typed];
        data.cart = data.cart.filter((entry) => !sameName(entry.name, typed));
      });
    },

    tick(name, on, today) {
      data.cart = data.cart.filter((entry) => !sameName(entry.name, name));
      if (on) data.cart.push({ name, date: today });
    },

    saveExpense({ key, store, category, date, cents, installments }) {
      data.purchases.push({
        id: key || crypto.randomUUID(), store: store.trim() || category, date, totalCents: cents, ...(installments && { installments }), lines: [{ category, cents }]
      });
    },

    setInstallments: (purchaseId, count, first) => undoable(() => { purchaseById(purchaseId).installments = { count, first }; }),

    changeLine(purchaseId, index, { name, category }) {
      const line = purchaseById(purchaseId).lines[index];
      if (line.productId) linkProduct(line.link, line.raw, { name, category }, line.productId);
      else line.category = category;
    },

    markArrived: (purchaseId, date) => undoable(() => { purchaseById(purchaseId).arrivedOn = date; }),

    setWarranty: (purchaseId, index, months) => undoable(() => {
      const line = purchaseById(purchaseId).lines[index];
      if (months) line.warrantyMonths = months;
      else delete line.warrantyMonths;
    }),

    removePurchase: (id) => undoable(() => { data.purchases = data.purchases.filter((purchase) => purchase.id !== id); }),

    // What each purchase of the product cost per kilo, litre or unit, before the receipt's discount.
    prices(productId) {
      const product = productById(productId);
      if (!product) return null;
      const bought = data.purchases.flatMap(({ date, store, lines }) => lines
        .filter((line) => line.productId === productId)
        .map(({ amount, unit, fullCents }) => ({ date, store, unit, cents: Math.round(fullCents / amount * (unit === "un" ? 1 : 1000)) })))
        .sort((a, b) => a.date.localeCompare(b.date));
      const unit = bought.at(-1)?.unit;
      const entries = bought.filter((entry) => entry.unit === unit);
      const lastByStore = [...new Map(entries.map((entry) => [entry.store, entry])).values()];
      return { product, unit, entries, stores: lastByStore.sort((a, b) => a.cents - b.cents) };
    },

    // A category this version does not know keeps the cap another device gave it.
    saveCaps(next) {
      const unknown = Object.entries(sealed.caps).filter(([name]) => !CATEGORIES.includes(name));
      sealed.caps = { ...Object.fromEntries(unknown), ...next };
    },

    // What the form leaves out (repeat, times, from, varies) stays as it was.
    saveBill(id, { name, day, cents, varies, ...repeating }, today) {
      let bill = sealed.bills.find((other) => other.id === id);
      const schedule = billSchedule(bill, { ...repeating, day }, today);
      if (!bill) {
        bill = { id: crypto.randomUUID(), paid: [], ended: false };
        sealed.bills.push(bill);
      }
      delete bill.times;
      delete bill.done;
      return Object.assign(bill, { name, day, cents }, schedule, varies !== undefined && { varies });
    },

    payBill: (id, month, today, cents) => undoable(() => {
      const bill = sealed.bills.find((other) => other.id === id);
      // The next months of a bill that varies are expected to cost what the last one did.
      if (bill.varies && cents) bill.cents = cents;
      bill.paid.push({ month, cents: cents ?? bill.cents, on: today });
    }),

    unpayBill(id, month) {
      const bill = sealed.bills.find((other) => other.id === id);
      bill.paid = bill.paid.filter((payment) => payment.month !== month);
    },

    // What was already paid stays in the balance, so the bill ends instead of leaving.
    endBill: (id) => undoable(() => { sealed.bills.find((other) => other.id === id).ended = true; }),

    // An income that stops repeating counts for the last time in the current month.
    saveIncome(id, fields, today) {
      const repeated = sealed.incomes.find((income) => income.id === id)?.monthly;
      const stops = repeated && !fields.monthly && monthOf(fields.date) < monthOf(today);
      return saveIn("incomes", id, stops ? { ...fields, date: dateIn(monthOf(today), Number(fields.date.slice(8))) } : fields);
    },

    saveGoal: (id, fields) => saveIn("goals", id, fields),
    removeIncome: (id) => removeFrom("incomes", id),
    removeGoal: (id) => removeFrom("goals", id),

    markOut: (productId, date) => undoable(() => { data.endings.push({ productId, date }); }),

    markBought: (productId, date) => undoable(() => {
      const last = [...data.purchases.flatMap((purchase) => purchase.lines.map((line) => ({ ...line, date: purchase.date }))), ...data.restocks]
        .filter((entry) => entry.productId === productId).sort((a, b) => a.date.localeCompare(b.date)).at(-1);
      data.restocks.push({ id: crypto.randomUUID(), productId, date, amount: last.amount, unit: last.unit });
      dropEndings([productId], date);
    })
  };
}

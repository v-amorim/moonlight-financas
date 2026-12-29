import { guessCategory, STOCKED } from "./categories.js";
import { addMonths, dateIn, monthOf } from "./format.js";
import { cleanName, plain, stockAmount } from "./names.js";
import { readStock } from "./stock.js";

// Branches of one chain share the first 8 digits of the CNPJ and the item codes.
const linkKey = (cnpj, code) => `${cnpj.replace(/\D/g, "").slice(0, 8)}:${code}`;

const shopOf = (link) => link.split(":")[0];

function spreadDiscount(lines, totalCents) {
  const gross = lines.reduce((sum, line) => sum + line.cents, 0);
  let left = totalCents;
  return lines.map((line, i) => {
    const cents = i === lines.length - 1 ? left : Math.round(line.cents * totalCents / gross);
    left -= cents;
    return { ...line, cents };
  });
}

// The only file that knows where the data lives. Today it is memory, so a reload brings the sample back.
// `sealed` holds only what the house password will encrypt before it leaves the device; `data` stays readable.
export function createStore({ products, purchases, links, endings, restocks, added, cart, sealed: { caps, bills, incomes, goals } }) {
  const data = structuredClone({ products, purchases, links, endings, restocks, added, cart });
  const sealed = structuredClone({ caps, bills, incomes, goals });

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
    const before = sealed[kind];
    const isNew = !before.some((entry) => entry.id === id);
    sealed[kind] = isNew ? [...before, { id: crypto.randomUUID(), ...fields }] : before.map((entry) => (entry.id === id ? { ...entry, ...fields } : entry));
    return () => { sealed[kind] = before; };
  }

  // Running out and buying on one day means the purchase came after.
  function dropEndings(productIds, date) {
    const before = data.endings;
    data.endings = before.filter((ending) => !(ending.date === date && productIds.includes(ending.productId)));
    return before.filter((ending) => !data.endings.includes(ending));
  }

  function removeFrom(kind, id) {
    const before = sealed[kind];
    sealed[kind] = before.filter((entry) => entry.id !== id);
    return () => { sealed[kind] = before; };
  }

  return {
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
          const cleaned = cleanName(item.name);
          const known = productById(linkedProduct(linkKey(receipt.store.cnpj, item.code), item.name));
          const product = known ?? findProduct(cleaned.name) ?? { name: cleaned.name, category: guessCategory(cleaned.name) };
          return { item, isNew: !known, size: cleaned.size, name: product.name, category: product.category };
        })
      };
    },

    saveReceipt({ receipt, lines }) {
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
      data.purchases.push({
        id: receipt.key, store: receipt.store.name, date: receipt.issuedAt.slice(0, 10),
        totalCents: receipt.totalCents, lines: spreadDiscount(saved, receipt.totalCents)
      });
      dropEndings(saved.map((line) => line.productId), receipt.issuedAt.slice(0, 10));
      const bought = [...saved, ...data.cart];
      data.added = data.added.filter((name) => !bought.some((entry) => sameName(entry.name, name)));
      data.cart = [];
    },

    addToList(name, today) {
      const typed = name.trim();
      if (shoppingList(today).some((item) => sameName(item.name, typed))) return null;
      data.added = [...data.added.filter((other) => !sameName(other, typed)), typed];
      data.cart = data.cart.filter((entry) => !sameName(entry.name, typed));
      return () => { data.added = data.added.filter((other) => other !== typed); };
    },

    tick(name, on, today) {
      data.cart = data.cart.filter((entry) => !sameName(entry.name, name));
      if (on) data.cart.push({ name, date: today });
    },

    saveExpense({ store, category, date, cents }) {
      data.purchases.push({ id: crypto.randomUUID(), store: store.trim() || category, date, totalCents: cents, lines: [{ category, cents }] });
    },

    changeLine(purchaseId, index, { name, category }) {
      const line = purchaseById(purchaseId).lines[index];
      if (line.productId) linkProduct(line.link, line.raw, { name, category }, line.productId);
      else line.category = category;
    },

    removePurchase(id) {
      const purchase = purchaseById(id);
      data.purchases = data.purchases.filter((other) => other !== purchase);
      return () => { data.purchases.push(purchase); };
    },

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

    saveCaps(next) {
      sealed.caps = next;
    },

    // A new bill whose day already passed starts next month.
    saveBill(id, { name, day, cents }, today) {
      const bill = sealed.bills.find((other) => other.id === id);
      if (bill) return Object.assign(bill, { name, day, cents });
      const from = dateIn(monthOf(today), day) < today ? addMonths(monthOf(today), 1) : monthOf(today);
      const added = { id: crypto.randomUUID(), name, day, cents, from, paid: [], ended: false };
      sealed.bills.push(added);
      return added;
    },

    payBill(id, month, today) {
      const bill = sealed.bills.find((other) => other.id === id);
      const payment = { month, cents: bill.cents, on: today };
      bill.paid.push(payment);
      return () => { bill.paid = bill.paid.filter((other) => other !== payment); };
    },

    unpayBill(id, month) {
      const bill = sealed.bills.find((other) => other.id === id);
      bill.paid = bill.paid.filter((payment) => payment.month !== month);
    },

    // What was already paid stays in the balance, so the bill ends instead of leaving.
    endBill(id) {
      const bill = sealed.bills.find((other) => other.id === id);
      bill.ended = true;
      return () => { bill.ended = false; };
    },

    // An income that stops repeating counts for the last time in the current month.
    saveIncome(id, fields, today) {
      const repeated = sealed.incomes.find((income) => income.id === id)?.monthly;
      const stops = repeated && !fields.monthly && monthOf(fields.date) < monthOf(today);
      return saveIn("incomes", id, stops ? { ...fields, date: dateIn(monthOf(today), Number(fields.date.slice(8))) } : fields);
    },

    saveGoal: (id, fields) => saveIn("goals", id, fields),
    removeIncome: (id) => removeFrom("incomes", id),
    removeGoal: (id) => removeFrom("goals", id),

    markOut(productId, date) {
      const ending = { productId, date };
      data.endings.push(ending);
      return () => { data.endings = data.endings.filter((other) => other !== ending); };
    },

    markBought(productId, date) {
      const last = [...data.purchases.flatMap((purchase) => purchase.lines.map((line) => ({ ...line, date: purchase.date }))), ...data.restocks]
        .filter((entry) => entry.productId === productId).sort((a, b) => a.date.localeCompare(b.date)).at(-1);
      const restock = { id: crypto.randomUUID(), productId, date, amount: last.amount, unit: last.unit };
      data.restocks.push(restock);
      const dropped = dropEndings([productId], date);
      return () => {
        data.restocks = data.restocks.filter((other) => other !== restock);
        data.endings.push(...dropped);
      };
    }
  };
}

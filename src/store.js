import { guessCategory, STOCKED } from "./categories.js";
import { monthOf } from "./format.js";
import { cleanName, plain, stockAmount } from "./names.js";
import { readStock } from "./stock.js";

// Branches of one chain share the first 8 digits of the CNPJ and the item codes.
const linkKey = (cnpj, code) => `${cnpj.replace(/\D/g, "").slice(0, 8)}:${code}`;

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
export function createStore({ products, purchases, links, caps, endings, restocks }) {
  const data = structuredClone({ products, purchases, links, caps, endings, restocks });

  const findProduct = (name) => data.products.find((product) => plain(product.name) === plain(name));
  const productById = (id) => data.products.find((product) => product.id === id);

  function saveProduct({ name, category }) {
    const existing = findProduct(name);
    if (existing) return Object.assign(existing, { category });
    const product = { id: crypto.randomUUID(), name: name.trim(), category };
    data.products.push(product);
    return product;
  }

  return {
    products: () => data.products,
    findProduct,
    caps: () => data.caps,
    purchases: () => [...data.purchases].sort((a, b) => b.date.localeCompare(a.date)),
    hasPurchase: (id) => data.purchases.some((purchase) => purchase.id === id),

    spent(month) {
      const spent = {};
      for (const purchase of data.purchases) {
        if (monthOf(purchase.date) !== month) continue;
        for (const line of purchase.lines) spent[line.category] = (spent[line.category] ?? 0) + line.cents;
      }
      return spent;
    },

    stock(today) {
      const bought = data.purchases.flatMap((purchase) => purchase.lines
        .filter((line) => line.productId)
        .map(({ productId, amount, unit }) => ({ productId, amount, unit, date: purchase.date })));
      const stocked = data.products.filter((product) => STOCKED.has(product.category));
      return readStock({ products: stocked, entries: [...bought, ...data.restocks], endings: data.endings }, today);
    },

    draftReceipt(receipt) {
      return {
        receipt,
        lines: receipt.items.map((item) => {
          const link = data.links[linkKey(receipt.store.cnpj, item.code)];
          const cleaned = cleanName(item.name);
          const known = link?.raw === item.name ? productById(link.productId) : null;
          const product = known ?? findProduct(cleaned.name) ?? { name: cleaned.name, category: guessCategory(cleaned.name) };
          return { item, isNew: !known, size: cleaned.size, name: product.name, category: product.category };
        })
      };
    },

    saveReceipt({ receipt, lines }) {
      const saved = lines.map(({ item, size, name, category }) => {
        const product = saveProduct({ name, category });
        const link = linkKey(receipt.store.cnpj, item.code);
        const previous = data.links[link];
        // A corrected product also corrects the purchases that were saved under the wrong one.
        if (previous?.raw === item.name && previous.productId !== product.id) {
          for (const line of data.purchases.flatMap((purchase) => purchase.lines)) {
            if (line.link === link && line.raw === item.name) Object.assign(line, { productId: product.id, name: product.name, category });
          }
        }
        data.links[link] = { raw: item.name, productId: product.id };
        return { link, productId: product.id, name: product.name, raw: item.name, category, cents: item.totalCents, ...stockAmount(item, size) };
      });
      data.purchases.push({
        id: receipt.key, store: receipt.store.name, date: receipt.issuedAt.slice(0, 10),
        totalCents: receipt.totalCents, lines: spreadDiscount(saved, receipt.totalCents)
      });
    },

    saveExpense({ store, category, date, cents }) {
      data.purchases.push({ id: crypto.randomUUID(), store: store.trim() || category, date, totalCents: cents, lines: [{ category, cents }] });
    },

    saveCaps(next) {
      data.caps = next;
    },

    markOut(productId, date) {
      const ending = { productId, date };
      data.endings.push(ending);
      return () => { data.endings = data.endings.filter((other) => other !== ending); };
    },

    markBought(productId, date) {
      const last = [...data.purchases.flatMap((purchase) => purchase.lines.map((line) => ({ ...line, date: purchase.date }))), ...data.restocks]
        .filter((entry) => entry.productId === productId).sort((a, b) => a.date.localeCompare(b.date)).at(-1);
      const restock = { productId, date, amount: last.amount, unit: last.unit };
      data.restocks.push(restock);
      return () => { data.restocks = data.restocks.filter((other) => other !== restock); };
    }
  };
}

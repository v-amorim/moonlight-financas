import { isKey, isOnlineKey } from "../worker/src/nfce.js";
import { fillBox, fillGoal } from "./boxes.js";
import { CATEGORIES, guessCategory, STOCKED } from "./categories.js";
import { changes, fromDocuments, toDocuments } from "./documents.js";
import { dateIn, monthOf } from "./format.js";
import { creditCents } from "./installments.js";
import { billSchedule } from "./money.js";
import { advertName, cleanName, plain, soldUnit, stockAmount, withoutSize } from "./names.js";
import { decide, decideDuplicate } from "./matching.js";
import { isFromBank, pixIdOf, readStatements, rowOf } from "./statements.js";
import { readStock } from "./stock.js";
import { isVoucher, startBalance, voucherCents, voucherOf, vouchersFor } from "./vouchers.js";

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

  // Reading the statements compares every line with every record, so the answer is kept until something changes.
  let kept = null;
  const inOrder = (decisions) => [...decisions].sort((a, b) => a.at.localeCompare(b.at));
  const readBank = (more = { statements: [], decisions: [] }) => readStatements({
    statements: [...sealed.statements, ...more.statements], decisions: [...inOrder(sealed.decisions), ...more.decisions],
    purchases: ownPurchases(), bills: sealed.bills, incomes: sealed.incomes.filter((income) => !isVoucher(income)),
    boxes: sealed.boxes, moves: sealed.moves, people: sealed.people,
    cards: sealed.cards, settled: new Set(sealed.payments.map(({ id }) => id))
  });
  const bank = () => (kept ??= readBank());
  // An expense read from a bank slip or a Pix is sealed like the statement.
  const ownPurchases = () => [...data.purchases, ...sealed.payments];
  const allPurchases = () => [...ownPurchases(), ...bank().purchases];
  const allIncomes = () => [...sealed.incomes, ...bank().incomes];
  const joinedTo = (id) => bank().joined.get(id) ?? [];
  // A Pix and a bank slip are money that already left the account.
  const isPaid = (id) => joinedTo(id).some((other) => sealed.payments.some((paid) => paid.id === other.id));
  // A note and the Pix that paid it are one expense.
  const countedPurchases = () => allPurchases().filter(({ id }) => !bank().hidden.has(id));

  const addDecision = (decision) => {
    sealed.decisions.push({ id: crypto.randomUUID(), at: new Date().toISOString(), ...decision });
    kept = null;
  };

  // An expense the statement brought is not kept as a record, so its category and its owner live in the newest answer about its line.
  function sortExpense(id, change) {
    const row = rowOf(bank().rows, id);
    const { category, owner } = { category: row.category, owner: row.owner, ...change };
    addDecision({ ...decide(row, { status: "new" }), rejected: row.rejected, ...(category && { category }), ...(owner && { owner }) });
  }

  // The bank proves that a bill was paid, on which day and for how much.
  function payMatchedBills() {
    for (const { status, record, entry } of readBank().rows) {
      const bill = status === "matched" && record?.kind === "bill" && sealed.bills.find(({ id }) => id === record.id);
      if (bill && !bill.paid.some(({ month }) => month === record.month)) bill.paid.push({ month: record.month, cents: Math.abs(entry.cents), on: entry.date });
    }
    kept = null;
  }

  // A copy, because the actions change records in place.
  const documents = () => toDocuments(structuredClone({ ...data, sealed }));

  function receive(list) {
    const next = documents();
    for (const [path, value] of list) {
      if (value === null) next.delete(path);
      else next.set(path, structuredClone(value));
    }
    ({ sealed, ...data } = fromDocuments(next));
    kept = null;
  }

  // Undoing touches only the records the action changed, so what another device sent meanwhile stays.
  function undoable(act) {
    const before = documents();
    act();
    kept = null;
    const back = changes(documents(), before);
    return () => receive(back);
  }

  const sameName = (a, b) => plain(a) === plain(b);
  const findProduct = (name) => data.products.find((product) => sameName(product.name, name));
  const productById = (id) => data.products.find((product) => product.id === id);
  const purchaseById = (id) => allPurchases().find((purchase) => purchase.id === id);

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

  // A field given as undefined leaves the record.
  function keep(kind, id, fields) {
    let entry = sealed[kind].find((other) => other.id === id);
    if (!entry) {
      entry = { id: crypto.randomUUID() };
      sealed[kind].push(entry);
    }
    Object.assign(entry, fields);
    for (const name of Object.keys(entry)) if (entry[name] === undefined) delete entry[name];
    return entry;
  }
  const saveIn = (kind, id, fields) => undoable(() => keep(kind, id, fields));

  const allMoves = () => [...sealed.moves, ...bank().moves];
  const allBoxes = () => sealed.boxes.map((box) => fillBox(box, allMoves()));
  const allVouchers = () => sealed.incomes.filter(isVoucher);
  const voucherHouse = (today) => ({ purchases: data.purchases, vouchers: allVouchers(), today });
  const allGoals = () => sealed.goals.map((goal) => fillGoal(goal, allBoxes()));

  // Running out and buying on one day means the purchase came after.
  function dropEndings(productIds, date) {
    data.endings = data.endings.filter((ending) => !(ending.date === date && productIds.includes(ending.productId)));
  }

  // A second voucher of a kind would leave the notes the first one paid without an owner, so they are tied to it first.
  const saveVoucher = (id, fields, today, cents) => undoable(() => {
    for (const purchase of data.purchases) {
      const voucher = !purchase.voucher && voucherOf(purchase, allVouchers());
      if (voucher) purchase.voucher = voucher.id;
    }
    const voucher = keep("incomes", id, fields);
    voucher.balance = startBalance(voucher, cents, voucherHouse(today));
  });

  const removeFrom = (kind, id) => undoable(() => { sealed[kind] = sealed[kind].filter((entry) => entry.id !== id); });

  const store = {
    documents,
    receive,
    stock,
    shoppingList,
    products: () => data.products,
    findProduct,
    caps: () => sealed.caps,
    bills: () => sealed.bills,
    incomes: allIncomes,
    goals: allGoals,
    boxes: allBoxes,
    moves: allMoves,
    unknownCardCents: (month) => bank().unknownPayments.filter((payment) => payment.month === month).reduce((all, { cents }) => all + cents, 0),
    people: () => sealed.people,
    vouchers: allVouchers,
    voucherCents: (voucher, today) => voucherCents(voucher, voucherHouse(today)),
    cards: () => sealed.cards,
    card: (id) => sealed.cards.find((card) => card.id === id),
    bill: (id) => sealed.bills.find((bill) => bill.id === id),
    income: (id) => allIncomes().find((income) => income.id === id),
    goal: (id) => allGoals().find((goal) => goal.id === id),
    person: (id) => sealed.people.find((person) => person.id === id),
    box: (id) => allBoxes().find((box) => box.id === id),
    purchases: () => countedPurchases().sort((a, b) => b.date.localeCompare(a.date)),
    purchase: purchaseById,
    joinedTo,

    // Pairs that may be one expense, with the question still open.
    duplicates: () => bank().duplicates,
    duplicateOf: (id) => bank().duplicates.find(({ records }) => records.some((record) => record.id === id)),

    answerDuplicate: (pair, isSame) => undoable(() => addDecision(decideDuplicate(pair, isSame))),

    separate: (id) => undoable(() => {
      const [main, ...others] = [id, ...joinedTo(id).map((other) => other.id)].map((each) => `purchase:${each}`);
      sealed.decisions = sealed.decisions.filter(({ status, records }) => status !== "same" || !records.some((key) => key === main || others.includes(key)));
      for (const other of others) addDecision({ status: "different", records: [main, other] });
    }),

    // With a file that is not saved yet, what the house would hold after saving it.
    statement: (draft) => (draft ? readBank(draft) : bank()),

    saveStatement: ({ statements, decisions }) => undoable(() => {
      const known = new Set(sealed.statements.map(({ id, ...account }) => JSON.stringify(account)));
      sealed.statements.push(...statements.filter((account) => !known.has(JSON.stringify(account))).map((account) => ({ id: crypto.randomUUID(), ...account })));
      decisions.forEach(addDecision);
      payMatchedBills();
    }),

    answer: (decision) => undoable(() => {
      addDecision(decision);
      payMatchedBills();
    }),

    // The newest purchase of the same company, by the CNPJ inside both keys.
    lastFrom(key) {
      const company = (id) => id.slice(6, 14);
      return this.purchases().find(({ id }) => isKey(id) && company(id) === company(key));
    },

    spent(month) {
      const spent = {};
      for (const purchase of countedPurchases()) {
        if (monthOf(purchase.date) !== month) continue;
        for (const line of purchase.lines) spent[line.category] = (spent[line.category] ?? 0) + line.cents;
      }
      return spent;
    },

    draftReceipt(note) {
      const receipt = { ...note, items: note.items.map((item) => ({ ...item, unit: soldUnit(item.unit) })) };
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

    saveReceipt({ receipt, lines, installments, card, voucher, owner }) {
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
        ...(freightCents && { freightCents }), ...(taxCents && { taxCents }), ...(payments?.length && { payments }), ...(installments && { installments }), ...(card && { card }), ...(voucher && { voucher }), ...(arrivedOn && { arrivedOn }), ...(owner && { owner }),
        lines: spreadTotal(saved, receipt.totalCents)
      });
      dropEndings(saved.map((line) => line.productId), receipt.issuedAt.slice(0, 10));
      // What is ticked in the list is in a shop's cart, which an online note says nothing about.
      const bought = isOnlineKey(receipt.key) ? saved : [...saved, ...data.cart];
      const wasBought = (name) => bought.some((entry) => sameName(entry.name, name));
      data.added = data.added.filter((name) => !wasBought(name));
      data.cart = data.cart.filter(({ name }) => !wasBought(name));
    },

    // Old purchases say nothing about what is on the list or in the cart now.
    saveHistory(receipts) {
      const fresh = receipts.filter(({ key }) => !purchaseById(key));
      const { added, cart } = data;
      const undo = undoable(() => {
        for (const receipt of fresh) store.saveReceipt(store.draftReceipt(receipt));
        Object.assign(data, { added, cart });
      });
      return { count: fresh.length, undo };
    },

    addToList(name, today) {
      const typed = name.trim();
      if (shoppingList(today).some((item) => sameName(item.name, typed))) return null;
      return undoable(() => {
        data.added = [...data.added.filter((other) => !sameName(other, typed)), typed];
        data.cart = data.cart.filter((entry) => !sameName(entry.name, typed));
      });
    },

    learnCode(ean, item) {
      data.codes[ean] = item;
    },

    // What the house knows of a product on a shelf, by its bar code or its name, with the newest price it paid or read.
    shelfItem({ ean, name = "" }) {
      const learned = data.codes[ean];
      const linked = productById(Object.entries(data.links).find(([link]) => ean && link.split(":")[1] === ean)?.[1].productId);
      const product = findProduct(learned?.name ?? name) ?? linked;
      const bought = product && data.purchases.flatMap(({ date, store: place, lines }) => lines.filter(({ productId }) => productId === product.id).map((line) => ({ ...line, date, place })))
        .sort((a, b) => a.date.localeCompare(b.date)).at(-1);
      const byWeight = bought?.soldBy.toLowerCase() === "kg";
      const prices = [
        learned && { cents: learned.cents, byWeight: false, place: null, date: learned.date },
        bought && { cents: Math.round(bought.unitPrice * 100), byWeight, place: bought.place, date: bought.date }
      ].filter(Boolean).sort((a, b) => a.date.localeCompare(b.date));
      const size = bought && !byWeight && bought.unit !== "un" ? { amount: bought.amount / bought.quantity, unit: bought.unit } : null;
      return { name: product?.name ?? learned?.name ?? name, productId: product?.id ?? null, size, last: prices.at(-1) ?? null };
    },

    productOf: (receipt) => (item) => linkedProduct(linkKey(receipt.store.cnpj, item.code), item.name),

    tick(name, on, today) {
      data.cart = data.cart.filter((entry) => !sameName(entry.name, name));
      if (on) data.cart.push({ name, date: today });
    },

    // `payment` marks what a bank slip or a Pix told, and its `id` is the one the bank gave the Pix.
    saveExpense({ key, payment, store, category, date, cents, installments, card, voucher, cash, owner }) {
      const id = payment?.id ? pixIdOf(payment.id) : key || crypto.randomUUID();
      (payment ? sealed.payments : data.purchases).push({
        id, store: store.trim() || category, date, totalCents: cents, ...(installments && { installments }), ...(card && { card }), ...(voucher && { voucher }), ...(cash && { cash }), ...(owner && { owner }), lines: [{ category, cents }]
      });
      return id;
    },

    setInstallments: (purchaseId, count, first) => undoable(() => {
      const purchase = purchaseById(purchaseId);
      if (count > 1) purchase.installments = { count, first };
      else delete purchase.installments;
    }),

    // A note that says it was paid with credit still leaves the card to be chosen.
    takesCard(id) {
      const purchase = data.purchases.find((each) => each.id === id);
      if (!purchase?.payments?.length || !sealed.cards.length) return false;
      return Boolean(purchase.card) || (!isPaid(id) && creditCents(purchase) > 0);
    },

    takesPayment(id) {
      const purchase = data.purchases.find((each) => each.id === id);
      if (!purchase || purchase.payments?.length) return false;
      return Boolean(purchase.card || purchase.voucher || purchase.cash) || !isPaid(id);
    },

    // Only a card splits a purchase, so any other way of paying drops the installments.
    setPayment: (purchaseId, { card, voucher, cash }) => undoable(() => {
      const purchase = purchaseById(purchaseId);
      for (const name of ["card", "voucher", "cash", ...(card ? [] : ["installments"])]) delete purchase[name];
      Object.assign(purchase, card && { card }, voucher && { voucher }, cash && { cash });
    }),

    setOwner: (purchaseId, owner) => undoable(() => {
      if (isFromBank(purchaseId)) return sortExpense(purchaseId, { owner });
      const purchase = purchaseById(purchaseId);
      if (owner) purchase.owner = owner;
      else delete purchase.owner;
    }),

    // With no card, the purchase counts again in its own month.
    setCard: (purchaseId, card) => undoable(() => {
      const purchase = purchaseById(purchaseId);
      if (card) purchase.card = card;
      else delete purchase.card;
    }),

    // The vouchers that may have paid a purchase, or a note not saved yet.
    vouchersFor: (purchase) => vouchersFor(purchase, allVouchers()),
    voucherOf: (purchase) => voucherOf(purchase, allVouchers()),
    setVoucher: (purchaseId, voucher) => undoable(() => { purchaseById(purchaseId).voucher = voucher; }),

    changeLine(purchaseId, index, { name, category }) {
      if (isFromBank(purchaseId)) return sortExpense(purchaseId, { category });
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

    // The bank keeps its line, so an expense that came from it is set aside as money that only moved.
    removePurchase: (id) => undoable(() => {
      if (isFromBank(id)) return addDecision(decide(rowOf(bank().rows, id), { status: "transfer" }));
      const gone = new Set([id, ...joinedTo(id).map((other) => other.id)]);
      data.purchases = data.purchases.filter((purchase) => !gone.has(purchase.id));
      sealed.payments = sealed.payments.filter((purchase) => !gone.has(purchase.id));
    }),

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
    saveBill(id, { name, day, cents, varies, owner, ...repeating }, today) {
      let bill = sealed.bills.find((other) => other.id === id);
      const schedule = billSchedule(bill, { ...repeating, day }, today);
      if (!bill) {
        bill = { id: crypto.randomUUID(), paid: [], ended: false };
        sealed.bills.push(bill);
      }
      delete bill.times;
      delete bill.done;
      delete bill.owner;
      return Object.assign(bill, { name, day, cents }, schedule, varies !== undefined && { varies }, owner && { owner });
    },

    // What the bank slip charges is what the bill costs from now on.
    setBillCents: (id, cents) => undoable(() => { sealed.bills.find((other) => other.id === id).cents = cents; }),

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

    // An income that stops repeating counts for the last time in the current month. A voucher comes with the balance it has today.
    saveIncome(id, fields, today, balanceCents) {
      if (isVoucher(fields)) return saveVoucher(id, fields, today, balanceCents);
      const repeated = sealed.incomes.find((income) => income.id === id)?.monthly;
      const stops = repeated && !fields.monthly && monthOf(fields.date) < monthOf(today);
      return saveIn("incomes", id, stops ? { ...fields, date: dateIn(monthOf(today), Number(fields.date.slice(8))) } : fields);
    },

    // A box serves one goal, so the link is kept in the box.
    saveGoal: (id, fields, boxIds = []) => undoable(() => {
      const goal = keep("goals", id, fields);
      for (const box of sealed.boxes) {
        if (boxIds.includes(box.id)) box.goal = goal.id;
        else if (box.goal === goal.id) delete box.goal;
      }
    }),

    // `start` is what a new box already holds, with its day.
    saveBox: (id, fields, start) => undoable(() => {
      const box = keep("boxes", id, { ...fields, ...(start && { since: start.date }) });
      if (start?.cents) keep("moves", null, { box: box.id, kind: "start", ...start });
    }),
    saveMove: ({ id = null, ...fields }) => saveIn("moves", id, fields),
    removeMove: (id) => removeFrom("moves", id),
    // The line of the bank a move came from, with the boxes it may have gone to.
    bankMove(id) {
      const { entry, box } = rowOf(bank().rows, id);
      return { entry, box, boxes: allBoxes().filter((each) => each.id === box || each.since < entry.date) };
    },
    // With no box, the money only moved between the accounts of the house.
    changeBox: (id, box) => store.answer(decide(rowOf(bank().rows, id), box ? { status: "box", box } : { status: "transfer" })),
    removeBox: (id) => removeFrom("boxes", id),
    savePerson: (id, fields) => saveIn("people", id, fields),
    removePerson: (id) => removeFrom("people", id),
    removeIncome: (id) => (isFromBank(id) ? store.answer(decide(rowOf(bank().rows, id), { status: "transfer" })) : removeFrom("incomes", id)),
    removeGoal: (id) => removeFrom("goals", id),
    saveCard: (id, fields) => saveIn("cards", id, fields),
    removeCard: (id) => removeFrom("cards", id),

    markOut: (productId, date) => undoable(() => { data.endings.push({ productId, date }); }),

    markBought: (productId, date) => undoable(() => {
      const last = [...data.purchases.flatMap((purchase) => purchase.lines.map((line) => ({ ...line, date: purchase.date }))), ...data.restocks]
        .filter((entry) => entry.productId === productId).sort((a, b) => a.date.localeCompare(b.date)).at(-1);
      data.restocks.push({ id: crypto.randomUUID(), productId, date, amount: last.amount, unit: last.unit });
      dropEndings([productId], date);
    })
  };

  for (const name of ["saveReceipt", "saveExpense", "changeLine", "saveBill", "unpayBill"]) {
    const act = store[name];
    store[name] = (...given) => {
      const result = act(...given);
      kept = null;
      return result;
    };
  }
  return store;
}

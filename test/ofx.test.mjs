import assert from "node:assert/strict";
import { test } from "node:test";
import { parseOfx } from "../src/ofx.js";

const HEADER = "OFXHEADER:100\nDATA:OFXSGML\nVERSION:102\nENCODING:USASCII\nCHARSET:1252\n\n";
const utf8 = (text) => new TextEncoder().encode(text);
// Only for characters below U+0100, where Latin-1 and windows-1252 share the byte.
const latin1 = (text) => Uint8Array.from(text, (char) => char.charCodeAt(0));

const trn = (fields) => `<STMTTRN>\n${fields}\n</STMTTRN>\n`;
const coffee = "<TRNTYPE>DEBIT\n<DTPOSTED>20261229120000[-3:BRT]\n<TRNAMT>-7.50\n<MEMO>Cafe";

function bankStatement(list, { account = "<BANKID>0000\n<ACCTID>99999-1\n<ACCTTYPE>CHECKING", extra = "" } = {}) {
  return `<STMTRS>\n<CURDEF>BRL\n<BANKACCTFROM>\n${account}\n</BANKACCTFROM>\n<BANKTRANLIST>\n${list}</BANKTRANLIST>\n${extra}</STMTRS>\n`;
}

const file = (statements, header = HEADER) => `${header}<OFX>\n<BANKMSGSRSV1>\n${statements}</BANKMSGSRSV1>\n</OFX>\n`;
const entriesOf = (list) => parseOfx(utf8(file(bankStatement(list)))).accounts[0].entries;
const one = (fields) => entriesOf(trn(fields))[0];

test("SGML 1.x with unclosed leaves reads account, balance and entry", () => {
  const extra = "<LEDGERBAL>\n<BALAMT>1520.07\n<DTASOF>20261231000000[-3:BRT]\n</LEDGERBAL>\n";
  const statement = bankStatement(trn(`${coffee}\n<FITID>A1`), { extra });
  assert.deepEqual(parseOfx(utf8(file(statement))), {
    accounts: [{
      kind: "checking", bank: "0000", number: "9991", currency: "BRL", balanceCents: 152007, balanceDate: "2026-12-31",
      entries: [{ id: "A1", date: "2026-12-29", cents: -750, kind: "debit", type: "DEBIT", text: "Cafe" }],
    }],
  });
});

test("OFX 2.x XML card statement with CDATA and a UUID account keeps only 4 characters", () => {
  const xml = '<?xml version="1.0" encoding="UTF-8"?>\n<?OFX OFXHEADER="200" VERSION="211"?>\n<OFX><SIGNONMSGSRSV1><SONRS><FI><ORG>Banco Inventado</ORG></FI></SONRS></SIGNONMSGSRSV1><CREDITCARDMSGSRSV1><CCSTMTTRNRS><CCSTMTRS><CURDEF>BRL</CURDEF><CCACCTFROM><ACCTID>0f0f0f0f-aaaa-bbbb-cccc-00000000ab12</ACCTID></CCACCTFROM><BANKTRANLIST><STMTTRN><TRNTYPE>DEBIT</TRNTYPE><DTPOSTED>20261201</DTPOSTED><TRNAMT>-49.90</TRNAMT><FITID>u-1</FITID><NAME><![CDATA[Pão & <Cia>]]></NAME><MEMO/></STMTTRN></BANKTRANLIST></CCSTMTRS></CCSTMTTRNRS></CREDITCARDMSGSRSV1></OFX>';
  const [card] = parseOfx(utf8(xml)).accounts;
  assert.deepEqual([card.kind, card.bank, card.number, card.balanceCents, card.balanceDate], ["card", "Banco Inventado", "ab12", null, null]);
  assert.deepEqual([card.entries[0].cents, card.entries[0].text], [-4990, "Pão & <Cia>"]);
});

test("the whole file on a single line, closed and unclosed leaves mixed", () => {
  const line = file(bankStatement(trn(`${coffee}</MEMO><FITID>A1`) + trn(`${coffee}\n<FITID>A2`))).slice(HEADER.length).replace(/\n/g, "");
  const { entries } = parseOfx(utf8(line)).accounts[0];
  assert.deepEqual(entries.map(({ id, cents, text }) => [id, cents, text]), [["A1", -750, "Cafe"], ["A2", -750, "Cafe"]]);
});

test("header says USASCII/1252 and the bytes are windows-1252", () => {
  const bytes = latin1(file(bankStatement(trn(`${coffee} e pão de açúcar\n<FITID>A1`))));
  assert.equal(parseOfx(bytes).accounts[0].entries[0].text, "Cafe e pão de açúcar");
});

test("header says USASCII/1252 and the bytes are UTF-8", () => {
  assert.equal(one(`${coffee} e pão\n<FITID>A1`).text, "Cafe e pão");
});

test("header says UTF-8 and the bytes are windows-1252, with a BOM free file", () => {
  const header = "OFXHEADER:100\nENCODING:UTF-8\nCHARSET:NONE\n\n";
  const bytes = latin1(file(bankStatement(trn(`${coffee} e pão\n<FITID>A1`)), header));
  assert.equal(parseOfx(bytes).accounts[0].entries[0].text, "Cafe e pão");
});

test("comma decimals and a positive credit (bank 364 fixtures)", () => {
  const entry = one("<TRNTYPE>CREDIT\n<DTPOSTED>20261201\n<TRNAMT>74,40\n<FITID>A1");
  assert.deepEqual([entry.cents, entry.kind], [7440, "credit"]);
});

test("amounts with thousands separators, one decimal, no decimals and a plus sign", () => {
  const amounts = ["-1.234,56", "1,234.56", "-3,4", "+12", "-.5", "0.00"];
  const list = amounts.map((amount, i) => trn(`<DTPOSTED>20261201\n<TRNAMT>${amount}\n<FITID>${i}`)).join("");
  assert.deepEqual(entriesOf(list).map((entry) => entry.cents), [-123456, 123456, -340, 1200, -50, 0]);
});

test("Itaú writes [-03:EST] and late hours stay on the written day", () => {
  assert.equal(one("<DTPOSTED>20261229233000[-03:EST]\n<TRNAMT>-1\n<FITID>A1").date, "2026-12-29");
});

test("entities are decoded and a bare ampersand, quote, backslash and < stay", () => {
  const text = one('<DTPOSTED>20261201\n<TRNAMT>-1\n<FITID>A1\n<MEMO>A &amp; B&#32;&#xE7; C&A "x" \\y 1<2').text;
  assert.equal(text, 'A & B ç C&A "x" \\y 1<2');
});

test("NAME and MEMO are joined once, and a truncated NAME is not repeated", () => {
  const text = (name, memo) => one(`<DTPOSTED>20261201\n<TRNAMT>-1\n<FITID>A1\n<NAME>${name}\n<MEMO>${memo}`).text;
  assert.equal(text("Mercado Ficticio", "MERCADO FICTICIO"), "Mercado Ficticio");
  assert.equal(text("Compra no deb", "Compra no debito Loja X"), "Compra no debito Loja X");
  assert.equal(text("Pix enviado", "Fulano de Tal"), "Pix enviado Fulano de Tal");
});

test("an empty MEMO with no closing tag does not swallow the next fields", () => {
  const entry = one("<MEMO>\n<DTPOSTED>20261201\n<TRNAMT>-2\n<FITID>A1\n<NAME>Loja");
  assert.deepEqual([entry.id, entry.cents, entry.text], ["A1", -200, "Loja"]);
});

test("Banco do Brasil repeats an identical STMTTRN block: it is read once", () => {
  assert.equal(entriesOf(trn(`${coffee}\n<FITID>A1`).repeat(2)).length, 1);
});

test("same FITID on different entries keeps both, with ids that survive a reread", () => {
  const list = trn(`${coffee}\n<FITID>A1`) + trn(`${coffee} 2\n<FITID>A1`) + trn(`${coffee} 3\n<FITID>A1`);
  const ids = entriesOf(list).map((entry) => entry.id);
  assert.deepEqual(ids, ["A1", "A1#2026-12-29:-750", "A1#2026-12-29:-750#2"]);
  assert.deepEqual(entriesOf(list).map((entry) => entry.id), ids);
});

test("no FITID: ids come from date, cents, text and position among equals", () => {
  const other = trn("<DTPOSTED>20261201\n<TRNAMT>-1\n<MEMO>Outro");
  const ids = entriesOf(trn(coffee).repeat(2)).map((entry) => entry.id);
  assert.deepEqual(ids, ["nofitid:2026-12-29:-750:Cafe", "nofitid:2026-12-29:-750:Cafe#2"]);
  assert.deepEqual(entriesOf(other + trn(coffee).repeat(2)).slice(1).map((entry) => entry.id), ids);
});

test("Inter TRNTYPE PAYMENT and Banco do Brasil OTHER are kept raw, the sign gives the kind", () => {
  const entry = (type) => one(`<TRNTYPE>${type}\n<DTPOSTED>20261201\n<TRNAMT>-9.00\n<FITID>A1`);
  assert.deepEqual([entry("PAYMENT").type, entry("PAYMENT").kind, entry("OTHER").type], ["PAYMENT", "debit", "OTHER"]);
});

test("several accounts in one file, savings and an empty list included", () => {
  const savings = bankStatement("", { account: "<BANKID>0000\n<ACCTID>123456-X\n<ACCTTYPE>SAVINGS" });
  const { accounts } = parseOfx(utf8(file(bankStatement(trn(`${coffee}\n<FITID>A1`)) + savings)));
  assert.deepEqual(accounts.map(({ kind, number, entries }) => [kind, number, entries.length]), [["checking", "9991", 1], ["savings", "456X", 0]]);
});

test("an OFX answer with no statement has no accounts", () => {
  assert.deepEqual(parseOfx(utf8(file(""))), { accounts: [] });
});

test("a file that is not OFX, is cut short or has an unreadable entry throws not-statement", () => {
  const cut = file(bankStatement(trn(coffee))).split("</BANKTRANLIST>")[0];
  const bad = file(bankStatement(trn("<DTPOSTED>20261201\n<TRNAMT>abc")));
  const inputs = [utf8(""), utf8("Data,Valor\n01/12/2026,-1"), Uint8Array.of(0x25, 0x50, 0x44, 0x46, 0xff), utf8(cut), utf8(bad)];
  for (const input of inputs) assert.throws(() => parseOfx(input), { code: "not-statement" });
});

/** Payments that came back: the rules.  Run: node lib/__fixtures__/returns-check.mjs
 *
 *  Invented people. Each fixture holds the case where the wrong rule gives a
 *  different answer: two payments of one amount in one week, two tenants with
 *  one name, a total that does not add up.
 */
import { readFileSync } from "fs";
import ts from "typescript";

const js = ts.transpileModule(readFileSync(new URL("../returns.ts", import.meta.url), "utf8"),
  { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
const R = await import("data:text/javascript," + encodeURIComponent(js));

const checks = [];
const t = (name, fn) => {
  try { checks.push([name, Boolean(fn())]); } catch (e) { checks.push([`${name} (threw: ${e.message})`, false]); }
};
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/* ---- the file, in the shape Zego sends it */
const cell = (at, v) => (typeof v === "number" ? `<c r="${at}"><v>${v}</v></c>` : `<c r="${at}" t="inlineStr"><is><t xml:space="preserve">${v}</t></is></c>`);
const HEAD = ["Transaction #", "Initiation Date", "Resident", "Resident Account #", "Property", "Unit", "Reason", "Return Code", "Bill Type", "Amount"];
const sheet = (rows) => `<worksheet><sheetData>${rows.map((r, i) =>
  (r.length ? `<row r="${i + 1}">${r.map((v, c) => (v === "" ? "" : cell("ABCDEFGHIJK"[c] + (i + 1), v))).join("")}</row>` : `<row r="${i + 1}"/>`)).join("")}</sheetData></worksheet>`;
const total = (v) => ["", "", "", "", "", "", "", "", "", v];
const pay = (txn, day, who, acct, amt) => [txn, day, who, acct, "Oak Hollow &amp; Pines", "", "Reversal (Return)", "R01", "Rent", amt];
const report = [
  ["Account ending #1111"], HEAD,
  pay(900000001, "11-30-2026", "Dana Whitlock", "W1_A", "4000.00"), pay(900000002, "12-01-2026", "Rosa Lindqvist", "W2_A", "2,250.00"),
  total("6,250.00"), [],
  ["Account ending #2222"], HEAD, pay(900000003, "12-02-2026", "Theo Marsh", "W3_A", "100.00"), total("100.00"),
];
const read = (rows) => R.readReport(R.sheetRows(sheet(rows)));
const got = read(report);

t("every returned payment in every bank account is read", () => got.returns.length === 3 && !got.problems.length);
t("amounts, days and accounts are right", () => same(got.returns.map((r) => [r.txn, r.cents, r.paidOn, r.bank]), [
  ["900000001", 400000, "2026-11-30", "1111"], ["900000002", 225000, "2026-12-01", "1111"], ["900000003", 10000, "2026-12-02", "2222"]]));
t("an ampersand in a property name is an ampersand", () => got.returns[0].property === "Oak Hollow & Pines");
t("a column added in the middle does not move the amounts", () => {
  const wider = report.map((r) => (r.length < 5 ? r : [...r.slice(0, 4), r === HEAD ? "Email" : "", ...r.slice(4)]));
  const g = read(wider);
  return g.returns.length === 3 && g.returns[0].cents === 400000 && g.returns[0].property === "Oak Hollow & Pines";
});
t("a total that does not add up is said", () => read([...report.slice(0, 4), total("7,000.00")]).problems.length === 1);
t("a row that cannot be read is said, not skipped", () => read([...report.slice(0, 3), pay(900000009, "soon", "Rosa Lindqvist", "W2_A", "50.00")]).problems.some((p) => p.includes("900000009")));
t("a file with no payments in it says so", () => read([["Something else"]]).problems.length === 1);
t("shared strings are read too", () => R.sheetRows(`<row r="1"><c r="A1" t="s"><v>1</v></c></row>`, ["no", "yes"])[0].A === "yes");

t("the report is known by its sender", () => R.isReturnsEmail("Zego <noreply@gozego.com>", "Void, Return and Reversal Summary Report"));
t("somebody else using the subject is not Zego", () => !R.isReturnsEmail("x@gozego.com.evil.test", "Return report") && !R.isReturnsEmail("a@notgozego.com", "Return report"));
t("another Zego email is not a returns report", () => !R.isReturnsEmail("noreply@gozego.com", "Batch Deposit Report"));

/* ---- whose it is */
const tenants = [{ id: 1, name: "Dana Whitlock" }, { id: 2, name: "Rosa Lindqvist" }, { id: 3, name: "Lindqvist, Rosa" }, { id: 4, name: "Theo Marsh" }];
t("a name only one tenant has", () => R.whoseIs({ resident: "DANA  WHITLOCK", account: "W1_A" }, tenants, new Map()) === 1);
t("a name two tenants have is left to a person", () => R.whoseIs({ resident: "Rosa Lindqvist", account: "W2_A" }, tenants, new Map()) === null);
t("an account already matched stays matched", () => R.whoseIs({ resident: "Rosa Lindqvist", account: "W2_A" }, tenants, new Map([["W2_A", 3]])) === 3);
t("nearly the same name is not the same person", () => R.whoseIs({ resident: "Dana Whitlow", account: "" }, tenants, new Map()) === null);

/* ---- what Rent Manager says */
const p = (id, cents, on, reversedOn = null) => ({ id, cents, on, reversedOn });
const ret = { cents: 225000, paidOn: "2026-12-01" };
const books = (pays, ch = [], taken = new Set()) => R.inBooks(ret, pays, ch, taken, 3500);
t("still counted as paid", () => same(books([p(10, 225000, "2026-12-01")]), { state: "standing", paymentId: 10 }));
t("reversed, with its fee", () => same(books([p(10, 225000, "2026-12-01", "2026-12-04")], [{ id: 5, cents: 3500, on: "2026-12-04" }]),
  { state: "reversed", paymentId: 10, reversedOn: "2026-12-04", feeCents: 3500 }));
t("reversed with no fee says there is none", () => books([p(10, 225000, "2026-12-01", "2026-12-04")], [{ id: 5, cents: 3500, on: "2026-09-04" }]).feeCents === null);
t("they paid again two days later: the good payment is not the one that came back",
  () => books([p(11, 225000, "2026-12-03"), p(10, 225000, "2026-12-01")]).paymentId === 10);
t("they paid again and the bad one is reversed: nothing is left to do",
  () => books([p(11, 225000, "2026-12-03"), p(10, 225000, "2026-12-01", "2026-12-04")]).state === "reversed");
t("two that could be it is left to a person", () => books([p(10, 225000, "2026-12-01"), p(11, 225000, "2026-12-01")]).state === "unsure");
t("a payment another return already has is not used twice", () => books([p(10, 225000, "2026-12-01"), p(11, 225000, "2026-12-01")], [], new Set([10])).paymentId === 11);
t("another amount is another payment", () => books([p(10, 225100, "2026-12-01")]).state === "unsure");
t("last month's payment of the same amount is not it", () => books([p(10, 225000, "2026-11-01")]).state === "unsure");

/* ---- the entry */
const one = { txn: "1", cents: 225000, tenantId: 2, enteredAt: null };
const standing = { state: "standing", paymentId: 10 };
const entry = (r = {}, b = standing, fee = 3500) => R.entryFor({ ...one, ...r }, b, fee, "2026-12-05");
t("reverses that payment and adds the fee", () => same(entry(), { txn: "1", tenantId: 2, paymentId: 10, cents: 225000, feeCents: 3500, on: "2026-12-05" }));
t("never twice", () => "no" in entry({ enteredAt: "2026-12-04T10:00:00Z" }));
t("never when Rent Manager already has it", () => "no" in entry({}, { state: "reversed", paymentId: 10, reversedOn: "2026-12-04", feeCents: null }));
t("never on a guess", () => "no" in entry({}, { state: "unsure", why: "x" }) && "no" in entry({ tenantId: null }));
t("never more than the law allows", () => "no" in entry({}, standing, 3501) && !("no" in entry({}, standing, 3500)));
t("the fee goes on insufficient funds and no account, and on nothing else", () =>
  ["R01", "R02", "R03"].every((code) => R.feeFor({ code, reason: "x" }, 3500) === 3500)
  && ["R07", "R08", "R10", "R16", "R29"].every((code) => R.feeFor({ code, reason: "x" }, 3500) === 0)
  && R.feeFor({ code: null, reason: "Insufficient Funds" }, 3500) === 3500 && R.feeFor({ code: null, reason: "Chargeback" }, 3500) === 0);

const bad = checks.filter(([, ok]) => !ok);
for (const [name, ok] of checks) console.log(`${ok ? "ok  " : "FAIL"} ${name}`);
console.log(bad.length ? `\n${bad.length} of ${checks.length} failed` : `\nall ${checks.length} good`);
process.exit(bad.length ? 1 : 0);

/** Entering a returned payment, against a made-up Rent Manager.
 *  Run: node lib/__fixtures__/returns-post-check.mjs
 *
 *  The stand-in keeps a real ledger: a reversal it accepts changes what the
 *  next read says. So "entered twice" is a ledger with two fees on it, not a
 *  count of calls.
 */
import { readFileSync } from "fs";
import ts from "typescript";

const js = (f, map = (s) => s) => "data:text/javascript," + encodeURIComponent(map(ts.transpileModule(
  readFileSync(new URL(`../${f}`, import.meta.url), "utf8"),
  { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText));
const rules = js("returns.ts");
const { enterReturn } = await import(js("returns-post.ts", (s) => s.replace(/from "\.\/returns"/, `from "${rules}"`)));

/** Rent Manager, made up. `how` makes it misbehave. */
function books(how = {}) {
  const led = { payments: [{ id: 10, cents: 90000, on: "2026-12-01", reversedOn: null }], charges: [{ id: 1, cents: 3500, on: "2026-12-02" }] };
  const posts = [];
  return { led, posts,
    read: async () => (how.blind ? null : structuredClone(led)),
    post: async (path, body) => {
      posts.push([path, body]);
      if (/Reversals/.test(path)) {
        if (how.reversal === "refuse") return { ok: false, status: 400, body: "no" };
        if (how.reversal !== "lost") led.payments.find((p) => p.id === body[0].PaymentID).reversedOn = body[0].ReversalDate.slice(0, 10);
        if (how.feeItself) led.charges.push({ id: 50, cents: 3500, on: "2026-12-05" });
        return how.reversal === "timeout" || how.reversal === "lost" ? { ok: false, status: 0, body: "" } : { ok: true, status: 200, body: "" };
      }
      if (how.fee === "refuse") return { ok: false, status: 400, body: "no" };
      led.charges.push({ id: 60 + led.charges.length, cents: Math.round(body[0].Amount * 100), on: body[0].TransactionDate.slice(0, 10) });
      return how.fee === "timeout" ? { ok: false, status: 0, body: "" } : { ok: true, status: 200, body: "" };
    } };
}
function claims() {
  const held = new Set(), let_go = [];
  return { held, let_go,
    take: async (t) => (held.has(t) ? false : (held.add(t), true)),
    release: async (t, why) => { held.delete(t); let_go.push(why); } };
}
const one = { txn: "9001", cents: 90000, paidOn: "2026-12-01", tenantId: 7, enteredAt: null, why: "Insufficient Funds" };
const go = (b, c = claims(), r = {}, fee = 3500) => enterReturn({ ...one, ...r }, new Set(), fee, "2026-12-05", b, c);
const newFees = (b) => b.led.charges.filter((c) => c.id !== 1).length;

const checks = [];
const t = async (name, fn) => {
  try { checks.push([name, Boolean(await fn())]); } catch (e) { checks.push([`${name} (threw: ${e.message})`, false]); }
};

await t("the payment is reversed and one $35 fee is added", async () => {
  const b = books(), o = await go(b);
  return o.state === "entered" && b.led.payments[0].reversedOn === "2026-12-05" && newFees(b) === 1 && o.feeCents === 3500;
});
await t("the fee is Rent Manager's own NSF fee, worded as the office words it", async () => {
  const b = books(); await go(b);
  const [path, [f]] = b.posts[1];
  return path === "/Tenants/7/Charges" && f.ChargeTypeID === 7 && f.Amount === 35 && f.Comment === "(12/1/2026)";
});
await t("an old fee on the account does not count as this one", async () => { const b = books(); await go(b); return b.posts.length === 2; });
await t("pressed twice: the second finds it reversed and sends nothing", async () => {
  const b = books(), c = claims(); await go(b, c); const o = await go(b, c);
  return o.state === "nothing" && newFees(b) === 1 && b.posts.length === 2;
});
await t("two at the same moment: only one is entered", async () => {
  const b = books(), c = claims();
  await Promise.all([go(b, c), go(b, c)]);
  return newFees(b) === 1 && b.posts.filter(([p]) => /Reversals/.test(p)).length === 1;
});
await t("Rent Manager adding the fee by itself does not make two", async () => {
  const b = books({ feeItself: true }), o = await go(b);
  return o.state === "entered" && newFees(b) === 1;
});
await t("a clear refusal enters nothing and can be tried again", async () => {
  const b = books({ reversal: "refuse" }), c = claims(), o = await go(b, c);
  return o.state === "refused" && !c.held.has("9001") && newFees(b) === 0 && c.let_go.length === 1;
});
await t("no answer, but it went in: the ledger is believed and the fee added", async () => {
  const b = books({ reversal: "timeout" }), o = await go(b);
  return o.state === "entered" && newFees(b) === 1;
});
await t("no answer and nothing to show for it: held for a person, no fee, never retried", async () => {
  const b = books({ reversal: "lost" }), c = claims(), o = await go(b, c), again = await go(b, c);
  return o.state === "in_doubt" && newFees(b) === 0 && c.held.has("9001") && again.state === "nothing" && b.posts.length === 1;
});
await t("a fee that got no answer but went in is one fee", async () => { const b = books({ fee: "timeout" }), o = await go(b); return o.state === "entered" && newFees(b) === 1; });
await t("a refused fee says the payment is reversed and the fee is not there", async () => {
  const o = await go(books({ fee: "refuse" })); return o.state === "in_doubt" && o.reversedOn && /refused the NSF fee/.test(o.say);
});
await t("an unreadable ledger enters nothing", async () => { const b = books({ blind: true }); const o = await go(b); return o.state === "nothing" && !b.posts.length; });
await t("no tenant chosen enters nothing", async () => { const b = books(); await go(b, claims(), { tenantId: null }); return !b.posts.length; });
await t("a fee over the legal limit enters nothing", async () => { const b = books(); await go(b, claims(), {}, 4000); return !b.posts.length; });
await t("with no fee set, only the reversal", async () => { const b = books(), o = await go(b, claims(), {}, 0); return o.state === "entered" && newFees(b) === 0; });
await t("no fee wanted, but Rent Manager adds one by itself: a person is told", async () => {
  const o = await go(books({ feeItself: true }), claims(), {}, 0); return o.state === "in_doubt" && o.feeCents === 3500 && /not asked for/.test(o.say);
});

const bad = checks.filter(([, ok]) => !ok);
for (const [name, ok] of checks) console.log(`${ok ? "ok  " : "FAIL"} ${name}`);
console.log(bad.length ? `\n${bad.length} of ${checks.length} failed` : `\nall ${checks.length} good`);
process.exit(bad.length ? 1 : 0);

/** Rent collections: the rules.  Run: node lib/__fixtures__/collections-check.mjs
 *
 *  Every fixture is built so the wrong rule and the right one give
 *  DIFFERENT answers. A fixture that gives one of everything cannot tell
 *  best-of from sum-of-all, and this file has been bitten by that three
 *  times already.
 */
import { readFileSync } from "fs";
import { fileURLToPath } from "url";
import { dirname, join } from "path";
import ts from "typescript";

const here = dirname(fileURLToPath(import.meta.url));
const src = ts.transpileModule(readFileSync(join(here, "..", "collections.ts"), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText;
const C = await import("data:text/javascript," + encodeURIComponent(src));
const P = C.DEFAULT_POLICY;

const checks = [];
const t = (name, fn) => {
  try { checks.push([name, !!fn()]); }
  catch (e) { checks.push([name, false, `threw: ${e.message}`]); }
};

/* ---- what is late, and since when */
const ch = (due, cents = 125000) => ({ due, cents });
t("the 5th is not late", () => C.lateOf([ch("2026-12-01")], "2026-12-05", P).cents === 0);
t("the 6th is", () => { const l = C.lateOf([ch("2026-12-01")], "2026-12-06", P); return l.cents === 125000 && l.since === "2026-12-06"; });
t("November paid on the 3rd leaves December, which is not late: the old demand stops",
  () => C.lateOf([ch("2026-12-01")], "2026-12-03", P).since === null);
t("two months owed: late since the first of them, for both once both are late", () => {
  const l = C.lateOf([ch("2026-11-01"), ch("2026-12-01")], "2026-12-08", P);
  return l.cents === 250000 && l.since === "2026-11-06";
});
t("two months owed on the 3rd: only the first is late", () => C.lateOf([ch("2026-11-01"), ch("2026-12-01")], "2026-12-03", P).cents === 125000);
t("a few cents is not a debt", () => C.lateOf([ch("2026-12-01", 40)], "2026-12-20", P).since === null);
t("December turns into January", () => C.nextDueDay("2026-12-28", P) === "2027-01-01");

/* ---- the demand */
t("given the 6th with ten full days: file the 17th, not the 16th", () => C.fileFrom("2026-12-06", P) === "2026-12-17");
t("a demand for a debt since paid starts no clock", () => C.liveDemand([{ servedOn: "2026-11-07" }], "2026-12-06") === null);
t("the latest demand for this debt is the one that counts",
  () => C.liveDemand([{ servedOn: "2026-12-06" }, { servedOn: "2026-12-12" }], "2026-12-06").servedOn === "2026-12-12");
t("the wording says how much, how long and what follows", () => {
  const w = C.demandWording({ name: "Dana Whitlock", place: "Oak Hollow, Lot 4", amountCents: 125000, on: "2026-12-06" }, P);
  return /\$1,250\.00/.test(w) && /within 10 days/.test(w) && /file a case in court/.test(w) && /collect a debt/.test(w) && /December 6, 2026/.test(w);
});

/* ---- payment plans */
const day = (d, cents) => ({ at: `2026-${d}T12:00:00.000Z`, cents });
const plan = (...parts) => ({ id: "pl", madeAt: "2026-12-07T15:00:00.000Z", balanceAtCents: 120000,
  instalments: parts.map(([dueOn, amountCents], i) => ({ id: `i${i}`, dueOn, amountCents })) });
const two = plan(["2026-12-14", 60000], ["2026-12-28", 60000]);
const J = (p, reads, bal, today, back) => C.judgePlan(p, reads, bal, today, back);
t("due today and unpaid is still open; tomorrow it is missed",
  () => J(two, [], 120000, "2026-12-14").state === "on_track" && J(two, [], 120000, "2026-12-15").state === "behind");
t("one payment keeps one part of the plan, not both", () => {
  const j = J(two, [day("12-13", 60000)], 60000, "2026-12-20");
  return j.items[0].state === "kept" && j.items[1].state === "open" && j.leftCents === 60000;
});
t("a dollar short is still paid", () => J(two, [day("12-13", 60050)], 60050, "2026-12-20").items[0].state === "kept");
t("half of it is missed, with the half said", () => {
  const j = J(two, [day("12-13", 90000)], 90000, "2026-12-15");
  return j.state === "behind" && j.items[0].paidCents === 30000;
});
t("paid late puts it back on track", () => J(two, [day("12-16", 60000)], 60000, "2026-12-17").state === "on_track");
t("paying January's rent does not keep the plan", () => {
  const j = J(plan(["2027-01-10", 60000]), [day("12-31", 245000), { at: "2027-01-03T12:00:00.000Z", cents: 120000 }], 120000, "2027-01-11");
  return j.state === "behind";
});
t("a payment that came back stops keeping the plan once Rent Manager reverses it", () => {
  const reads = [day("12-13", 60000), day("12-17", 123500)];
  const back = [{ cents: 60000, paidOn: "2026-12-13", reversedOn: "2026-12-17" }];
  return J(two, reads, 123500, "2026-12-18", back).state === "behind" && J(two, reads, 123500, "2026-12-18").state === "on_track";
});
t("and before Rent Manager knows, too", () =>
  J(two, [day("12-13", 60000)], 60000, "2026-12-18", [{ cents: 60000, paidOn: "2026-12-13", reversedOn: null }]).state === "behind");
t("one that came back before the plan was made is nothing to do with it", () =>
  J(two, [day("12-13", 60000)], 60000, "2026-12-18", [{ cents: 60000, paidOn: "2026-12-01", reversedOn: null }]).state === "on_track");
t("a balance of nothing finishes the plan", () => J(two, [day("12-13", 0)], 0, "2026-12-14").state === "done");
t("even payments add up to the cent", () => {
  const p = C.splitEvenly(100001, 3, "2026-12-14", 14);
  return p.reduce((s, x) => s + x.amountCents, 0) === 100001 && p[2].dueOn === "2027-01-11";
});

/* ---- the one next step */
const st = (o) => ({ balanceCents: 125000, lateSince: "2026-12-06", demand: null, plan: null, planSize: 0, evictionOpen: false, offered: false, returnedCents: 0, ...o });
const S = (o, today = "2026-12-10") => C.nextStep(st(o), today, P);
t("late with no demand: give it", () => S({}).act === "demand" && S({}).tab === "you");
t("demand given: wait, and say until when", () => S({ demand: { servedOn: "2026-12-06" } }).tab === "waiting");
t("ten days on: ready to file", () => S({ demand: { servedOn: "2026-12-06" } }, "2026-12-16").tab === "waiting" && S({ demand: { servedOn: "2026-12-06" } }, "2026-12-17").act === "file");
const kept = J(two, [], 120000, "2026-12-10");
t("a plan being kept waits", () => S({ plan: kept, planSize: 2 }).tab === "waiting");
t("a single promise does not stop the demand", () => S({ plan: J(plan(["2026-12-14", 120000]), [], 120000, "2026-12-10"), planSize: 1 }).act === "demand");
t("a missed plan needs somebody", () => S({ plan: J(two, [], 120000, "2026-12-15"), planSize: 2 }, "2026-12-15").act === "call");
t("a returned payment comes first, even when Rent Manager says nothing is owed", () => S({ balanceCents: 0, lateSince: null, returnedCents: 90000 }).act === "returned");
t("in court: nothing else is offered", () => S({ evictionOpen: true }).act === "case" && S({ evictionOpen: true }).tab === "waiting");
t("paid in full while in court is not left waiting", () => S({ evictionOpen: true, balanceCents: 0 }).tab === "you");
t("paid up", () => S({ balanceCents: 0, lateSince: null }).tab === "paid");

/* ---- the texts */
const person = (o) => ({ rmTenantId: 7, name: "Dana Whitlock", phone: "+12525550144", status: "Current", balanceCents: 125000, upcomingCents: 0,
  lateCents: 125000, lateSince: "2026-12-06", plan: null, fresh: true, optedOut: false, held: false, evictionOpen: false, returnedCents: 0,
  heardAt: null, lastTextOn: null, ...o });
const all = new Set(C.REMINDERS);
const D = (today, o, sent = [], on = all) => C.remindersDue(today, [person(o)], new Set(sent), on, P);
t("the 6th: one late text, with the amount", () => { const d = D("2026-12-06").drafts; return d.length === 1 && d[0].kind === "late" && /\$1,250\.00/.test(d[0].body); });
t("already in the ledger does not go twice", () => D("2026-12-06", {}, ["late:7:2026-12"]).drafts.length === 0);
t("three days before the 1st: only somebody with rent coming due", () =>
  D("2026-12-29", { balanceCents: 0, lateCents: 0, lateSince: null, upcomingCents: 90000 }).drafts[0]?.kind === "before_due"
  && D("2026-12-29", { balanceCents: 0, lateCents: 0, lateSince: null }).drafts.length === 0);
for (const [why, o] of [["opted out", { optedOut: true }], ["turned off", { held: true }], ["in court", { evictionOpen: true }],
  ["moved out", { status: "Past" }], ["of unknown status", { status: null }], ["whose balance is old", { fresh: false }],
  ["whose payment came back", { returnedCents: 5000 }], ["with no number", { phone: null }]]) {
  t(`nobody ${why} is texted, and the screen says why`, () => { const d = D("2026-12-06", o); return !d.drafts.length && d.skipped.length === 1; });
}
t("somebody who paid is not chased", () => D("2026-12-06", { balanceCents: 0, lateCents: 0, lateSince: null }).drafts.length === 0);
t("somebody keeping to a plan is not chased", () => D("2026-12-08", { balanceCents: 120000, lateCents: 120000, plan: kept }).drafts.length === 0);
t("follow up once a week, not every day", () =>
  D("2026-12-13", {}).drafts[0]?.kind === "follow_up" && D("2026-12-14", { lastTextOn: "2026-12-13" }).drafts.length === 0
  && D("2026-12-20", { lastTextOn: "2026-12-13" }).drafts.length === 1);
t("no follow-up while somebody is talking to them", () => D("2026-12-13", { heardAt: "2026-12-12T15:00:00Z" }).drafts.length === 0);
t("the day before a payment, and the day after a missed one", () =>
  D("2026-12-13", { plan: kept }).drafts[0]?.kind === "promise_eve"
  && D("2026-12-15", { plan: J(two, [], 120000, "2026-12-15") }).drafts[0]?.kind === "promise_missed");
t("a kind switched off is not sent", () => D("2026-12-06", {}, [], new Set(["due_today"])).drafts.length === 0);
t("every wording passes its own rules, fits, and mentions no eviction", () =>
  C.REMINDERS.every((k) => !C.wordingProblem(k, C.DEFAULT_WORDING[k]) && !/evict|court|demand/i.test(C.DEFAULT_WORDING[k]) && !/[{}]/.test(C.fill(C.DEFAULT_WORDING[k], "Dana Whitlock", 1, "2026-12-01"))));
t("a wording cannot lose STOP or the debt line", () =>
  C.wordingProblem("late", "Pay {amount}. Reply STOP") !== null && C.wordingProblem("due_today", "Pay {amount}") !== null);

/* ---- opting out */
t("the carrier's words stop everything", () => ["STOP", "stop.", "Unsubscribe", "OPT OUT", "quit", "Stop all"].every((w) => C.optWords(w) === "all"));
t("asking in a sentence stops rent texts", () => ["Please stop texting me", "don't text me about this", "wrong number", "Take me off this list", "no more messages please"].every((w) => C.optWords(w) === "rent"));
t("START undoes it", () => C.optWords("Start") === "start");
t("a repair is not an opt-out", () => ["the water won't stop running", "can you stop by tomorrow", "please cancel my appointment", "it's the end unit", "don't text me back until 5, at work"]
  .every((w) => C.optWords(w) === null));

/* ---- reading a promise out of a text */
const RP = (s) => C.readPromise(s, "2026-11-17"); // a Tuesday
t("'I can pay 400 on Friday' is $400 on Fri Nov 20", () => {
  const r = RP("I can pay 400 on Friday"); return r && r.cents === 40000 && r.dueOn === "2026-11-20";
});
t("'$1,250.50 tomorrow'", () => { const r = RP("I'll send $1,250.50 tomorrow"); return r && r.cents === 125050 && r.dueOn === "2026-11-18"; });
t("a date before the amount: 'on 11/27 I'll pay 300'", () => {
  const r = RP("on 11/27 I'll pay 300"); return r && r.cents === 30000 && r.dueOn === "2026-11-27";
});
t("'the 3rd' after the 17th is next month's 3rd", () => {
  const r = RP("I get paid and can pay 600 on the 3rd"); return r && r.dueOn === "2026-12-03" && r.cents === 60000;
});
t("an hour is not money: 'pay at 11 friday' has no amount", () => RP("I will pay at 11 friday") === null);
t("a year is not money: 'pay friday, 2026'", () => RP("I will pay friday 2026") === null);
t("Friday said ON a Friday means next Friday, not today",
  () => C.readPromise("pay 200 friday", "2026-11-20").dueOn === "2026-11-27");
t("an amount with no day is not a promise", () => RP("I can pay 400") === null);
t("no talk of paying is not a promise", () => RP("the water heater broke on friday, 40 gallon") === null);

/* ---- report */
let failed = 0;
for (const [name, ok, why] of checks) {
  if (!ok) failed++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${why ? ` (${why})` : ""}`);
}
console.log(`\n${checks.length - failed} of ${checks.length} passed`);
process.exit(failed ? 1 : 0);

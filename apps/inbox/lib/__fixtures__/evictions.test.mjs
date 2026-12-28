/** An eviction case: the waiting periods, what stops a filing, the next step,
 *  and what lands on the forms. Every tenant here is made up.
 *  Run: node lib/__fixtures__/evictions.test.mjs */
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, join } from "node:path";
import ts from "typescript";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "../..");
const read = (p) => readFileSync(join(root, p), "utf8");
const bare = (s) => s.replace(/\/\*[\s\S]*?\*\/|(?<!:)\/\/[^\n]*/g, "");
const out = mkdtempSync(join(tmpdir(), "evict-"));
for (const f of ["evictions", "court-forms"]) {
  writeFileSync(join(out, `${f}.mjs`), ts.transpileModule(read(`lib/${f}.ts`), {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText.replace(/from "\.\/([\w-]+)"/g, 'from "./$1.mjs"'));
}
const load = (f) => import(pathToFileURL(join(out, `${f}.mjs`)).href);
const E = await load("evictions"), F = await load("court-forms");

const checks = [];
const t = (name, fn) => {
  let ok = false, why = "";
  try { ok = Boolean(fn()); } catch (e) { why = ` (threw: ${e.message})`; }
  checks.push([name + why, ok]);
};

const facts = (o = {}) => ({
  ...E.emptyFacts(), county: "Pasquotank",
  plaintiff: { name: "Maple Row Homes LLC", street: "10 Example Rd", city: "Elizabeth City, NC 27909", county: "Pasquotank", phone: "" },
  signer: "Robin Vale", signerKnows: true,
  defendants: [{ name: "Nora Penfield", street: "211 Juniper Ct", city: "Elizabeth City, NC 27909", county: "Pasquotank",
    phone: "", military: "no", militaryFacts: "SCRA search" }],
  premises: "211 Juniper Ct, Elizabeth City, NC 27909", rentCents: 95000, rentDueOn: "2026-12-01", lease: "written",
  ground: "rent", pastDueCents: 95000, homeOwner: "landlord", federal: "no", demandOn: "2026-12-07", ...o,
});
const kase = (o = {}) => ({ id: "a", status: "preparing", facts: facts(), approvedAt: null, filedOn: null, envelope: null,
  caseNumber: null, courtAt: null, serviceOn: null, servedOn: null, servedHow: null, returnedWhy: null, judgmentOn: null, appealOn: null, writOn: null, lockoutAt: null,
  possessionOn: null, ...o });
const stops = (f, day) => E.gaps(f, day).filter((g) => g.level === "stop").map((g) => g.say).join(" | ");
const at = (d, h = 15) => Date.parse(`${d}T${String(h).padStart(2, "0")}:00:00Z`);

/* ---- days ---- */
t("Memorial Day 2027 is May 31, and May 24 is not", () => E.courtClosed("2027-05-31") && !E.courtClosed("2027-05-24"));
t("Memorial Day 2026 is May 25, and June 1 is open", () => E.courtClosed("2026-05-25") && !E.courtClosed("2026-06-01"));
t("Good Friday, MLK, Labor Day, both Thanksgiving days", () =>
  ["2026-04-03", "2026-01-19", "2026-09-07", "2026-11-26", "2026-11-27"].every(E.courtClosed));
t("a holiday on a Saturday is kept on the Friday", () => E.courtClosed("2026-07-03") && !E.courtClosed("2026-07-06"));
t("New Year's Day 2028, a Saturday, closes the last Friday of 2027", () => E.courtClosed("2027-12-31"));
t("an ordinary Tuesday is open", () => !E.courtClosed("2026-12-29"));

/* ---- the wait ---- */
t("ten FULL days: a demand on the 7th is not ripe on the 17th", () => E.fileFrom(facts()).earliest === "2026-12-18");
t("Cade's own policy, demand on the 6th and file on the 17th, fits", () =>
  E.fileFrom(facts({ demandOn: "2026-12-06" })).safe === "2026-12-17");
t("a last day on a Saturday moves the safe day past Monday", () => {
  const f = E.fileFrom(facts({ demandOn: "2026-12-09" })); // the 19th is a Saturday
  return f.earliest === "2026-12-20" && f.safe === "2026-12-22";
});
t("thirty days where a federal program covers the home", () => E.fileFrom(facts({ federal: "yes" })).earliest === "2027-01-07");
t("ten days to appeal, then the writ", () => E.writFrom("2026-10-05") === "2026-10-16");

/* ---- what stops a filing ---- */
t("a complete case has nothing stopping it", () => stops(facts(), "2026-12-18") === "");
t("a day early is stopped", () => /have not run/.test(stops(facts(), "2026-12-17")));
t("under a lease clause the wait is a warning, not a stop", () => {
  const f = facts({ ground: "breach", breach: "Failure to pay rent" });
  return stops(f, "2026-12-10") === "" && E.gaps(f, "2026-12-10").some((g) => /have not run/.test(g.say));
});
t("but not where the federal notice applies", () =>
  /have not run/.test(stops(facts({ ground: "breach", breach: "x", federal: "yes" }), "2026-12-20")));
t("no demand, no unpaid-rent case", () => /Record the day/.test(stops(facts({ demandOn: "" }), "2026-12-18")));
t("an oral lease cannot have a clause", () => /oral lease/i.test(stops(facts({ ground: "breach", breach: "x", lease: "oral" }), "2026-12-18")));
t("a lease that has not ended yet", () => /does not end/.test(stops(facts({ ground: "ended", leaseEndsOn: "2026-12-31" }), "2026-12-18")));
t("$10,000 exactly is allowed and a cent more is not", () =>
  stops(facts({ pastDueCents: 1_000_000 }), "2026-12-18") === "" && /10,000/.test(stops(facts({ pastDueCents: 1_000_001 }), "2026-12-18")));
t("damage counts toward it", () => /10,000/.test(stops(facts({ pastDueCents: 900_000, damageCents: 200_000 }), "2026-12-18")));
t("an unchecked military answer stops it, for the second tenant too", () => {
  const f = facts(); f.defendants.push({ ...f.defendants[0], name: "Theo Penfield", military: "" });
  return /military/.test(stops(f, "2026-12-18"));
});
t("active duty stops it", () => {
  const f = facts(); f.defendants[0].military = "yes"; return /lawyer/.test(stops(f, "2026-12-18"));
});
/* Under a lease clause the wait itself is only a warning, so nothing else stops this one. */
t("a demand dated in the future stops it", () =>
  /in the future/.test(stops(facts({ ground: "breach", breach: "x", demandOn: "2026-12-20" }), "2026-12-18")));
t("a signer without first-hand knowledge stops it", () => /first-hand/.test(stops(facts({ signerKnows: false }), "2026-12-18")));
t("a company named without LLC is questioned", () => {
  const f = facts(); f.plaintiff.name = "Maple Row Homes";
  return E.gaps(f, "2026-12-18").some((g) => g.level === "check" && /exact legal name/.test(g.say))
    && !E.gaps(facts(), "2026-12-18").some((g) => /exact legal name/.test(g.say));
});

/* ---- the next step ---- */
const need = (o, now) => { const s = E.nextStep(kase(o), now); return `${s.tab}:${s.need}`; };
t("details first", () => need({ facts: E.emptyFacts() }, at("2026-12-18")) === "you:facts");
t("then the owner, even while the ten days run", () => need({}, at("2026-12-10")) === "you:approve");
t("approved early, it waits for the day", () => need({ approvedAt: "x" }, at("2026-12-10")) === "waiting:file");
t("and on the day it asks to be filed", () => need({ approvedAt: "x" }, at("2026-12-18")) === "you:file");
const filed = { status: "filed", approvedAt: "x", filedOn: "2026-12-18" };
t("awaiting the clerk, then chasing the clerk", () =>
  need(filed, at("2026-12-21")) === "waiting:number" && need(filed, at("2026-12-22")) === "you:number");
const numbered = { ...filed, caseNumber: "26CV000001-690" };
t("a court date is asked for", () => need(numbered, at("2026-12-22")) === "you:court");
const dated = { ...numbered, courtAt: "2027-01-05T14:00:00Z" };
t("the sheriff, then proof of service two days before court, then the hearing, then the result", () =>
  need(dated, at("2026-12-29")) === "you:serve"
  && need({ ...dated, serviceOn: "2026-12-29" }, at("2027-01-02")) === "waiting:served"
  && need({ ...dated, serviceOn: "2026-12-29" }, at("2027-01-03")) === "you:served"
  && need({ ...dated, serviceOn: "2026-12-29", servedOn: "2026-12-30" }, at("2027-01-03")) === "waiting:result"
  && need({ ...dated, serviceOn: "2026-12-29" }, at("2027-01-05", 14)) === "you:result");
t("judgment waits out the appeal", () =>
  need({ status: "judgment", judgmentOn: "2026-10-05" }, at("2026-10-15")) === "waiting:writ"
  && need({ status: "judgment", judgmentOn: "2026-10-05" }, at("2026-10-16")) === "you:writ");
t("the sheriff has five days", () =>
  need({ status: "writ", writOn: "2026-10-16" }, at("2026-10-21")) === "waiting:lockout"
  && need({ status: "writ", writOn: "2026-10-16" }, at("2026-10-22")) === "you:lockout");
t("belongings are held 7 days, a tenant's own home 21", () =>
  E.holdUntil({ possessionOn: "2026-10-01", facts: facts() }) === "2026-10-08"
  && E.holdUntil({ possessionOn: "2026-10-01", facts: facts({ homeOwner: "tenant" }) }) === "2026-10-22");
t("a judgment is old after 30 days, not on the 30th", () =>
  !E.judgmentIsOld({ judgmentOn: "2026-10-01" }, "2026-10-31") && E.judgmentIsOld({ judgmentOn: "2026-10-01" }, "2026-11-01"));
t("a rejected filing comes back to be corrected, and says so", () =>
  E.nextStep(kase({ approvedAt: "x", returnedWhy: "Wrong county" }), at("2026-12-18")).say === "Correct and file again");
t("undo goes back one thing at a time", () => {
  const a = E.stepBack(kase({ ...dated, serviceOn: "x" })), b = E.stepBack(kase(numbered)), c = E.stepBack(kase(filed));
  return Object.keys(a).join() === "service_on" && Object.keys(b).join() === "case_number" && c.status === "preparing";
});
t("a reopened case returns to where it was", () =>
  E.stepBack(kase({ status: "closed", ...{ filedOn: "x", judgmentOn: "x" } })).status === "judgment"
  && E.stepBack(kase({ status: "closed" })).status === "preparing");

/* ---- places and money ---- */
t("homes as the parks file them", () =>
  E.homeAddress("1148 Northside Rd01", "1148 Northside Rd, Elizabeth City, NC 27909").street === "1148 Northside Rd, Lot 1"
  && E.homeAddress("1140 Northside Rd, Lot #02", "1140 Northside Rd, Elizabeth City, NC 27909").street === "1140 Northside Rd, Lot 2"
  && E.homeAddress("Unit A", "907 Maple St, Elizabeth City, NC 27909").street === "907 Maple St, Unit A"
  && E.homeAddress("108 Kelly Dr", "108 Kelly Dr, Elizabeth City, NC 27909").street === "108 Kelly Dr");
t("a lot on another street keeps its own street and the park's town", () => {
  const h = E.homeAddress("3117 Lady Viola Dr", "1800 Pamalee Dr, Fayetteville, NC 28301");
  return h.street === "3117 Lady Viola Dr" && h.city === "Fayetteville, NC 28301";
});
t("the town of Hertford is in Perquimans, and Ahoskie is in Hertford", () =>
  E.countyOf("Hertford, NC 27944") === "Perquimans" && E.countyOf("Ahoskie, NC 27910") === "Hertford");
t("amounts", () => E.toCents("$1,250.5") === 125050 && E.toCents("") === null && E.toCents("12 x") === undefined);
t("rubbish from a browser becomes an empty case, not a crash", () =>
  E.readFacts(null).defendants.length === 1 && E.readFacts({ rentDueOn: "2026-02-31", pastDueCents: "9", ground: "x" }).ground === ""
  && E.realDay("2026-02-31") === "");

/* ---- the forms ---- */
const ids = (o, old = false) => F.formsFor(kase(o), old).map((x) => x.id).join();
t("a declaration for each tenant", () => {
  const f = facts(); f.defendants.push({ ...f.defendants[0], name: "Theo Penfield" });
  return ids({}) === "complaint,summons,scra1" && ids({ facts: f }) === "complaint,summons,scra1,scra2";
});
t("a dismissal once it is filed", () => /dismissal/.test(ids(filed)));
t("the writ after judgment, with the extra request only when it is old", () =>
  ids({ status: "judgment", judgmentOn: "2026-10-01" }).startsWith("writ,") && ids({ status: "judgment", judgmentOn: "2026-10-01" }, true).startsWith("oldwrit,writ"));
const put = (k, ask) => F.formsFor(k, false)[0].answers.find((a) => a.ask === ask)?.put;
t("the total is rent and damage together", () => put(kase({ facts: facts({ damageCents: 5000 }) }), "Total amount due") === "1,000.00");
t("a breach description is not printed under another reason", () =>
  put(kase({ facts: facts({ breach: "left over" }) }), "Description of breach") === "");

/* ---- the routes ---- */
const step = bare(read("app/api/evictions/[id]/route.ts"));
const all = ["app/api/evictions/route.ts", "app/api/evictions/people/route.ts", "app/api/evictions/[id]/route.ts"].map((p) => bare(read(p)));
t("every way in asks for an admin", () => all.every((s) =>
  (s.match(/export async function (GET|POST)/g) ?? []).length === (s.match(/me\.role !== "admin"/g) ?? []).length));
const block = (name) => { const a = step.indexOf(`case "${name}"`); return step.slice(a, step.indexOf('\n    case "', a + 5)); };
t("only the owner approves", () => /!me\.reads_all_dms/.test(block("approve")));
t("and approves what was on the screen", () => /updatedAt/.test(block("approve")));
t("changed details lose the approval", () => /approved_at: null/.test(block("facts")));
t("nothing is recorded as filed without it", () => /!c\.approvedAt/.test(block("filed")));
t("nothing here writes to a tenant, a court or the web", () =>
  all.every((s) => !/fetch\(|twilio|sendSms|postmark|pushToStaff|collection_accounts"\)\s*\.(insert|update|upsert)/i.test(s)));
const open = bare(read("lib/evictions-data.ts"));
const oe = open.slice(open.indexOf("export async function openEvictions"), open.indexOf("export const notThere"));
t("the rent screen's question never answers none for a failed read", () => /if \(error\) throw/.test(oe) && /supabaseAdmin\(\)/.test(oe));

let bad = 0;
for (const [n, ok] of checks) { console.log(`${ok ? "  ok " : "FAIL "} ${n}`); if (!ok) bad++; }
console.log(bad ? `\n${bad} of ${checks.length} failed` : `\n${checks.length} checks: an eviction case holds`);
process.exit(bad ? 1 : 0);

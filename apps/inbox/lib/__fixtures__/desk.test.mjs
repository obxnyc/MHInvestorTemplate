/** What a repair needs next, who is offered for it, and when two tickets are
 *  one repair. Also the rules on the route that moves a job.
 *  Run: node lib/__fixtures__/desk.test.mjs */
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, join } from "node:path";
import ts from "typescript";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "../..");
const read = (p) => readFileSync(join(root, p), "utf8");
const bare = (s) => s.replace(/\/\*[\s\S]*?\*\/|(?<!:)\/\/[^\n]*/g, "");

/* The real files, compiled side by side: desk.ts leans on two others. */
const out = mkdtempSync(join(tmpdir(), "desk-"));
for (const f of ["desk", "jobs", "intake-view", "prompts", "split", "visit-talk", "office-hours", "zone"]) {
  writeFileSync(join(out, `${f}.mjs`), ts.transpileModule(read(`lib/${f}.ts`), {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText.replace(/from "\.\/([\w-]+)"/g, 'from "./$1.mjs"'));
}
const load = (f) => import(pathToFileURL(join(out, `${f}.mjs`)).href);
const D = await load("desk");
const { tradeOf } = await load("prompts");
const { problemsIn } = await load("split");

const checks = [];
const t = (name, fn) => {
  let ok = false, why = "";
  try { ok = Boolean(fn()); } catch (e) { why = ` (threw: ${e.message})`; }
  checks.push([name + why, ok]);
};

const NOW = Date.parse("2026-12-28T15:00:00Z");
const at = (h) => new Date(NOW + h * 3600e3).toISOString();
const job = (o = {}) => ({
  id: "a", summary: "Back door sticks", detail: null, status: "new", urgency: 3,
  tradeId: null, unitId: "u1", propertyId: "p1", marketId: "m1", where: "116 Tiff Ln",
  vendorId: null, staffId: null, who: null, scheduledFor: null, dueAt: null,
  createdAt: at(-48), completedAt: null, assignedAt: null, partsAt: null, followUpAt: null, finding: null,
  tenantToldAt: null, conversationId: "c1", threadOpen: true, ...o });
const step = (o) => D.nextStep(job(o), NOW);
const David = { vendorId: "v1", who: "David" };

/* As they arrived on 27 and 28 December 2026. */
const TIFF = "116 Tiff Ln, 116 Tiff Ln — No Heat Thermostat Isn&#39;t Working — assigned to <Unassigned>";
const FORM = "96 Tenant Web Access \n The following issue was submitted via TWA:\nIssue Title: No Heat Thermostat Isn&#39;t Working\nDescription: Thermostat unit Stop working, furnace is out.\nAssigned To: <Unassigned>\n\nTenant: Hollomon, Tammy\nNumber: (555) 555-0100";
const CUT = FORM.slice(0, 120);

// --- reading it ---
t("the title is what is wrong and nothing else",
  () => D.jobTitle(TIFF) === "No Heat Thermostat Isn't Working");
t("the same from the email itself", () => D.jobTitle(CUT, "a note") === "No Heat Thermostat Isn't Working");
t("a title typed by hand is left alone", () => D.jobTitle("Gutter — back left corner") !== "" && D.jobTitle("Gutter hanging") === "Gutter hanging");
t("the tenant's words come out without the form",
  () => D.jobWords(TIFF, FORM) === "Thermostat unit Stop working, furnace is out.");
t("no heat is an emergency however it was filed", () => D.urgencyOf(job({ summary: TIFF })) === 1);
t("unless a person has said otherwise", () => D.urgencyOf(job({ summary: TIFF, urgencySet: true })) === 3);
t("an ordinary text in the list is not rewritten",
  () => D.plainSubject("I'm home — come by any time") === "I'm home — come by any time");

// --- which trade ---
t("no heat is heating", () => D.tradeFromText(TIFF, FORM) === "hvac");
t("a leaking door is a door", () => D.tradeFromText("Backdoor is leaking") === "handyman");
t("a stove that will not heat is an appliance", () => D.tradeFromText("Eye on stove no longer heating") === "appliance");
t("nothing to go on is no answer", () => D.tradeFromText("Please call me") === null);
/* The words "Tenant" and "operating" hold an ant and a rat. */
t("a no-heat request is not asked the pest questions",
  () => tradeOf("96 Tenant Web Access. No heat, not operating") === "hvac");
t("ants still are", () => tradeOf("There are ants in the kitchen") === "pest");
t("and a clogged drain is still plumbing", () => tradeOf("the drain is clogged") === "plumbing");

// --- the one next step, in order ---
t("no home comes before everything", () => step({ unitId: null, ...David }).need === "place");
t("then who", () => step().need === "assign");
t("a new vendor with no date is given a day before being chased",
  () => step({ ...David, status: "assigned", assignedAt: at(-3) }).tab === "waiting"
     && step({ ...David, status: "assigned", assignedAt: at(-30) }).need === "date");
t("an emergency is chased the same day",
  () => step({ ...David, status: "assigned", urgency: 1, assignedAt: at(-3) }).need === "date");
t("a visit still to come is not yours to do",
  () => step({ ...David, status: "scheduled", scheduledFor: at(20) }).tab === "waiting");
t("nor is one that started an hour ago",
  () => step({ ...David, status: "scheduled", scheduledFor: at(-1) }).tab === "waiting");
t("one from yesterday is", () => step({ ...David, status: "scheduled", scheduledFor: at(-24) }).need === "check");
t("parts wait, then are asked about",
  () => step({ ...David, status: "needs_parts", partsAt: at(-24) }).tab === "waiting"
     && step({ ...David, status: "needs_parts", partsAt: at(-24 * 6) }).need === "parts");
const out1 = { ...David, status: "in_progress" };
t("been out and not finished is under way, and says when to ask",
  () => { const x = step({ ...out1, followUpAt: at(20) });
    return x.tab === "waiting" && /work incomplete\. Follow up Tue, Dec 29/.test(x.say); });
t("the morning it falls due it is the office's again",
  () => step({ ...out1, followUpAt: at(-1) }).need === "follow"
     && /Follow up with David/.test(step({ ...out1, followUpAt: at(-1) }).say));
t("a reminder counts before anybody has been, and while waiting on a part",
  () => step({ ...David, status: "assigned", assignedAt: at(-90), followUpAt: at(5) }).tab === "waiting"
     && step({ ...David, status: "needs_parts", partsAt: at(-24), followUpAt: at(-1) }).need === "follow");
t("a finished repair is never followed up", () => step({ ...David, status: "done", completedAt: at(-900), followUpAt: at(-1) }).tab === "done");
t("a day to go back is waited for, then asked about",
  () => /returning/.test(step({ ...out1, scheduledFor: at(20) }).say)
     && step({ ...out1, scheduledFor: at(20) }).tab === "waiting"
     && /Confirm return visit/.test(step({ ...out1, scheduledFor: at(-20) }).say));
t("the tenant is told somebody came, and no day is made up",
  () => { const s = D.tenantDraft(job(out1), "Tammy"); return /has visited/.test(s) && !/day,/.test(s); });
{
  const route = bare(read("app/api/jobs/[id]/step/route.ts"));
  const been = route.slice(route.indexOf('case "been"'), route.indexOf('case "done"'));
  t("saying somebody has been texts nobody", () => been.length > 400 && !/textVendor|pushToStaff|jobsLink/.test(been));
  t("it clears the day that has passed, or the job goes straight back to asking",
    () => /scheduled_for: back, due_at: null, follow_up_at: follow/.test(been));
  t("a job with no day to go back must have a day to ask", () => /if \(!back && \(!follow/.test(been));
  t("what was wrong and the cost are never required while it is out", () => !/finding|cost/i.test(been));
  for (const act of ["assign", "schedule", "parts", "done", "reopen", "unassign"]) {
    const part = route.slice(route.indexOf(`case "${act}": {`) + 6).split(/\n    case "/)[0];
    t(`${act} clears the reminder`, () => /follow_up_at: null/.test(part));
  }
  t("and is only taken from the state it was read in", () => /\.eq\("status", job\.status\)/.test(been));
}
const fixed = { ...David, status: "done", completedAt: at(-2) };
t("a finished repair asks for the tenant to be told", () => step(fixed).need === "wrap");
t("and stops once they have been", () => step({ ...fixed, tenantToldAt: at(-1) }).tab === "done");
t("being told BEFORE it was finished does not count",
  () => step({ ...fixed, tenantToldAt: at(-5) }).need === "wrap");
t("old finished work does not ask", () => step({ ...fixed, completedAt: at(-24 * 20) }).tab === "done");
t("nor does work on a closed conversation", () => step({ ...fixed, threadOpen: false }).tab === "done");

// --- the order ---
t("emergencies, then a missed visit, then oldest", () => [
  job({ id: "new", createdAt: at(-1) }), job({ id: "old", createdAt: at(-90) }),
  job({ id: "missed", createdAt: at(-2), ...David, scheduledFor: at(-24) }),
  job({ id: "heat", summary: "No heat", createdAt: at(-1) }),
].sort(D.byDesk(NOW)).map((j) => j.id).join() === "heat,missed,old,new");

// --- who is offered ---
const v = (id, o) => ({ id, name: id, company: null, phone: null, canText: true,
  preferred: false, trades: ["hvac"], markets: [], insuredUntil: null, ...o });
const did = (vendorId, tradeId, propertyId) => ({ vendorId, tradeId, propertyId, status: "done" });
const offered = (vendors, history = []) =>
  D.offersFor("hvac", job(), vendors, history).map((o) => o.vendor.id).join();
t("only people who do the work", () => offered([v("plumber", { trades: ["plumbing"] }), v("david")]) === "david");
t("the one you call first is first, whatever the history",
  () => offered([v("busy"), v("first", { preferred: true })],
    Array(9).fill(did("busy", "hvac", "p1"))) === "first,busy");
t("then whoever has worked at that home",
  () => offered([v("a"), v("b")], [did("b", "hvac", "p1"), did("a", "hvac", "p2")]) === "b,a");
t("somebody who only works elsewhere is not offered",
  () => offered([v("far", { markets: ["m2"] }), v("near", { markets: ["m1"] })]) === "near");
t("no trade, nobody guessed at", () => D.offersFor(null, job(), [v("david")], []).length === 0);

// --- the words ---
t("the vendor is told where, what and who, and never the number", () => {
  const s = D.vendorDraft(job({ summary: TIFF, detail: FORM }), { name: "Hollomon, Tammy", phone: "(555) 555-0100" });
  return /EMERGENCY/.test(s) && /116 Tiff Ln/.test(s) && /furnace is out/.test(s)
    && /Tenant: Tammy\. Call them from the link/.test(s) && !/555/.test(s) && !/&#39;|TWA|Unassigned/.test(s);
});
t("the tenant is never given a day nobody set",
  () => !/Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday/.test(
    D.tenantDraft(job({ ...David, status: "assigned", dueAt: at(20) }), "Tammy")));
t("and is given the one that was",
  () => /Tuesday, December 29 at 10:00 AM/.test(
    D.tenantDraft(job({ ...David, status: "scheduled", scheduledFor: at(24) }), "Hollomon, Tammy")));

// --- one repair written down twice ---
const first = job({ id: "one", summary: TIFF, detail: FORM });
const second = job({ id: "two", summary: CUT, detail: "Dispatched to David and he went Sunday" });
t("the two Tiff Ln tickets are seen to be one", () => D.twinOf(first, [first, second])?.id === "two"
  && D.twinOf(second, [first, second])?.id === "one");
t("two different faults at one home are not",
  () => D.twinOf(first, [first, job({ id: "x", summary: "Sink leaking" })]) === null);
t("nor the same fault next door", () => D.twinOf(first, [{ ...second, unitId: "u2" }]) === null);
t("nor one already closed", () => D.twinOf(first, [{ ...second, status: "cancelled" }]) === null);

// --- one request, two repairs ---
const portal = (title, said) => [`110 Main St, 110 Main St — ${title} — assigned to <Unassigned>`,
  `96 Tenant Web Access \n The following issue was submitted via TWA:\nIssue Title: ${title}\nDescription: ${said}\nAssigned To: <Unassigned>\n\nTenant: Penfield, Nora`];
const smoke = problemsIn(...portal("Smoke Decter ,ceiling has wet spots",
  "the smoke decter has stop working they keep going off and the batteries have been changed. also the ceiling above the glass door has what appears to be wet spots "));
t("a smoke detector and a wet ceiling are two", () => smoke.map((p) => p.title).join("|") === "Smoke Decter|Ceiling has wet spots");
t("each keeps only its own words", () => /batteries/.test(smoke[0].words) && !/ceiling/.test(smoke[0].words)
  && /glass door/.test(smoke[1].words) && !/batteries/.test(smoke[1].words));
t("the wet ceiling is a leak and the detector is not", () => smoke[0].tradeId === "electrical" && smoke[1].tradeId === "roofing");
t("a list of three is three", () => problemsIn("bathroom sink/stove/living room ceiling fan").map((p) => p.tradeId).join() === "plumbing,appliance,electrical");
t("'lastly' starts another, when the title says nothing", () => problemsIn(...portal("Multiple",
  "The stove eyes cut randomly. Also, I would like to confirm the emergency heat has been fixed. Lastly, my mailbox is inaccessible.")).length === 3);
for (const [title, said] of [
  ["Living room and kitchen floor falling in", "Floors are loose and in parts disconnected"],
  ["A lot of Water is running under the house", "It looks like it is coming from either the fridge or dishwasher."],
  ["Washer/dryer", "Neither one will start."],
  ["A/C stand falling over", "stand the A/C is on is leaning over"],
  ["Heat", "It's blowing out cold air. Also it is making it colder in the house."],
  ["Mice", "I continue to see mice inside the home(Friday and today). I also would like any openings sealed."],
  ["AC Unit", "The AC unit will not come on. The heat also will not come on."],
]) t(`"${title}" is one`, () => problemsIn(...portal(title, said)).length === 0);
t("a ticket that has been split is not offered again",
  () => smoke.every((p) => problemsIn(p.title, p.words).length === 0));
t("and its halves are not called the same repair", () => {
  const [a, c] = smoke.map((p, i) => job({ id: `s${i}`, summary: p.title, detail: p.words }));
  return D.twinOf(a, [a, c]) === null;
});

// --- the route that moves a job ---
const src = bare(read("app/api/jobs/[id]/step/route.ts"));
const block = (name) => {
  const i = src.indexOf(`case "${name}": {`);
  if (i < 0) throw new Error(`no ${name} step`);
  let depth = 0;
  for (let k = src.indexOf("{", i); k < src.length; k++) {
    if (src[k] === "{") depth++;
    if (src[k] === "}" && --depth === 0) return src.slice(i, k);
  }
  throw new Error("unbalanced");
};
t("only the desk and maintenance staff may move a job, and staff only by their own steps", () =>
  /if \(!canWorkRepairs\(me\.role\)\) return no\(/.test(src) && /if \(!desk && !TECH_STEPS\.includes\(String\(b\.action\)\)\) return no\(/.test(src));
t("nobody is texted unless it was asked for, assigned or added", () => {
  const calls = src.split("await textVendor(").length - 1;
  const guarded = ["assign", "add"].every((a) =>
    /if \(wantsText\) \{(?:[^{}]|\{[^{}]*\})*$/.test(block(a).split("await textVendor(")[0]));
  return calls === 2 && guarded;
});
t("somebody added is on it before they are texted, and off it if the text fails", () => {
  const b = block("add");
  return b.indexOf(".insert(") > 0 && b.indexOf(".insert(") < b.indexOf("await textVendor(")
    && /if \(!sent\.ok\)[\s\S]*\.delete\(\)\.eq\("id", row\.id\)/.test(b);
});
t("the job is claimed before the text goes", () => {
  const b = block("assign");
  return b.indexOf("await claim") > 0 && b.indexOf("await claim") < b.indexOf("await textVendor(");
});
t("and put back when it does not go", () => /if \(!sent\.ok\)[\s\S]*update\(before\)/.test(block("assign")));
t("the only thing taken away is who else is on it", () =>
  src.split(".delete(").slice(0, -1).every((x) => /from\("work_order_helpers"\)$/.test(x)));
t("combining refuses two different homes", () => /other\.unit_id !== job\.unit_id/.test(block("combine")));
t("a split takes the first ticket before making the others, and puts it back if they fail", () => {
  const b = block("split"), took = b.indexOf('.eq("summary", job.summary)');
  return took > 0 && took < b.indexOf(".insert(") && /if \(madeError[\s\S]*summary: job\.summary, detail: job\.detail/.test(b);
});
t("every split ticket keeps the home and the conversation", () => {
  const b = block("split");
  return /unit_id: job\.unit_id/.test(b) && /conversation_id: job\.conversation_id/.test(b);
});
t("the thread offers the ticket that is there before a new one", () => {
  const s = bare(read("components/SendTo.tsx"));
  return s.indexOf("if (ticketId)") > 0 && s.indexOf("if (ticketId)") < s.indexOf("Create work order")
    && /ticketId=\{data\.jobs/.test(bare(read("components/ThreadPane.tsx")));
});

{
  const desk = bare(read("components/MaintenanceDesk.tsx")), panel = bare(read("components/JobPanel.tsx"));
  t("every route a personal link opens asks who is on the work order",
    () => ["complete", "invoice", "schedule", "note"].every((r) =>
      /onJob\(db, [^)]*(?:\([^)]*\))?[^)]*, vendor\.id\)/.test(bare(read(`app/api/jobs/link/[token]/${r}/route.ts`)))));
  t("an employee is never shown or allowed an invoice", () =>
    /!isEmployee\(vendor\.party\) && \(\s*<InvoiceForm/.test(bare(read("app/jobs/[token]/page.tsx")))
    && /isEmployee\(vendor\.party\)\) return/.test(bare(read("app/api/jobs/link/[token]/invoice/route.ts"))));
  t("no text writes its own words around the link", () =>
    ["app/api/jobs/[id]/step", "app/api/messages/[id]/work-order", "app/api/messages/[id]/forward"].every((f) => {
      const src = bare(read(`${f}/route.ts`));
      return /linkLine\(/.test(src) && !/invoices?:/.test(src) && !/open jobs/.test(src);
    }));
  const form = "Subject: Issue from TWA: 9 Oak Ln\nIssue Title: Slow link In Ceiling\nDescription: Dripping by the hall light\nTenant: Pat Doe";
  const titled = D.retitle({ summary: "9 Oak Ln, 9 Oak Ln — Slow link In Ceiling", detail: form }, "Ceiling leak — hall");
  t("a corrected title is the one shown, over the email's own form",
    () => D.jobTitle(titled.summary, titled.detail) === "Ceiling leak - hall");
  t("and what the tenant reported is still there, title and all",
    () => /Slow link In Ceiling/.test(titled.detail) && /Dripping by the hall light/.test(titled.detail));
  t("changed twice, the first correction is not filed as the tenant's words", () => {
    const again = D.retitle(titled, "Roof leak", true);
    return again.detail === titled.detail;
  });
  t("a request with no description keeps its title as the words",
    () => D.retitle({ summary: "Slow link In Ceiling", detail: null }, "Ceiling leak").detail === "Slow link In Ceiling");
  const people = bare(read("components/JobPeople.tsx"));
  t("adding a vendor never hides the people already on file",
    () => !/!adding/.test(people) && /onClick=\{\(\) => setAdding\(false\)\}/.test(people));
  t("a home is typed and pressed, never chosen by a letter",
    () => ["NewJob", "JobPanel", "ContactEditor"].every((f) => {
      const src = bare(read(`components/${f}.tsx`));
      return /<HomeSearch/.test(src) && !/api\/units/.test(src);
    }));
  t("a combined duplicate does not read as a repair that was called off",
    () => D.nextStep(job({ status: "cancelled", duplicate: true }), NOW).say === "Duplicate, combined"
       && D.nextStep(job({ status: "cancelled" }), NOW).say === "Cancelled"
       && /=== tab && !r\.job\.duplicate/.test(desk));
  t("the list follows the open job to the tab it moved to",
    () => /if \(openTab\) setTab\(openTab\); \}, \[open, openTab\]\)/.test(desk));
  t("a day on a ticket nobody has is not shown as a visit",
    () => /Boolean\(job\.vendorId \|\| job\.staffId\) && Boolean\(visitAt\(job\)\)/.test(panel));
  t("a form that is open says it is not saved", () => /className="unsaved"/.test(panel) && /\["been", "later", "done", "date"\]/.test(panel));
}

/* The tenant cancelled. It comes before every date, and nothing is scheduled
   until a window is confirmed. */
const visitAsk = (o, extra = {}) => D.nextStep(job({ ...David, status: "scheduled", scheduledFor: at(24), ask: { step: "confirm", at: at(-1), from: null, to: null, visit: at(24), confirmed: false, ...o }, ...extra }), NOW);
t("asked an hour ago is only waited on, and says it is not confirmed", () => { const s = visitAsk({}); return s.tab === "waiting" && /not confirmed yet/.test(s.say); });
t("asked three hours ago needs a call", () => { const s = visitAsk({ at: at(-3) }); return s.tab === "you" && s.need === "unsure"; });
t("under an hour before the visit needs a call, however lately it was asked", () => visitAsk({ at: at(-0.1), visit: at(0.5) }, { scheduledFor: at(0.5) }).need === "unsure");
t("confirmed is waited on and says so", () => { const s = visitAsk({ at: at(-3), confirmed: true }); return s.tab === "waiting" && /, confirmed$/.test(s.say); });
t("an answer about another time says nothing about this one", () => { const s = visitAsk({ at: at(-3), visit: at(48) }); return s.tab === "waiting" && !/confirmed/.test(s.say); });
const off = (o, step, extra = {}) => D.nextStep(job({ ...David, status: "assigned", assignedAt: at(-1), ask: { step, at: at(-2), from: null, to: null, ...o }, ...extra }), NOW);
t("a window asked for waits on us, and says which", () => { const s = off({ from: "2026-12-31T18:00:00Z", to: "2026-12-31T23:00:00Z" }, "proposed");
  return s.tab === "you" && s.need === "window" && s.say === "Confirm Thursday, December 31, 1:00 PM to 6:00 PM"; });
t("a repair the tenant says is gone is closed by the office", () => off({}, "gone").need === "gone");
t("cancelled with no reason given is a call to make", () => off({}, "why").need === "call" && off({}, "other").need === "call");
t("a tenant choosing a time is waited for, for a day", () => off({}, "window").tab === "waiting" && off({ at: at(-30) }, "window").tab === "you");
t("a visit back on the schedule ends all of it", () => off({}, "other", { status: "scheduled", scheduledFor: at(24) }).tab === "waiting");
t("a five-hour window is not missed in the middle of it", () =>
  D.nextStep(job({ ...David, status: "scheduled", scheduledFor: at(-4.5), visitEndsAt: at(0.5) }), NOW).tab === "waiting"
  && D.nextStep(job({ ...David, status: "scheduled", scheduledFor: at(-10), visitEndsAt: at(-5) }), NOW).need === "check");
t("an email is not asked for a number", () => !/Reply 1/.test(D.tenantDraft(job({ ...David, status: "scheduled", scheduledFor: at(24) }), "Tammy", false)));

for (const [n, ok] of checks) console.log(`${ok ? "  ok " : "FAIL "} ${n}`);
const bad = checks.filter(([, ok]) => !ok).length;
console.log(bad ? `\n${bad} of ${checks.length} failed` : `\nall ${checks.length} hold`);
process.exit(bad ? 1 : 0);

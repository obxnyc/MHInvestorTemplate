/** How a tenant's answer about a visit is read, what they may choose from, and
 *  the words sent. Run: node lib/__fixtures__/visit-talk.test.mjs */
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, join } from "node:path";
import ts from "typescript";

const root = join(dirname(fileURLToPath(import.meta.url)), "../..");
const out = mkdtempSync(join(tmpdir(), "talk-"));
for (const f of ["visit-talk", "office-hours", "zone"]) {
  writeFileSync(join(out, `${f}.mjs`), ts.transpileModule(readFileSync(join(root, `lib/${f}.ts`), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText.replace(/from "\.\/([\w-]+)"/g, 'from "./$1.mjs"'));
}
const V = await import(pathToFileURL(join(out, "visit-talk.mjs")).href);
const checks = [];
const t = (name, fn) => {
  let ok = false, why = "";
  try { ok = Boolean(fn()); } catch (e) { why = ` (threw: ${e.message})`; }
  checks.push([name + why, ok]);
};
const all = (f, want, ...said) => said.every((s) => { if (f(s) === want) return true; throw new Error(`"${s}" read as ${f(s)}`); });

t("yes, however it is typed", () => all(V.readConfirm, "yes", "1", " 1. ", "Yes", "yes!", "OK", "one", "Confirm", "sí"));
t("no, however it is typed", () => all(V.readConfirm, "no", "2", "2 ", "No", "cancel", "Cancel this visit.",
  "That time doesn't work", "that time doesn’t work for me", "That doesn't work for me", "I can't be there", "I won't be home", "sorry I can't make it"));
/* Each of these cancels a visit if it is guessed at. */
t("anything else is a person's to read", () => all(V.readConfirm, null, "3", "12", "10", "2pm is better?", "1 or 2 pm",
  "No problem, see you then", "yes but later", "What does cancel mean?", "I can't be there but my son will",
  "Will it work if that time doesn't work?", "I cannot make it stop leaking", "The heat does not work", "the stove doesn't work", "It still doesn't work", ""));
t("why, by number or plainly", () => all(V.readWhy, "gone", "1") && all(V.readWhy, "window", "2", "another time", "I need a different day")
  && all(V.readWhy, "other", "3") && all(V.readWhy, null, "yes", "it stopped leaking", "I do not need another day", "4"));

const TUE = Date.parse("2026-12-29T15:00:00Z");
const w = V.offered(TUE);
t("two windows a day for six working days, from tomorrow", () => w.length === 12
  && V.windowSaid(w[0].from, w[0].to) === "Wednesday, December 30, 8:00 AM to 1:00 PM"
  && V.windowSaid(w[1].from, w[1].to) === "Wednesday, December 30, 1:00 PM to 6:00 PM");
t("each is five hours, and never on a Sunday", () => w.every((x) => Date.parse(x.to) - Date.parse(x.from) === 5 * 3600e3
  && !V.longDay(x.from).startsWith("Sunday")) && w.some((x) => V.longDay(x.from).startsWith("Monday")));
t("late in the evening, tomorrow is still tomorrow here", () => V.longDay(V.offered(Date.parse("2026-12-30T03:30:00Z"))[0].from) === "Wednesday, December 30");
t("eight in the morning in July too", () => V.clock(V.offered(Date.parse("2026-07-07T15:00:00Z"))[0].from) === "8:00 AM");
t("one turned down is not offered again", () => !V.offered(TUE, [w[0].from.replace(".000Z", "+00:00")]).some((x) => x.from === w[0].from));

const NINE = "2026-12-30T14:00:00Z", at = (hm) => Date.parse(`2026-12-30T${hm}:00Z`);
t("9:00 is reminded from 8:15, not before, and not when it is nearly nine", () => !V.reminderDue(NINE, at("13:14"))
  && V.reminderDue(NINE, at("13:15")) && V.reminderDue(NINE, at("13:29")) && !V.reminderDue(NINE, at("13:50")) && !V.reminderDue(NINE, at("14:01"))
  && V.clock(V.reminderAt(NINE)) === "8:15 AM");

const base = { who: ["Marsh, Dale"], place: "12 Fern Ln", from: NINE, to: null };
t("the first text, exactly", () => V.say.tenantVisit({ ...base, tenant: "Penfield, Nora" })
  === "Hi Nora, this is Larabee Homes. Dale is scheduled to be at 12 Fern Ln on Wednesday, December 30 at 9:00 AM. Reply 1 to confirm, or 2 to cancel this visit.");
t("it is known to be asking, and an edited one that no longer asks is not", () => V.asks(V.say.tenantVisit({ ...base, tenant: null }))
  && V.asks(V.say.remindTenant({ ...base, tenant: null, confirmed: false, link: null })) && !V.asks("We are coming at 9. Call us if not."));
t("somebody who has confirmed is not asked to again", () => !V.asks(V.say.remindTenant({ ...base, tenant: null, confirmed: true, link: null })));
const L = "https://x.test/visit/abc";
t("the link comes first, and the numbers still work", () => V.say.remindTenant({ ...base, tenant: "Nora", confirmed: false, link: L })
  .endsWith(`Tap here to answer: ${L}\nOr reply 1 to confirm, or 2 to cancel this visit.`) && V.asks(V.say.remindTenant({ ...base, tenant: null, confirmed: false, link: L })));
t("the office's own text gets the link, reworded or not", () => V.withLink(V.say.tenantVisit({ ...base, tenant: "Nora" }), L)
  .includes(`Tap here to answer: ${L}\nOr reply 1`) && V.withLink("Reply 1 for yes or 2 to cancel", L).endsWith(L));
t("the person going is told to call when nobody has confirmed", () => {
  const s = (confirmed) => V.say.remindCrew({ ...base, tenant: "Penfield, Nora", phone: "(910) 555-0114", confirmed });
  return /Nora has NOT confirmed\. Please call \(910\) 555-0114 before you go/.test(s(false)) && !/NOT confirmed/.test(s(true)); });
const asked = "2026-12-29T13:22:00Z", tm = (x) => Date.parse(x);
t("no answer is chased at two hours, not before", () => !V.chaseDue(asked, NINE, tm("2026-12-29T15:21:00Z")) && V.chaseDue(asked, NINE, tm("2026-12-29T15:22:00Z")));
t("never at night: asked at seven in the evening, chased at eight in the morning", () => {
  const seven = "2026-12-30T00:00:00Z", ten = "2026-12-30T19:00:00Z";
  return !V.chaseDue(seven, ten, tm("2026-12-30T02:05:00Z")) && !V.chaseDue(seven, ten, tm("2026-12-30T12:59:00Z")) && V.chaseDue(seven, ten, tm("2026-12-30T13:00:00Z")); });
t("not once the reminder itself is due", () => !V.chaseDue(asked, NINE, tm("2026-12-30T13:16:00Z")));
t("the text asking for a call says who, what number and where to tap", () =>
  /^Larabee Homes: Nora has not answered about the visit at 12 Fern Ln on Wednesday, December 30 at 9:00 AM\. Please call Nora at \(910\) 555-0114 to confirm, then tap here to tell us: https/.test(
    V.say.noAnswer({ ...base, tenant: "Penfield, Nora", phone: "(910) 555-0114", link: L })) && /has not chosen a new time/.test(V.say.noAnswer({ ...base, from: null, tenant: null, phone: null, link: L })));
t("two people going", () => /Dale and Lee are scheduled/.test(V.say.remindTenant({ ...base, who: ["Dale Marsh", "Lee Orr"], tenant: null, confirmed: false, link: null })));
t("nobody named is not a blank", () => /Our technician is scheduled/.test(V.say.remindTenant({ ...base, who: [null], tenant: null, confirmed: false, link: null })));
t("a window is said as one", () => /on Wednesday, December 30 between 9:00 AM and 2:00 PM is off/.test(V.say.off("12 Fern Ln", NINE, "2026-12-30T19:00:00Z")));
t("a lot is said with its park only when it is not an address", () => V.placeSaid("The Retreat", "1140 Northside Rd, Lot #48") === "1140 Northside Rd, Lot #48"
  && V.placeSaid("Cross Creek", "3124") === "Cross Creek 3124" && V.placeSaid("12 Fern Ln", "12 Fern Ln") === "12 Fern Ln");
t("no text asks for a word the carrier reads as stop", () => Object.values(V.say).every((x) =>
  !/reply (stop|cancel|end|quit)\b/i.test(typeof x === "function" ? x.toString() : x)));

for (const [n, ok] of checks) console.log(`${ok ? "  ok " : "FAIL "} ${n}`);
const bad = checks.filter(([, ok]) => !ok).length;
console.log(bad ? `\n${bad} FAILED` : `\nall ${checks.length} passed`);
process.exit(bad ? 1 : 0);

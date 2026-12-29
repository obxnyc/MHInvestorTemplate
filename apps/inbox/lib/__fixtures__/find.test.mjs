/** Searching the way somebody types: lot numbers however they were written,
 *  misspellings on either side, and never the wrong lot.
 *  Run: node lib/__fixtures__/find.test.mjs */
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, join } from "node:path";
import ts from "typescript";

const root = join(dirname(fileURLToPath(import.meta.url)), "../..");
const read = (p) => readFileSync(join(root, p), "utf8");
const out = mkdtempSync(join(tmpdir(), "find-"));
for (const f of ["find", "fuzzy", "desk", "jobs", "intake-view", "prompts", "visit-talk", "office-hours", "zone"]) {
  writeFileSync(join(out, `${f}.mjs`), ts.transpileModule(read(`lib/${f}.ts`), {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText.replace(/from "\.\/([\w-]+)"/g, 'from "./$1.mjs"'));
}
const load = (f) => import(pathToFileURL(join(out, `${f}.mjs`)).href);
const { find } = await load("find");
const { rank } = await load("fuzzy");
const { deskOrder } = await load("desk");

const checks = [];
const t = (name, fn) => {
  let ok = false, why = "";
  try { ok = Boolean(fn()); } catch (e) { why = ` (threw: ${e.message})`; }
  checks.push([name + why, ok]);
};

const R = [
  ["a", "The Retreat · 1140 Northside Rd, Lot #48", "Smoke Decter", "Nora Penfield", "252-555-0148"],
  ["b", "The Retreat · 1140 Northside Rd, Lot #4", "Water heater out", "Theo Marsh", "252-555-0191"],
  ["c", "The Retreat 2 · 1148 Northside Rd17", "Back door is leaking", "Ruth Alder", "910-555-0117"],
  ["d", "The Retreat 2 · 1148 Northside Rd02", "Mice, and water under sink", "Michelle Quill", "910-555-0122"],
  ["e", "Cross Creek · 3117 Lady Viola Ln", "Fridgerator not cold", "Dana Reese", null],
  ["f", "116 Tiff Ln", "No heat, see lot 9 next door", null, null],
];
const go = (q) => {
  const r = find(q, R, ([, where, what, who, tel]) => ({ place: [where], words: [what, who], phone: [tel] }));
  return `${r.hits.map((x) => x[0]).join("")}|${r.close.map((x) => x[0]).join("")}`;
};
const is = (q, want) => t(`"${q}" gives ${want}`, () => { if (go(q) !== want) throw new Error(go(q)); return true; });

is("lot 48", "a|"); is("lot #48", "a|"); is("#48", "a|"); is("lot48", "a|"); is("LOT 048", "a|");
is("lot 4", "b|");                 // not lot 48, which only starts the same
is("lot 17", "c|"); is("lot 2", "d|"); // not every home at The Retreat 2
is("lot 3117", "e|"); is("lot 49", "|"); // a number is never guessed
is("lot 9", "f|");
is("1140", "ab|"); is("114", "abcd|"); is("retreat 48", "a|"); is("48 northside", "a|");
is("northside road", "abcd|"); is("nortside", "|abcd"); is("northsdie lot 48", "|a");
is("smoke detector", "|a"); is("refrigerator", "|e"); is("backdoor", "c|"); is("back door", "c|");
is("water heater", "b|"); is("michele", "|d"); is("micheal quill", "|d"); is("nora", "a|");
is("the retreat", "abcd|"); is("(252) 555-0148", "a|"); is("2525550148", "a|"); is("0191", "b|");
is("zzzz", "|"); is("", "abcdef|");
is("heater", "b|f");               // "heat" is close; the "water" under a sink is not
t("the bar at the top finds Lot #48 for lot 48", () =>
  rank("lot 48", [{ item: 1, text: "1140 Northside Rd, Lot #47" }, { item: 2, text: "1140 Northside Rd, Lot #48" }])
    .map((h) => h.item).join() === "2");

// --- the order ---
const NOW = Date.parse("2026-12-28T15:00:00Z");
const J = (id, urgency, day, done) => ({ id, summary: "x", detail: null, status: done ? "done" : "new", urgency,
  urgencySet: true, createdAt: `2026-${day}T10:00:00Z`, completedAt: done ? `2026-${done}T10:00:00Z` : null,
  dueAt: null, scheduledFor: null, vendorId: null, staffId: null });
const jobs = [J("old", 3, "11-01"), J("urgent", 2, "11-20"), J("new", 3, "12-20"), J("emerg", 1, "12-01"),
  J("shut", 1, "06-01", "12-27"), J("shutold", 3, "12-22", "12-23")];
const order = (how) => [...jobs].sort(deskOrder(how, NOW)).map((j) => j.id).join();
t("newest first, the emergency above it and finished ones last",
  () => order("newest") === "emerg,new,urgent,old,shut,shutold");
t("oldest first, the emergency still on top", () => order("oldest") === "emerg,old,urgent,new,shutold,shut");
t("most urgent first", () => order("urgent") === "emerg,urgent,old,new,shut,shutold");

for (const [n, ok] of checks) console.log(`${ok ? "ok  " : "FAIL"} ${n}`);
const bad = checks.filter(([, ok]) => !ok).length;
console.log(bad ? `\n${bad} of ${checks.length} failed` : `\nall ${checks.length} hold`);
process.exit(bad ? 1 : 0);

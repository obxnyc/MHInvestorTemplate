// A property line changes only when somebody chooses to change it.
//
// Owner, 3 December 2026: "I don't want the property lines changing unless
// I expressly state it, especially after we spent so much time getting it
// right." Cross Creek's line was replaced on 17 November by a county parcel
// that carried the park's address, without anybody choosing it, because the
// line on screen had never been saved and so counted as "not drawn".
//
// Source rules, because the failure is a write that should not happen and
// nothing about that is visible in a picture of the park.
//
//   node lib/__fixtures__/line-kept-check.mjs
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (f) => readFileSync(join(here, f), "utf8")
  .replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const route = read("app/api/properties/[id]/plan/route.ts");
const screen = read("components/ParkScreen.tsx");

const results = [];
const t = (name, fn) => {
  let ok = false, why = "";
  try { ok = Boolean(fn()); } catch (e) { why = ` (threw: ${e.message})`; }
  results.push(`${ok ? "  ok " : "FAIL"}  ${name}${why}`);
};

// --- the server keeps a saved line ---
const keep = route.slice(route.indexOf("const keepLine"), route.indexOf("const keepLine") + 600);
t("a saved line is kept unless the write says somebody chose a new one", () =>
  /if \(!had \|\| body\.lineChange === true\) return incoming;/.test(keep)
  && /fence: was!\.fence/.test(keep));
t("an ordinary save goes through the keeper before it is written", () => {
  const block = route.slice(route.indexOf('if (body.action === "plan")'));
  const k = block.indexOf("keepLine(body.plan");
  return k > 0 && k < block.indexOf(".update({ plan })");
});
t("and so does locking", () => /\{ \.\.\.keepLine\(base\), locked: want \}/.test(route));
t("the county's line is not filled into a park that already has homes", () =>
  /\} else if \(!drawn && !homes\.length\) \{/.test(route));

// --- the screen says so only when somebody chooses ---
const sets = [...screen.matchAll(/lineIntent\.current = true;\s*\n\s*remember\(([^\n]*)/g)];
t("exactly three things count as choosing a line", () =>
  (screen.match(/lineIntent\.current = true/g) ?? []).length === 3);
t("each of them is a change to the line itself", () =>
  sets.length === 3 && sets.every((m) => {
    const near = screen.slice(m.index - 300, m.index + 300);
    return /fence[:,]/.test(near) && /fenceFrom: "(hand|county)"/.test(near);
  }));
t("the flag travels with the save", () =>
  /const lineChange = lineIntent\.current;/.test(screen)
  && /JSON\.stringify\(\{ action: "plan", plan: next, lineChange \}\)/.test(screen));

// --- an unsaved line is kept as shown ---
const kept = screen.slice(screen.indexOf("const keptOnce"), screen.indexOf("const keptOnce") + 900);
t("a line that is on screen but not saved is saved once, as shown", () =>
  /const next: Plan = \{ \.\.\.base, fence: line, fenceFrom: "kept" \};/.test(kept));
t("from the plan as the server gave it, not as the screen fitted it", () =>
  /const base = loadedPlan\.current;/.test(kept) && !/planNow\.current/.test(kept));
t("never over a line already saved, and never on a locked park", () =>
  /base\.locked \|\| !base\.rows\?\.length \|\| base\.fence\?\.length/.test(kept));
t("and not before the map has finished drawing it", () =>
  /\(!harvested && !waited\)/.test(kept));

console.log(results.join("\n"));
const bad = results.filter((r) => r.startsWith("FAIL")).length;
console.log(bad ? `\n${bad} failed` : "\nlines are kept");
process.exit(bad ? 1 : 0);

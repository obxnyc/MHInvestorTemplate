/** Typing a double-wide's width.
 *
 *     node lib/__fixtures__/size-typing-check.mjs
 *
 * "I'm not able to change the width for the double wide ... I was trying to
 * clear it and write 28."
 *
 * The Wide and Long boxes were controlled by the APPLIED size, and the
 * handler refused anything under four feet. That floor is right -- a pad of
 * no width is a pad nobody can find again, which is why it was added. What
 * was wrong was using one rule for two questions: what to apply, and what to
 * let the box show while somebody is still typing.
 *
 * Clearing the box gives "", which `Number("")` makes 0, which is under
 * four. Nothing was applied, so the state never changed, so React put the
 * old number straight back. The same swallows the "2" of 28. **Every route
 * to a two-digit number passes through a value the guard refuses**, so the
 * width could not be changed at all -- not by clearing, not by selecting,
 * not by typing over.
 *
 * THE CHECK THAT MATTERS IS THE SEQUENCE, not the single value. Asking
 * `sizeTyped("28")` proves nothing: that always worked. What was broken is
 * what happens between one good number and the next, so the keystrokes are
 * replayed the way a hand makes them.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import ts from "typescript";

const here = dirname(fileURLToPath(import.meta.url));
const lib = join(here, "..");

const src = readFileSync(join(lib, "footprint.ts"), "utf8");
const { sizeTyped } = await import("data:text/javascript," + encodeURIComponent(
  ts.transpileModule(src, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText));

const checks = [];
const t = (name, fn, why) => checks.push([name, fn, why]);

/**
 * The box as the screen now drives it: local text wins while it is set,
 * the applied size shows otherwise, and only a real measurement is applied.
 * This is a MODEL of the component -- the source rules at the bottom are
 * what tie it to the component, because a model that drifts passes happily.
 */
function box(startFt) {
  let applied = startFt, text;
  return {
    type(s) {
      const { show, apply } = sizeTyped(s);
      text = show;
      if (apply !== null) applied = apply;
      return this;
    },
    blur() { text = undefined; return this; },
    get shows() { return text !== undefined ? text : String(applied); },
    get applied() { return applied; },
  };
}

/* ------------------------------------------------------- the owner's hand */

t("THE FAULT: clear it and write 28", () => {
  const b = box(16).type("").type("2").type("28");
  return b.shows === "28" && b.applied === 28;
}, "each step was refused and the box snapped back to 16, so the digits "
 + "never accumulated and a double-wide could not be typed");

t("the box holds the empty string while it is empty", () => {
  const b = box(16).type("");
  return b.shows === "" && b.applied === 16;
}, "if clearing snaps back there is nowhere to type the first digit. The "
 + "SIZE must not follow it to zero, which is the whole point of the floor");

t("and a single digit on the way is shown, not applied", () => {
  const b = box(16).type("").type("2");
  return b.shows === "2" && b.applied === 16;
}, "2ft is not a home. It may be on screen; it may not be the pad");

t("abandoning a half-typed box falls back to the real size", () => {
  const b = box(16).type("").type("2").blur();
  return b.shows === "16" && b.applied === 16;
}, "otherwise the panel sits there claiming a 2ft home that was never "
 + "applied -- silence and success looking identical, from the other side");

t("typing over a selection works too", () => {
  // Select-all and type replaces the whole value a digit at a time, which
  // is the same sequence without the empty string.
  const b = box(16).type("2").type("28");
  return b.applied === 28;
}, "the other way a hand does it");

/* ------------------------------------------------- what may not be applied */

t("rubbish is shown and never applied", () =>
  sizeTyped("abc").apply === null && sizeTyped("abc").show === "abc"
  && sizeTyped("1e3").apply === null && sizeTyped(" ").apply === null,
  "Number(' ') is 0 and Number('1e3') is 1000, so the digits are checked "
+ "rather than trusting the coercion");

t("the four-foot floor still holds", () =>
  sizeTyped("3").apply === null && sizeTyped("0").apply === null
  && sizeTyped("4").apply === 4,
  "THE RULE THIS FIX MUST NOT WEAKEN. It was added because a pad of no "
+ "width is a pad nobody can find again, and the fix was to stop it "
+ "governing the display -- not to drop it");

t("and the ceiling", () =>
  sizeTyped("200").apply === 200 && sizeTyped("201").apply === null,
  "a typo of 2000 should not draw a home across the county");

t("a double-wide's real numbers go in", () =>
  sizeTyped("28").apply === 28 && sizeTyped("60").apply === 60
  && sizeTyped("16").apply === 16,
  "28 by 60 is the home this was reported on");

/* ------------------------------------------------------------ source rules
 *
 * The model above would go on passing if the component stopped using any of
 * this, which is the fault it exists to catch. */
const screen = readFileSync(join(lib, "..", "components", "ParkScreen.tsx"), "utf8")
  .replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, "");

t("the screen asks sizeTyped rather than Number()", () => {
  const two = /<div className="movetwo">([\s\S]*?)<\/div>/.exec(screen)?.[1] ?? "";
  return two.includes("sizeTyped(") && !/const v = Number\(e\.target\.value\)/.test(two);
}, "the fault was `Number(e.target.value)` read straight into the floor");

t("the boxes can show text that is not the applied size", () => {
  const two = /<div className="movetwo">([\s\S]*?)<\/div>/.exec(screen)?.[1] ?? "";
  // Both boxes must prefer the typed text over the applied feet.
  return (two.match(/typed\.at === padKey/g) ?? []).length >= 2;
}, "if either box goes back to value={feet(...)} alone, that one is "
 + "unchangeable again -- and the reported one was Wide");

t("both boxes let go on blur", () => {
  const two = /<div className="movetwo">([\s\S]*?)<\/div>/.exec(screen)?.[1] ?? "";
  return (two.match(/onBlur=/g) ?? []).length >= 2;
}, "without it a half-typed number stays on screen as though it were the "
 + "home's size");

t("the half-typed text is keyed to its own pad", () =>
  /padKey\s*=\s*pad\s*\?/.test(screen) && /typed\.at === padKey/.test(screen),
  "unkeyed, choosing another home shows it the digits left in the last "
+ "one's box, which reads as that home having a size it does not have");

/* ---------------------------------------------------------------- report */

let failed = 0;
for (const [name, fn, why] of checks) {
  let ok = false, blew = null;
  try { ok = fn() === true; } catch (e) { blew = e.message; }
  console.log(`${ok ? "  ok" : "FAIL"}  ${name}`);
  if (!ok) { console.log(`        ${blew ? `threw: ${blew}` : why ?? ""}`); failed += 1; }
}
console.log(failed ? `\n${failed} of ${checks.length} wrong`
                   : `\nnothing obviously wrong (${checks.length} checks)`);
process.exit(failed ? 1 : 0);

/** A saved deal that names no home must not leave the page inert.
 *
 *     node lib/__fixtures__/deal-picks-check.mjs
 *
 * "I don't see where RNMK can sign the documents like the other investors
 * can for the sale documents?"
 *
 * Download Word, Download PDF and Send to the investor to sign were all
 * greyed out, and the papers table was empty. Nothing was missing: the sale
 * was recorded, the terms were filled in, the signature was set. The saved
 * deal picked `f0cafc38…`, which is the UNIT's id, and homes are chosen by
 * their SALE's id -- so not one home was chosen, no documents were drawn,
 * and every button that makes a document was correctly disabled.
 *
 * **The screen said none of that.** An empty table and three dead buttons
 * read as the feature not existing, which is why the question was "where is
 * it" rather than "why is it empty". The same page had already been reported
 * once before, as blank copies.
 *
 * The restore marks the screen seeded, so the ordinary tick-them-all never
 * ran to correct it. It runs again here when the saved picks name nothing,
 * and the screen says why the boxes are ticked.
 *
 * THE DISCRIMINATOR IS THE WHOLE RULE. Unticking every box deliberately
 * leaves the saleIds in place against `false` -- that deal still NAMES these
 * homes, and must be left exactly as somebody left it. A deal that names not
 * one of them was never a choice.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const lib = join(here, "..");

const checks = [];
const t = (name, fn, why) => checks.push([name, fn, why]);

/** The rule as the screen now runs it: does this saved deal name any home
 *  this owner has? Kept here as the question, with the source rules below
 *  tying it to the component. */
const namesAHome = (picked, homes) => {
  const known = new Set(homes.map((h) => h.saleId));
  return Object.keys(picked).some((k) => known.has(k));
};
const afterLoad = (picked, homes) =>
  namesAHome(picked, homes) || !homes.length
    ? { picked, said: false }
    : { picked: Object.fromEntries(homes.map((h) => [h.saleId, true])), said: true };

/* The real rows. RNMK has one home; the ids are the live ones. */
const SALE = "97783803-e37a-4538-ab7c-d0a8ae5cd3f2";
const UNIT = "f0cafc38-816f-494f-9b63-69267422838c";
const HOMES = [{ saleId: SALE, unitId: UNIT, lot: "127 Cherokee Park Rd" }];
const chosen = (p) => HOMES.filter((h) => p[h.saleId]).length;

/* ------------------------------------------------------------- the fault */

t("THE FAULT: a deal keyed on the unit id chose no home", () =>
  chosen({ [UNIT]: true }) === 0,
  "which is why every button that makes a document was disabled -- "
+ "correctly, and with nothing on screen to say so");

t("and the screen now ticks the home and says why", () => {
  const out = afterLoad({ [UNIT]: true }, HOMES);
  return chosen(out.picked) === 1 && out.said === true;
}, "a page that cannot make a document should say what is missing, not "
 + "present itself as a page with no feature on it");

t("a deal saved before the sale existed is repaired too", () => {
  const out = afterLoad({}, HOMES);
  return chosen(out.picked) === 1 && out.said === true;
}, "empty picks and stale picks are the same thing from the chair: no "
 + "documents, no reason given. This is the blank copies reported earlier");

/* ----------------------------------------- what must NOT be overridden */

t("unticking every box on purpose is left exactly alone", () => {
  const out = afterLoad({ [SALE]: false }, HOMES);
  return chosen(out.picked) === 0 && out.said === false;
}, "THE CHECK THAT GIVES THIS TEETH. The box writes the saleId against "
 + "false rather than removing it, so a deliberate none still NAMES this "
 + "home. Without that distinction the repair would overwrite a choice "
 + "somebody made, every time they loaded the page");

t("a partly ticked deal is left exactly alone", () => {
  const two = [...HOMES, { saleId: "other-sale", lot: "x" }];
  const out = afterLoad({ [SALE]: true, "other-sale": false }, two);
  return out.said === false && Object.keys(out.picked).length === 2;
}, "one home ticked out of two is the ordinary case and must survive a "
 + "reload untouched");

t("an owner with no homes is not 'repaired' into saying something", () => {
  const out = afterLoad({}, []);
  return out.said === false;
}, "papers for a first home are typed in by hand; there is nothing stale "
 + "about having none yet, and a notice there would be noise");

/* ----------------------------------------------------------- source rules
 *
 * The model above would pass if the component never ran any of this. */
const screen = readFileSync(join(lib, "..", "components", "OwnerScreen.tsx"), "utf8")
  .replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, "");

/** The repair effect's own body.
 *
 *  TWO OF THESE GUARDS FIRST PASSED ON THE FAULT, both because they searched
 *  the whole file for a name. `h.saleId` appears in the ordinary seed as
 *  well, so re-ticking the repair by unitId still matched; `restaled`
 *  appears in its own useState, so deleting the only line that SETS it still
 *  matched. A guard that tests for the presence of a name tests nothing
 *  about whether anything uses it -- which is written down in CLAUDE.md and
 *  was walked into anyway. Cut the block out first, then match inside it. */
const repair = (() => {
  const at = screen.indexOf("if (rechecked");
  if (at < 0) return "";
  const start = screen.lastIndexOf("useEffect(", at);
  let depth = 0, seen = false;
  for (let i = start; i < screen.length; i += 1) {
    if (screen[i] === "{") { depth += 1; seen = true; }
    else if (screen[i] === "}") {
      depth -= 1;
      if (seen && depth === 0) return screen.slice(start, i + 1);
    }
  }
  return "";
})();

t("the repair effect was found, so the rules below ask something", () =>
  repair.includes("rechecked") && repair.length > 120,
  "an empty slice makes every check under it pass while reading nothing");

t("the screen asks whether the saved deal names a home it has", () =>
  /new Set\(homes\.map\(\(h\) => h\.saleId\)\)/.test(repair)
  && /Object\.keys\(picked\)\.some/.test(repair),
  "the repair must compare the saved keys against the homes, not count "
+ "them or test whether any is true");

t("and it re-ticks by saleId, which is what chooses a home", () =>
  /setPicked\(Object\.fromEntries\(homes\.map\(\(h\) => \[h\.saleId, true\]\)\)\)/
    .test(repair),
  "re-ticking by unitId would reproduce the exact fault being fixed");

t("the screen says it, rather than silently re-ticking", () =>
  /setRestaled\(true\)/.test(repair)
  && /didn&rsquo;t name any of these homes/.test(screen),
  "boxes that tick themselves with no explanation are their own small "
+ "mystery, and this page has now produced two");

t("it does not touch the terms somebody typed", () => {
  // The repair effect must set picked and nothing else.
  return repair.length > 0 && !/setTerms|setWhich|setByHand|setSaidAs/.test(repair);
}, "a deal is a page of typing; repairing which homes it is for is no "
 + "reason to touch the rate, the lot rent or the warranty");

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

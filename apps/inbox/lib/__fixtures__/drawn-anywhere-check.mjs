/** A home that is somebody else's asset gets drawn, whatever holds it.
 *
 *     node lib/__fixtures__/drawn-anywhere-check.mjs
 *
 * "I want this mapped like the investor homes in the mobile home parks. It
 * should have an interactive element to it like those do."
 *
 * 127 Cherokee Park Rd was bought for the LAND. The 2004 Fleetwood standing
 * on it was sold to RNMK Homes LLC, who pay $500 a month in lot rent for the
 * ground under their own house. That is a park with one lot, and it had the
 * screen a park has -- the plan page is not gated on kind, the plan API is
 * not gated on kind, the unit is already `home_kind: 'ioh'` and the API
 * already hands the owner back with it.
 *
 * **The only thing in the way was the link.** The Properties page sent
 * anything but a park to the aerial pin map, on `holds === "many"`. So the
 * drawing screen existed, worked, and could be reached for this property
 * only by typing the URL -- which is the fifth time in this codebase that a
 * finished feature was unreachable, after the Jobs board, forwarding to a
 * vendor, raising a ticket, and the whole of /jobs.
 *
 * How many homes a property holds is not whether it can be drawn. The two
 * agreed until the business changed, which is the shape this file keeps a
 * list of.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import ts from "typescript";

const here = dirname(fileURLToPath(import.meta.url));
const lib = join(here, "..");

const strip = (s) => s.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, "");

const board = strip(readFileSync(join(lib, "..", "components", "PropertyBoard.tsx"), "utf8"));
const planPage = strip(readFileSync(
  join(lib, "..", "app", "(app)", "properties", "[id]", "plan", "page.tsx"), "utf8"));
const planApi = strip(readFileSync(
  join(lib, "..", "app", "api", "properties", "[id]", "plan", "route.ts"), "utf8"));

const propSrc = readFileSync(join(lib, "property.ts"), "utf8");
const { KINDS } = await import("data:text/javascript," + encodeURIComponent(
  ts.transpileModule(propSrc, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText));

const checks = [];
const t = (name, fn, why) => checks.push([name, fn, why]);

/* ---------------------------------------------------------------- the ask */

t("THE FAULT: the drawing screen is offered whatever the kind holds", () => {
  // The href must not depend on how many homes the property holds.
  const link = /href=\{`\/properties\/\$\{p\.id\}\/([^`]*)`\}/.exec(board)?.[1] ?? "";
  return link === "plan";
}, "it was `${holds === \"many\" ? \"plan\" : \"map\"}`, so a single-family "
 + "address could only reach the screen by typing the URL");

t("and the aerial is not taken away from the kinds that had it", () =>
  /\/properties\/\$\{p\.id\}\/map/.test(board),
  "the pin-on-aerial view was all a single house ever had; adding the "
+ "drawing screen is not a reason to remove it");

t("neither the page nor the API refuses a property for its kind", () =>
  !/kind\s*[!=]==?\s*["']mhp["']/.test(planPage)
  && !/kind\s*[!=]==?\s*["']mhp["']/.test(planApi),
  "if either one gated on kind, the link above would reach a screen that "
+ "turns the property away -- reachable and inert, which is worse than "
+ "unreachable because it reads as broken rather than missing");

/* ------------------------------------------------- the fact underneath it */

t("a single-family address may hold somebody else's home", () =>
  KINDS.sfh.homesCanBeTheirs === true && KINDS.mh.homesCanBeTheirs === true
  && KINDS.lot.homesCanBeTheirs === true,
  "the land is ours and the house on it is RNMK's. This was false, with a "
+ "comment saying it could only ever be true in a park");

t("a park still holds somebody else's home too", () =>
  KINDS.mhp.homesCanBeTheirs === true,
  "correcting the new case must not quietly drop the original one -- the "
+ "stripping-the-obvious-part fault");

t("the kinds where WE own the building still say so", () =>
  KINDS.duplex.homesCanBeTheirs === false
  && KINDS.triplex.homesCanBeTheirs === false
  && KINDS.multi.homesCanBeTheirs === false,
  "a flag that is true everywhere answers nothing. If this had been set "
+ "true across the board the check above would pass meaning nothing");

t("every kind answers the question at all", () =>
  Object.values(KINDS).every((k) => typeof k.homesCanBeTheirs === "boolean"),
  "a kind added without it reads as false, which is the old wrong answer "
+ "arriving by omission");

/* ------------------------------------- one home has no lot number at all
 *
 * "I don't want this to be confusing for our data entry people, this unit is
 * going to be 127 Cherokee Park because it doesn't have a separate address
 * from the land."
 *
 * The drawing screen filed his pad as "127 Cherokee Park Rd, Elizabeth City,
 * NC 27909 Lot 1" while the unit carrying the RNMK sale is called "127
 * Cherokee Park Rd". `place` matches labels EXACTLY, so the pad he dragged
 * tied to nothing -- the same near-match that left The Retreat's sixty drags
 * saving nothing. */
/* parkplan.ts imports ./footprint, which a data: URL cannot resolve, and
   its module body builds RETREAT out of SINGLE_WIDE -- so the import is
   replaced by stand-ins rather than simply stripped, which would leave the
   module throwing on evaluation before a single check ran. `filedAs` is
   pure string work and touches none of them. */
const planSrc = readFileSync(join(lib, "parkplan.ts"), "utf8")
  .replace(/^import\b[\s\S]*?from\s*"\.\/footprint";/m,
    "const SINGLE_WIDE = { width: 4.88, length: 18.29 };"
    + "const footprint = () => [];"
    + "const degreesPerMetre = () => ({ lat: 1, lng: 1 });"
    + "const bearingOf = () => 0; const metresBetween = () => 0;");
const { filedAs } = await import("data:text/javascript," + encodeURIComponent(
  ts.transpileModule(planSrc, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText));

const CHEROKEE = { naming: "address", address: "127 Cherokee Park Rd" };

t("THE FAULT: one home is filed under its address, with no lot number", () =>
  filedAs(CHEROKEE, "1", "127 Cherokee Park Rd") === "127 Cherokee Park Rd",
  "it was `<address> Lot 1`, which matched no unit, so the pad tied to "
+ "neither the sale nor the lease it exists to open");

t("and the label cannot creep back into it", () =>
  filedAs(CHEROKEE, "7", "whatever") === "127 Cherokee Park Rd"
  && filedAs(CHEROKEE, "", "") === "127 Cherokee Park Rd",
  "whatever number somebody types, there is still only one home here");

t("a park still files under its lot number", () =>
  filedAs({ naming: "lot", address: "1140 Northside Rd" }, "02", "x")
    === "1140 Northside Rd Lot 02",
  "correcting the new case must not take the numbering off every park -- "
+ "the stripping-the-obvious-part fault");

t("a house-numbered street is still house-numbered", () =>
  filedAs({ naming: "street" }, "3113", "Lady Viola Dr") === "3113 Lady Viola Dr",
  "Cross Creek's lots ARE house numbers");

t("with no address to use it falls back to a number, not to nothing", () =>
  filedAs({ naming: "address", address: "  " }, "1", "x") === "Lot 1",
  "a lot filed under the empty string matches no unit at all, which is "
+ "worse than a lot number nobody wanted");

t("the route chooses by what the property holds", () =>
  /holds === "one" \? "address" : "lot"/.test(planApi),
  "a park has lot numbers; a house on its own parcel does not");

t("and files a one-home lot under the property NAME", () =>
  /holds === "one"[\s\S]{0,120}property\.name/.test(planApi),
  "units on a one-home property are labelled with the property's name; "
+ "the county's address string carries city, state and zip too, and an "
+ "exact-match lookup does not care that they are nearly the same");

t("the screen does not offer a lot number where there is none", () => {
  const screen = readFileSync(
    join(lib, "..", "components", "ParkScreen.tsx"), "utf8")
    .replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, "");
  return /naming !== "address" && \(/.test(screen)
      && /naming === "address"/.test(screen);
}, "a box asking for a lot number on a single house invites somebody to "
 + "invent one, and an invented number matches no unit");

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

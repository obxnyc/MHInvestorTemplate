/** An investor is found by the person, not only by the company.
 *
 *     node lib/__fixtures__/owner-search-check.mjs
 *
 * "I am searching Asli's name under the search bar under investors for her
 * Artun properties and nothing is coming up -- that is concerning."
 *
 * Nothing was wrong with her records. Artun Investments LLC owns eight homes
 * at Cross Creek, every sale filed against the right lot, and the signed
 * purchase pack is on the owner's page. The search selected `id, name` from
 * `owners` and matched on `name` alone -- so the one word she is known by
 * matched nothing, and the screen said what it says when a thing does not
 * exist. **A search that reports "no such investor" because it looked in one
 * column is the narrower-question-answered-confidently shape again**, and on
 * an investor it is worse than a blank screen: it reads as records lost.
 *
 * The aliases are her legal name, her contact name, her statement address,
 * and the name and address her papers were SENT to. That last one matters
 * because on this data it is the only place her name exists at all: the
 * owner row carries no contact name and no statement email, and she signed
 * as the company, so "Artun Investments LLC" is the entire content of
 * `name`, `to_name` and `signed_name`. Her email is a fact in the database,
 * not a name guessed out of an inbox -- which is why this does not invent
 * "Asli Rustemli" and write it onto the owner.
 *
 * THE ORDERING IS THE POINT, not the matching. Any matcher finds a row once
 * the text is in it; the question is whether the company still wins when
 * somebody types the company, so that adding the contact does not push the
 * entity down its own list.
 */
import { readFileSync } from "fs";
import { fileURLToPath } from "url";
import { dirname, join } from "path";
import ts from "typescript";

const here = dirname(fileURLToPath(import.meta.url));
const lib = join(here, "..");

const src = readFileSync(join(lib, "fuzzy.ts"), "utf8");
const js = ts.transpileModule(src, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText;
const { rank } = await import("data:text/javascript," + encodeURIComponent(js));

const checks = [];
const t = (name, fn, why) => checks.push([name, fn, why]);

/* ------------------------------------------------------------- the data
 *
 * The real rows, as the database holds them on 11 December 2026. Artun's
 * owner record genuinely has NULL contact_name and NULL statement_email --
 * putting a name in them here would make this fixture answer a question the
 * live data does not ask. The second investor exists so "does the company
 * still win" has something to lose to. */
const ARTUN = {
  id: "c08f01a5", name: "Artun Investments LLC",
  legal_name: null, contact_name: null, statement_email: null,
  papersTo: ["Artun Investments LLC", "rustemli_asli@yahoo.com"],
};
const OTHER = {
  id: "shb", name: "SHB Investments LLC",
  legal_name: null, contact_name: "Steve Benson", statement_email: null,
  papersTo: [],
};

/** Exactly what the route builds, so this cannot pass on a shape the route
 *  does not produce. Kept as one function and read by the source rule
 *  below, so a change to the route that stops aliasing is a failure here
 *  rather than a check quietly testing its own copy. */
const candidate = (o) => {
  const alsoKnownAs = [o.legal_name, o.contact_name, o.statement_email, ...o.papersTo]
    .filter((s) => Boolean(s && s.trim()))
    .filter((s) => s.trim().toLowerCase() !== o.name.trim().toLowerCase());
  return {
    item: { kind: "owner", id: o.id, title: o.name },
    text: o.name,
    also: [...new Set(alsoKnownAs)],
  };
};

const LIST = [ARTUN, OTHER].map(candidate);
const top = (q) => rank(q, LIST, 8)[0]?.item?.id ?? null;
const found = (q) => rank(q, LIST, 8).map((h) => h.item.id);

/* -------------------------------------------------------------- the rules */

t("THE FAULT ITSELF: typing asli finds Artun", () => top("asli") === "c08f01a5",
  "her eight homes were filed correctly the whole time; the search looked "
+ "in one column and the screen read as records missing");

t("and it is her EMAIL that carries the name", () => {
  // Strip the papers and she is unreachable -- which is what proves the
  // alias is doing the work, rather than something else in the row
  // happening to match.
  const without = rank("asli", [candidate({ ...ARTUN, papersTo: [] })], 8);
  return without.length === 0;
}, "if this still found her, the check above would pass with the fix "
 + "removed and prove nothing. A fault that is a no-op proves nothing");

t("the email is matched as a WORD, not by luck", () => {
  // rustemli_asli@yahoo.com folds to "rustemli asli yahoo com", so `asli`
  // is a word in its own right. Asked explicitly because that behaviour
  // lives in fold() and nothing else here would notice it changing.
  const only = [candidate({ ...ARTUN, papersTo: ["rustemli_asli@yahoo.com"] })];
  return rank("asli", only, 8).length === 1
      && rank("rustemli", only, 8).length === 1;
}, "if fold() stopped splitting on punctuation, an address would be one "
 + "long word and no part of it would be findable");

t("the COMPANY still wins when the company is typed", () =>
  top("artun") === "c08f01a5" && top("shb") === "shb",
  "an alias must not outrank the name the row is called. The entity is "
+ "what the investor IS; the contact is a way of reaching it");

t("a contact name finds its investor too", () =>
  top("benson") === "shb",
  "the same rule from the other side -- SHB has a contact and no papers, "
+ "Artun has papers and no contact, so neither passes for the other's "
+ "reason");

t("an alias does not drag in an investor it has nothing to do with", () =>
  !found("asli").includes("shb") && !found("benson").includes("c08f01a5"),
  "widening what is searched widens what is wrongly found, and a search "
+ "that returns everybody is the same as one that returns nobody");

t("the owner's own name is not repeated as an alias", () => {
  const c = candidate(ARTUN);
  return !c.also.some((a) => a.toLowerCase() === "artun investments llc");
}, "`to_name` is the company on every pack sent to a company, so without "
 + "the filter every investor carries its own name twice and scores for it "
 + "twice");

/* ------------------------------------------------------------ source rule
 *
 * The fixture above is a MODEL of the route. It would go on passing if the
 * route stopped aliasing altogether, which is the fault this exists to
 * catch -- so the route itself is read. */
const route = readFileSync(join(lib, "..", "app", "api", "search", "route.ts"), "utf8")
  .replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, "");

t("the route selects more than the name", () =>
  /from\("owners"\)\s*\.select\([^)]*contact_name[^)]*statement_email[^)]*\)/.test(route)
  || /from\("owners"\)\s*\.select\([^)]*statement_email[^)]*contact_name[^)]*\)/.test(route),
  "the whole fault was `select(\"id, name\")`");

t("the route reads who the papers went to", () =>
  /from\("signing_requests"\)/.test(route) && /papersTo/.test(route),
  "the only place her name exists on this data");

t("and that query is LAST in the Promise.all", () => {
  const list = /await Promise\.all\(\[([\s\S]*?)\n  \]\);/.exec(route)?.[1] ?? "";
  const names = /const \[([^\]]*)\] = await Promise\.all/.exec(route)?.[1] ?? "";
  return list.lastIndexOf('from("signing_requests")') > list.lastIndexOf('from("work_orders")')
      && names.trim().split(/\s*,\s*/).at(-1) === "papers";
}, "CLAUDE.md, in as many words: this is destructured by position, so a "
 + "query inserted in the middle hands every one below it the wrong rows "
 + "and still compiles");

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

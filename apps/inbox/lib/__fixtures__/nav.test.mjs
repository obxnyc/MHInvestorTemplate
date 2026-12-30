/** The bar across the top.  Run: node lib/__fixtures__/nav.test.mjs
 *
 *  Who is offered what, asked person by person, and compared with what each
 *  PAGE says about who it lets in -- two lists that must agree.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import ts from "typescript";

const here = dirname(fileURLToPath(import.meta.url));
const lib = join(here, "..");
const url = (js) => "data:text/javascript," + encodeURIComponent(js);
const js = (f) => ts.transpileModule(readFileSync(join(lib, f), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText;
const roles = url(js("roles.ts")), areas = url(js("areas.ts"));
const { ROLES } = await import(roles);
const { AREA_KEYS, hiddenHref } = await import(areas);
const { navFor, accountLinks, onPage } = await import(url(js("nav.ts")
  .replace('"./areas"', JSON.stringify(areas)).replace('"./roles"', JSON.stringify(roles))));

const checks = [];
const t = (name, fn) => checks.push([name, fn]);
const labels = (n) => n.map((i) => i.label);
const pages = (n) => n.flatMap((i) => (i.under ?? [i]).map((u) => u.href));
const group = (n, label) => n.find((i) => i.label === label);
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const admin = navFor("admin");
t("never more than seven across the top", () => ROLES.every((r) => navFor(r).length <= 7));
t("Home, Messages and Maintenance are first and are one press", () =>
  eq(labels(admin).slice(0, 3), ["Home", "Messages", "Maintenance"])
  && admin.slice(0, 3).every((i) => !i.under));
t("the areas are in order", () =>
  eq(labels(admin).slice(4), ["Properties", "Investors", "Crew"]));
t("Properties holds Properties, Projects and Buying", () =>
  eq(group(admin, "Properties").under.map((u) => u.href), ["/properties", "/projects", "/buying"]));
t("Settings and Record are not on the bar", () =>
  !pages(admin).some((h) => h === "/settings" || h === "/record"));
t("Settings is under the initials for everybody, Record only for whoever reads everything", () =>
  accountLinks(false).some((l) => l.href === "/settings")
  && !accountLinks(false).some((l) => l.href === "/record")
  && accountLinks(true).some((l) => l.href === "/record"));

/* Every role, with every combination of hidden areas. */
const combos = Array.from({ length: 2 ** AREA_KEYS.length }, (_, n) =>
  AREA_KEYS.filter((_, i) => n & (1 << i)));
const everyone = ROLES.flatMap((r) => combos.map((h) => [r, h, navFor(r, h)]));
t("nobody is offered a page hidden from them", () =>
  everyone.every(([, h, n]) => pages(n).every((p) => !hiddenHref(p, h))
    && n.every((i) => !hiddenHref(i.href, h))));
t("no menu is empty or holds one page", () =>
  everyone.every(([, , n]) => n.every((i) => !i.under || i.under.length > 1)));
t("a heading goes to the first page under it", () =>
  everyone.every(([, , n]) => n.every((i) => !i.under || i.href === i.under[0].href)));
t("hiding everything still leaves the clock", () =>
  pages(navFor("office", AREA_KEYS)).includes("/clock"));
t("a menu down to one page is that page by name", () => {
  const n = navFor("office", ["investors"]);
  return labels(n).includes("Owner distributions") && !labels(n).includes("Investors");
});
t("crew get the clock and projects and nothing else", () =>
  eq(pages(navFor("crew")), ["/clock", "/projects"]));

/* What the page itself does with each role, read from its own guard. */
const guard = (href) => {
  const f = join(lib, "..", "app", "(app)", href.slice(1), "page.tsx");
  const top = readFileSync(f, "utf8").split("\n").filter((l) => /redirect\(/.test(l)).join("\n");
  if (/canSeeRepairs\(/.test(top)) return ["admin", "office", "tech", "viewer"];
  if (/canSeeOffice\(/.test(top)) return ["admin", "office", "viewer"];
  if (/role !== "admin" && \w+\??\.role !== "office"/.test(top)) return ["admin", "office"];
  if (/role !== "admin"/.test(top)) return ["admin"];
  return [...ROLES];
};
for (const href of pages(admin)) {
  t(`${href} is offered to exactly the people it lets in`, () => {
    const let_in = guard(href);
    return ROLES.filter((r) => r !== "crew")
      .every((r) => pages(navFor(r)).includes(href) === let_in.includes(r));
  });
}
t("the guards were actually read", () =>
  guard("/pay").length === 2 && guard("/jobs").length === 4 && guard("/leasing").length === 3 && guard("/clock").length === ROLES.length);

t("a page inside another counts as it, a longer name does not", () =>
  onPage("/properties/p1/plan", "/properties") && !onPage("/payments", "/pay")
  && onPage("/c/abc", "/") && !onPage("/clock", "/"));

let failed = 0;
for (const [name, fn] of checks) {
  let ok = false, blew = "";
  try { ok = fn() === true; } catch (e) { blew = ` threw: ${e.message}`; }
  console.log(`${ok ? "  ok" : "FAIL"}  ${name}${blew}`);
  if (!ok) failed += 1;
}
console.log(failed ? `\n${failed} of ${checks.length} wrong` : `\nnothing obviously wrong (${checks.length} checks)`);
process.exit(failed ? 1 : 0);

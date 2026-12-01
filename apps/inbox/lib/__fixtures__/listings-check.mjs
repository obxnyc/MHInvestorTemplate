/* Listing alerts: the rules decided by code, not by the model.
 *
 * Each case is built so the wrong rule gives a DIFFERENT answer -- a check
 * that both versions pass is a check of nothing:
 *
 *   - A missing price read as $0 still passes a price CAP, so a cap alone
 *     cannot tell the two apart. The box here also has a price FLOOR: a
 *     missing price must still match (unknown), and $0 would fail it.
 *   - The same listing with different tracking must be one URL; a listing
 *     whose id lives in the query must keep it, or two parks become one.
 *   - A listing nobody could classify must fit no box, even a box that
 *     every number would otherwise satisfy.
 *
 * Run: node --experimental-strip-types --no-warnings lib/__fixtures__/listings-check.mjs
 */
import { register } from "node:module";
// The app imports "./buybox" with no extension, the way its bundler wants.
// Node's own TypeScript loader needs ".ts", so add it for relative imports
// that have none -- registered BEFORE the module under test is imported.
register("data:text/javascript," + encodeURIComponent(
  "export async function resolve(s, c, next) {" +
  "  try { return await next(s, c); }" +
  "  catch (e) { if (s.startsWith('.') && !/\\.[cm]?[jt]s$/.test(s)) return next(s + '.ts', c); throw e; } }"));
const { canonicalUrl, emailText, matchBoxes, alertText, sourceOf } = await import("../listings.ts");

const out = [];
const t = (name, fn) => { try { out.push([fn() ? "ok  " : "FAIL", name]); } catch (e) { out.push(["FAIL", `${name} (threw: ${e.message})`]); } };

const box = {
  id: "b1", asset_class: "mhp", area: "Sanford and east", min_units: 20, max_units: 150,
  min_price: 500000, max_price: 4000000, max_price_per_unit: 40000, min_occupancy: null,
  financing: null, wants: null, avoids: null, notes: null, active: true, sort: 1,
};
const anywhere = { ...box, id: "b2", area: "" };
const off = { ...box, id: "b3", active: false };
const L = (o) => ({ url: "https://crexi.com/properties/1", title: "Pine Acres MHP", asset_class: "mhp",
  price: 1600000, units: 42, acres: 12, address: null, city: "Goldsboro", state: "NC", occupancy: null, ...o });
const yes = () => true, no = () => false;

// --- matching
t("a park that fits every number matches", () => matchBoxes(L({}), [box], yes).length === 1);
t("no price: still matches (unknown), even with a price floor", () => {
  const m = matchBoxes(L({ price: null }), [box], yes);
  return m.length === 1 && m[0].unknown.includes("price");
});
t("no price: the per-lot cap is unknown too, not a pass or a fail", () => matchBoxes(L({ price: null }), [box], yes)[0].unknown.some((u) => /price per lot/.test(u)));
t("over the price cap: no match", () => matchBoxes(L({ price: 5000000, units: 140 }), [box], yes).length === 0);
t("under the price floor: no match", () => matchBoxes(L({ price: 300000 }), [box], yes).length === 0);
t("over the per-lot cap: no match", () => matchBoxes(L({ price: 2000000, units: 40 }), [box], yes).length === 0);
t("too few lots: no match", () => matchBoxes(L({ units: 8, price: 300000 }), [{ ...box, min_price: null }], yes).length === 0);
t("no lot count: matches, lots unknown", () => { const m = matchBoxes(L({ units: null }), [box], yes); return m.length === 1 && m[0].unknown.includes("lots"); });
t("an apartment block does not fit a park box", () => matchBoxes(L({ asset_class: "multifamily" }), [box], yes).length === 0);
t("a listing nobody could classify fits no box", () => matchBoxes(L({ asset_class: null }), [anywhere], yes).length === 0);
t("outside the box's area: no match", () => matchBoxes(L({}), [box], no).length === 0);
t("a box with no area is not asked about area", () => matchBoxes(L({}), [anywhere], no).length === 1);
t("a box switched off is ignored", () => matchBoxes(L({}), [off], yes).length === 0);

// --- URLs
const a = canonicalUrl("https://www.crexi.com/properties/123/pine-acres?utm_source=alert&utm_medium=email&cid=9");
const b = canonicalUrl("https://crexi.com/properties/123/pine-acres/?utm_campaign=daily");
t("the same listing with different tracking is one URL", () => a === b && a === "https://crexi.com/properties/123/pine-acres");
t("an id in the query is kept, so two listings stay two",
  () => canonicalUrl("https://mhbay.com/listing.php?id=55&utm_source=x") !== canonicalUrl("https://mhbay.com/listing.php?id=56&utm_source=x"));
t("not a web address: refused", () => canonicalUrl("mailto:someone@example.com") === null);

// --- the email as text
const html = `<html><head><style>.x{}</style></head><body><table><tr><td><a href="https://crexi.com/properties/123?utm_source=a">Pine Acres <b>MHP</b></a></td></tr>
<tr><td>Goldsboro, NC &amp; area &middot; $1,600,000</td></tr></table><a href="https://crexi.com/unsubscribe">Unsubscribe</a></body></html>`;
const txt = emailText(html, null);
t("a link is kept beside its words", () => /Pine Acres MHP \[https:\/\/crexi\.com\/properties\/123\?utm_source=a\]/.test(txt));
t("styles are dropped and entities read", () => !/\.x\{/.test(txt) && /Goldsboro, NC & area/.test(txt));
t("plain text is used when there is no HTML", () => emailText("", "just text") === "just text");

// --- the text message
// Worked out inside each check, never up here: a fault that empties the
// match list must fail these lines by name, not take the whole run down.
const msg = () => alertText({ ...L({ price: null }), source: "crexi" }, matchBoxes(L({ price: null }), [box], yes)[0]);
t("the text says the price was not listed, not $0", () => /price not listed/.test(msg()) && !/\$0/.test(msg()));
t("the text carries the link straight to the listing", () => msg().includes("https://crexi.com/properties/1"));
t("the text names the site", () => /on Crexi/.test(msg()));
t("a whole-number price per lot is worked out", () => /\$38K\/lot/.test(alertText({ ...L({}), source: "crexi" }, matchBoxes(L({}), [box], yes)[0])));
t("the source comes from the link before the sender", () => sourceOf("https://loopnet.com/Listing/1", "alerts@crexi.com") === "loopnet");

for (const [s, n] of out) console.log(s, n);
const bad = out.filter(([s]) => s === "FAIL").length;
console.log(bad ? `${bad} failed` : `all ${out.length} passed`);
process.exit(bad ? 1 : 0);

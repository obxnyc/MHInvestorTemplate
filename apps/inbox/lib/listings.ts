/**
 * Listing alerts (076): the pure half. Nothing here touches the network or
 * the database, so every rule can be checked against a made-up email.
 *
 *   canonicalUrl  one listing, one URL, whatever tracking the email added
 *   sourceOf      which site it came from
 *   emailText     an alert email as text the reader can follow, links kept
 *   matchBoxes    does it fit a buy box -- by the numbers, decided here,
 *                 not by the model
 *   alertText     the text message
 *
 * THE RULE THAT IS EASY TO GET WRONG: a number the listing did not give is
 * UNKNOWN, not zero. A listing with no price is not "under $4M"; it is "price
 * not listed", and it still matches -- the owner wants to see a 60-lot park
 * in Goldsboro whether or not the alert printed a price. Reading a missing
 * price as 0 would pass every price cap and fail every price floor, both
 * silently.
 */

import type { BuyBox } from "./buybox";
import { CLASS_LABEL, UNIT_WORD } from "./buybox";

const TRACKING = /^(utm_|mc_|mkt_|cid$|eid$|ref$|refid$|src$|source$|campaign|trk|tracking|fbclid$|gclid$|_hs|hs_|e$|s$|t$|sid$|uid$|email)/i;

/** A listing URL with the email's tracking taken off, so the same park in
 *  two alerts is one row. Hosts lowercased, "www." dropped, trailing slash
 *  dropped. Query parameters that look like tracking are removed; the rest
 *  are kept, because some sites put the listing id in the query. */
export function canonicalUrl(raw: string): string | null {
  let u: URL;
  try { u = new URL(raw.trim()); } catch { return null; }
  if (!/^https?:$/.test(u.protocol)) return null;
  u.protocol = "https:";
  u.hostname = u.hostname.toLowerCase().replace(/^www\./, "");
  u.hash = "";
  for (const k of [...u.searchParams.keys()]) if (TRACKING.test(k)) u.searchParams.delete(k);
  u.searchParams.sort();
  let s = u.toString();
  if (s.endsWith("/") && u.pathname !== "/") s = s.slice(0, -1);
  return s.replace(/\/\?/, "?");
}

const SOURCES: [RegExp, string][] = [
  [/crexi\.com/i, "crexi"], [/loopnet\.com/i, "loopnet"], [/zillow\.com/i, "zillow"],
  [/realtor\.com/i, "realtor"], [/mobilehomeparkstore\.com/i, "mhpstore"], [/mhbay\.com/i, "mhbay"],
  [/mhvillage\.com/i, "mhvillage"], [/bizbuysell\.com/i, "bizbuysell"], [/craigslist\.org/i, "craigslist"],
  [/facebook\.com/i, "facebook"], [/landwatch\.com|land\.com/i, "landwatch"], [/redfin\.com/i, "redfin"],
];
export const SOURCE_LABEL: Record<string, string> = {
  crexi: "Crexi", loopnet: "LoopNet", zillow: "Zillow", realtor: "Realtor.com", mhpstore: "MobileHomeParkStore",
  mhbay: "MHBay", mhvillage: "MHVillage", bizbuysell: "BizBuySell", craigslist: "Craigslist",
  facebook: "Facebook", landwatch: "LandWatch", redfin: "Redfin", other: "Other",
};
export function sourceOf(...hints: (string | null | undefined)[]) {
  for (const h of hints) for (const [re, s] of SOURCES) if (h && re.test(h)) return s;
  return "other";
}

/** The email as text, with every link written out beside its words --
 *  "Pine Acres MHP [https://crexi.com/properties/123]" -- because an alert
 *  is a list of links and the link is the listing. */
export function emailText(html: string | null | undefined, text: string | null | undefined, max = 60_000) {
  if (!html?.trim()) return (text ?? "").slice(0, max);
  let s = html
    .replace(/<(script|style|head)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<a\b[^>]*?href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, (_m, href: string, inner: string) => {
      const words = inner.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
      return /^https?:/i.test(href) ? ` ${words} [${href}] ` : ` ${words} `;
    })
    .replace(/<(br|\/p|\/div|\/tr|\/li|\/h\d)\b[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&#(\d+);/g, (_m, n) => String.fromCharCode(Number(n)));
  s = s.split("\n").map((l) => l.replace(/[ \t]+/g, " ").trim()).filter(Boolean).join("\n");
  return s.slice(0, max);
}

export type Listing = {
  url: string; title: string | null; asset_class: string | null;
  price: number | null; units: number | null; acres: number | null;
  address: string | null; city: string | null; state: string | null; occupancy: number | null;
};

export type Match = { box: BuyBox; misses: string[]; unknown: string[] };

/**
 * Which active boxes a listing fits. The model is trusted for one thing
 * only -- whether the place is inside a box's area, which is words ("Sanford
 * and east") -- and that answer arrives as `inArea`. Every number is checked
 * here. A box FAILS on a number the listing gave that is out of range; a
 * number the listing did not give is UNKNOWN, recorded, and does not fail.
 */
export function matchBoxes(l: Listing, boxes: BuyBox[], inArea: (box: BuyBox) => boolean): Match[] {
  const out: Match[] = [];
  for (const b of boxes) {
    if (!b.active) continue;
    // A listing nobody could classify (null) fits no box: a guess here is a
    // text about a strip mall.
    if (l.asset_class !== b.asset_class) continue;
    if (b.area.trim() && !inArea(b)) continue;
    const misses: string[] = [], unknown: string[] = [];
    const u = UNIT_WORD[b.asset_class] ?? "units";
    const check = (have: number | null, lo: number | null, hi: number | null, name: string) => {
      if (lo == null && hi == null) return;
      if (have == null) { unknown.push(name); return; }
      if (lo != null && have < lo) misses.push(`${name} ${have} under ${lo}`);
      if (hi != null && have > hi) misses.push(`${name} ${have} over ${hi}`);
    };
    check(l.units, b.min_units, b.max_units, u);
    check(l.price, b.min_price, b.max_price, "price");
    if (b.max_price_per_unit != null) {
      if (l.price == null || !l.units) unknown.push(`price per ${u.replace(/s$/, "")}`);
      else if (l.price / l.units > b.max_price_per_unit) misses.push(`price per ${u.replace(/s$/, "")} over the cap`);
    }
    check(l.occupancy, b.min_occupancy, null, "occupancy");
    if (!misses.length) out.push({ box: b, misses, unknown });
  }
  return out;
}

const money = (n: number) => (n >= 1e6 ? `$${(n / 1e6).toFixed(n >= 1e7 ? 0 : 2).replace(/\.?0+$/, "")}M` : `$${Math.round(n / 1e3)}K`);

/** The text: what, where, the numbers, what was not said, and the link
 *  straight to the listing -- speed is the point, so the tap goes to the
 *  site, not to a page that links to the site. */
export function alertText(l: Listing & { source: string }, m: Match) {
  const u = UNIT_WORD[m.box.asset_class] ?? "units";
  const where = [l.city, l.state].filter(Boolean).join(", ") || "location not given";
  const nums = [
    l.units != null ? `${l.units} ${u}` : null,
    l.price != null ? money(l.price) : "price not listed",
    l.price != null && l.units ? `${money(l.price / l.units)}/${u.replace(/s$/, "")}` : null,
  ].filter(Boolean).join(" · ");
  const label = CLASS_LABEL[m.box.asset_class] ?? m.box.asset_class;
  return [
    `New ${label.toLowerCase().replace(/s$/, "")} on ${SOURCE_LABEL[l.source] ?? l.source}: ${l.title ?? "untitled"}`,
    `${where} · ${nums}`,
    m.unknown.length ? `Not given: ${m.unknown.join(", ")}` : null,
    l.url,
  ].filter(Boolean).join("\n").slice(0, 600);
}

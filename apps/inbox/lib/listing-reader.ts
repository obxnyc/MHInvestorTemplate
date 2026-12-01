import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { ASSET_CLASSES, type BuyBox } from "./buybox";
import { canonicalUrl, type Listing } from "./listings";

/**
 * Reads the listings out of a saved-search alert email.
 *
 * Every site lays its alerts out differently and changes them without
 * telling anybody, so a parser per site would be a parser per breakage.
 * The model reads the email; the code decides everything that matters
 * (`matchBoxes`). The model is asked for two kinds of thing:
 *
 *   - what each listing SAYS -- title, price, units, town -- with null for
 *     anything the email does not state, never an estimate
 *   - for each buy box, whether the listing's town is inside the box's area
 *     ("Sanford and east" is words, and only words can read it)
 *
 * Fails closed: an error or a refusal returns `ok: false` with the reason,
 * the email is recorded as unread, and nothing is texted.
 */

const KINDS = ASSET_CLASSES.map(([k]) => k) as [string, ...string[]];

const Result = z.object({
  is_listing_alert: z.boolean().describe("false for receipts, newsletters, account emails, market reports"),
  listings: z.array(z.object({
    url: z.string().describe("the link to this one listing, exactly as it appears in the email"),
    title: z.string().nullable(),
    asset_class: z.enum(KINDS).nullable().describe("mhp = mobile home / manufactured housing park or community"),
    price: z.number().nullable().describe("asking price in dollars as stated; null if not stated"),
    units: z.number().int().nullable().describe("lots, pads, spaces, units or homes as stated; null if not stated"),
    acres: z.number().nullable(),
    address: z.string().nullable(),
    city: z.string().nullable(),
    state: z.string().nullable().describe("two-letter state code"),
    occupancy: z.number().nullable().describe("percent occupied as stated, 0-100; null if not stated"),
    broker_name: z.string().nullable(),
    broker_firm: z.string().nullable(),
    summary: z.string().nullable().describe("one sentence from the email's own words, or null"),
    in_areas: z.array(z.string()).describe("ids of the buy boxes whose AREA contains this listing's location"),
  })),
});

const SYSTEM = `You read real estate saved-search alert emails (Crexi, LoopNet, Zillow, \
Realtor.com, MobileHomeParkStore, MHBay and similar) and list every property in them.

Rules:
- One entry per property. Ignore links to unsubscribe, settings, ads, "similar \
properties" banners that are not results, and the site's home page.
- Report only what the email states. A number that is not in the email is null. \
Never estimate a price, a lot count or an occupancy.
- "Lots", "pads", "spaces", "sites" and "homes" in a park are units.
- asset_class: mhp for mobile home / manufactured housing parks and communities; \
rv_park for RV parks and campgrounds; multifamily for apartments and 2+ unit \
residential; single_family for houses; land for land; self_storage; commercial \
for retail, office, industrial; other if none fit; null only if you cannot tell.
- in_areas: for each buy box given, include its id if the listing's location is \
inside that box's area as a person in North Carolina would understand it \
("Sanford and east" means Sanford, NC and places east of it in NC). If the \
location is unknown, include none.`;

export type ReadListing = Listing & {
  broker_name: string | null; broker_firm: string | null; summary: string | null; in_areas: string[];
};
export type ReadResult =
  | { ok: true; alert: boolean; listings: ReadListing[] }
  | { ok: false; detail: string; refused?: boolean };

export async function readAlert(email: { from: string; subject: string; body: string }, boxes: BuyBox[]): Promise<ReadResult> {
  if (!process.env.ANTHROPIC_API_KEY) return { ok: false, detail: "ANTHROPIC_API_KEY is not set on this deployment" };
  const areas = boxes.filter((b) => b.active && b.area.trim())
    .map((b) => `- id ${b.id}: ${b.asset_class}, area "${b.area.trim()}"`).join("\n") || "(no buy boxes with an area)";
  try {
    const client = new Anthropic();
    const r = await client.messages.parse({
      model: "claude-opus-5-5",
      max_tokens: 16000,
      system: SYSTEM,
      // Reading, not reasoning: low effort keeps an alert well inside the
      // sixty seconds the plan allows a function.
      output_config: { format: zodOutputFormat(Result), effort: "low" },
      messages: [{
        role: "user",
        content: `Buy boxes:\n${areas}\n\nFrom: ${email.from}\nSubject: ${email.subject}\n\n${email.body}`,
      }],
    });
    if (r.stop_reason === "refusal") return { ok: false, refused: true, detail: "the model declined to read this email" };
    if (r.stop_reason === "max_tokens") return { ok: false, detail: "the email had more listings than one read could hold" };
    const out = r.parsed_output;
    if (!out) return { ok: false, detail: "the reply could not be read as listings" };
    const seen = new Set<string>();
    const listings: ReadListing[] = [];
    for (const l of out.listings) {
      const url = canonicalUrl(l.url);
      if (!url || seen.has(url)) continue;
      seen.add(url);
      listings.push({
        url, title: l.title, asset_class: l.asset_class,
        price: l.price != null && l.price > 0 ? l.price : null,
        units: l.units != null && l.units > 0 ? l.units : null,
        acres: l.acres != null && l.acres > 0 ? l.acres : null,
        address: l.address, city: l.city, state: l.state?.toUpperCase().slice(0, 2) ?? null,
        occupancy: l.occupancy != null && l.occupancy >= 0 && l.occupancy <= 100 ? l.occupancy : null,
        broker_name: l.broker_name, broker_firm: l.broker_firm, summary: l.summary,
        in_areas: l.in_areas,
      });
    }
    return { ok: true, alert: out.is_listing_alert, listings };
  } catch (e) {
    if (e instanceof Anthropic.RateLimitError) return { ok: false, detail: "rate limited; it will be tried again" };
    if (e instanceof Anthropic.APIError) return { ok: false, detail: `the model answered ${e.status}: ${e.message}` };
    return { ok: false, detail: `could not reach the model: ${(e as Error).message}` };
  }
}

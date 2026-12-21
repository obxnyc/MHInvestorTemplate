/**
 * What we are trying to buy, and what is true about the county records it
 * came out of.
 *
 * The 3,575 rows in `mhp_owners` are a bulk load of county parcel records,
 * grouped by owner. They are not tidy, and three of the untidinesses are the
 * sort that a screen reports confidently and wrongly:
 *
 *   - `earliest_sale` is free text. It is sometimes a month ("09/2019"),
 *     sometimes empty, and often the placeholder a county register writes for
 *     "we do not know": 1/1/1900. A screen that prints that one says an owner
 *     has held the park for 126 years.
 *   - `mail_city` sometimes holds the whole tail of the address --
 *     "BLOOMFIELD HILLS MI 48301-1722" -- with `mail_state` and `mail_zip`
 *     empty strings beside it. Joining the four fields with commas gives
 *     "BLOOMFIELD HILLS MI 48301-1722, , ".
 *   - `sites` is a pipe-separated list of every parcel's site address, each
 *     with a trailing ", city" that is frequently just ", ".
 *
 * None of that is visible from a type. All of it is visible on the screen.
 *
 * Called `buying` and not `leads`, because `leads-pull.ts` is already about
 * people wanting to RENT a home and already exports a type called `Lead`. A
 * second `Lead` one letter from `leaks.ts` is the fault this file keeps a list
 * of -- a name borrowed for a second meaning -- so the lead on a park we are
 * trying to buy is a `BuyLead` and lives here.
 */

/** Where a lead has got to. The eight the database will accept (`mhp_leads`'s
 *  own check constraint), in the order a deal actually goes. */
export const STAGES = [
  { key: "new", said: "Not looked at" },
  { key: "researching", said: "Looking into it" },
  { key: "contacted", said: "Reached out" },
  { key: "talking", said: "Talking" },
  { key: "offer", said: "Offer out" },
  { key: "contract", said: "Under contract" },
  { key: "closed", said: "Bought" },
  { key: "dead", said: "No" },
] as const;

export type Stage = (typeof STAGES)[number]["key"];

export const STAGE_KEYS = STAGES.map((s) => s.key) as Stage[];

export const isStage = (v: unknown): v is Stage =>
  typeof v === "string" && (STAGE_KEYS as string[]).includes(v);

export const stageSaid = (v: string): string =>
  STAGES.find((s) => s.key === v)?.said ?? v;

/** Stages that mean nobody is working this one any more. They are left out of
 *  the follow-up count, because a park we decided against is not overdue. */
export const SETTLED: Stage[] = ["closed", "dead"];

/** How somebody was reached. The six `mhp_touches` will accept. */
export const TOUCHES = [
  { key: "call", said: "Call" },
  { key: "text", said: "Text" },
  { key: "email", said: "Email" },
  { key: "letter", said: "Letter" },
  { key: "visit", said: "Visit" },
  { key: "note", said: "Note" },
] as const;

export type TouchKind = (typeof TOUCHES)[number]["key"];

export const TOUCH_KEYS = TOUCHES.map((t) => t.key) as TouchKind[];

export const isTouchKind = (v: unknown): v is TouchKind =>
  typeof v === "string" && (TOUCH_KEYS as string[]).includes(v);

export const touchSaid = (v: string): string =>
  TOUCHES.find((t) => t.key === v)?.said ?? v;

export type Owner = {
  key: string;
  owner: string | null;
  owner2: string | null;
  mailAddress: string | null;
  mailCity: string | null;
  mailState: string | null;
  mailZip: string | null;
  parcels: number | null;
  acres: number | null;
  assessedValue: number | null;
  counties: string | null;
  strong: boolean | null;
  outOfState: boolean | null;
  earliestSale: string | null;
  lat: number | null;
  lon: number | null;
};

export type BuyLead = {
  stage: Stage;
  starred: boolean;
  nextTouch: string | null;
  phone: string | null;
  email: string | null;
  notes: string | null;
  updatedAt: string;
};

export type Touch = {
  id: number;
  kind: string;
  body: string | null;
  at: string;
  by: string | null;
};

/**
 * The mailing address as an envelope would carry it.
 *
 * Every part is dropped if it is empty OR a whitespace-only string, because
 * this loader wrote `''` rather than null for a field the county left blank
 * and `?? ` only catches the null. The city line is assembled separately from
 * the street so that a city which already carries its own state and zip does
 * not get a second set appended to it.
 */
export function mailingOf(o: Pick<Owner, "mailAddress" | "mailCity" | "mailState" | "mailZip">): string[] {
  const part = (v: string | null | undefined) => (v ?? "").trim();
  const street = part(o.mailAddress);
  const city = part(o.mailCity);
  const state = part(o.mailState);
  const zip = part(o.mailZip);

  // "BLOOMFIELD HILLS MI 48301-1722" with no state and no zip beside it is
  // already the whole line. Adding to it is what produced the trailing commas.
  const tail = [city, state, zip].filter(Boolean);
  const line = tail.length <= 1 ? tail[0] ?? "" : `${city}${state ? `, ${state}` : ""}${zip ? ` ${zip}` : ""}`;

  return [street, line].filter(Boolean);
}

/** The placeholder a county register of deeds writes for "no sale on file".
 *  Dates on or before this are not a date, they are a shrug. */
const NO_SALE = /^0?1\/0?1\/1900\b/;

/**
 * When this owner first bought in, or null if the record does not say.
 *
 * Null is its own answer and is said as one. The same shape as the property
 * line that only ever reported whether a line existed: "held since 1900" and
 * "we do not know when they bought it" are different claims, and the second
 * one is the true one for 1,467 of these rows.
 */
export function soldOn(raw: string | null | undefined): string | null {
  const v = (raw ?? "").trim();
  if (!v) return null;
  if (NO_SALE.test(v)) return null;
  // "1/1/1900 12:00:00 AM" is handled above; what is left is either a month
  // ("09/2019") or a full date. The time of day on a deed is noise.
  return v.replace(/\s+\d{1,2}:\d{2}(:\d{2})?\s*(AM|PM)?$/i, "").trim() || null;
}

/**
 * The site addresses, as a list.
 *
 * Each entry is "123 SOME ST, CITY" and the city is very often missing, so the
 * trailing comma comes off. An entry that is nothing but a comma -- the loader
 * emitted one per parcel with no site address at all -- is not an address and
 * is dropped, rather than drawn as a blank row somebody wonders about.
 */
export function sitesOf(raw: string | null | undefined): string[] {
  return (raw ?? "")
    .split("|")
    .map((s) => s.replace(/\s*,\s*$/, "").trim())
    .filter((s) => s && s !== ",");
}

export type Due = "overdue" | "today" | "soon" | "later" | "none";

/**
 * Whether a follow-up is owed.
 *
 * `today` is passed in rather than read from the clock, because a function
 * that reads the clock cannot be asked about a particular day, and a
 * follow-up that is overdue is the whole reason this screen exists.
 *
 * Both dates are plain YYYY-MM-DD, compared as strings: a date has no time
 * zone and turning one into a Date is how "due today" becomes "due yesterday"
 * for anybody east of Greenwich.
 */
export function dueOf(nextTouch: string | null | undefined, today: string): Due {
  const d = (nextTouch ?? "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return "none";
  if (d < today) return "overdue";
  if (d === today) return "today";
  return d <= addDays(today, 7) ? "soon" : "later";
}

/** YYYY-MM-DD, n days on. Built from the parts rather than from a Date, for
 *  the same reason `dueOf` compares strings. */
export function addDays(day: string, n: number): string {
  const [y, m, d] = day.split("-").map(Number);
  const t = Date.UTC(y, (m ?? 1) - 1, d ?? 1) + n * 864e5;
  return new Date(t).toISOString().slice(0, 10);
}

/** Today in Eastern time, which is where the parks are. The server runs in
 *  UTC, so after 7pm "today" is tomorrow unless this is asked properly. */
export function todayEastern(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(now);
}

export type Row = { owner: Owner; lead: BuyLead | null; touches: number; lastTouch: string | null };

const DUE_ORDER: Record<Due, number> = { overdue: 0, today: 1, soon: 2, later: 3, none: 4 };

/**
 * Whether a LEAD is owed a call -- which is not the same question as whether
 * its date has passed.
 *
 * This exists because three places asked it three ways and disagreed on
 * screen. The park we had said no to carried a date from before we said it,
 * so the sort put it at the top of the list, the card flagged it Overdue, and
 * the count beside the heading said one call was owed and meant a different
 * row. Every reading was defensible on its own; together they were a list
 * whose first entry contradicted its own heading.
 *
 * A stage that settles the matter answers "none". Nothing is owed on a park
 * we bought and nothing is owed on a park that said no, whatever date was
 * last written against it.
 */
export function dueFor(lead: BuyLead | null | undefined, today: string): Due {
  if (!lead || SETTLED.includes(lead.stage)) return "none";
  return dueOf(lead.nextTouch, today);
}

/**
 * The working list: who to ring, soonest first.
 *
 * Starred first within a due band rather than above everything, because a
 * starred park with nothing owed on it is not more urgent than a call that
 * was due last Tuesday. Settled last of all, below even the untouched ones:
 * they are on this list to be found, not to be worked.
 */
export function byNext(rows: Row[], today: string): Row[] {
  const band = (r: Row) =>
    (r.lead && SETTLED.includes(r.lead.stage) ? 10 : 0) + DUE_ORDER[dueFor(r.lead, today)];
  return [...rows].sort((a, b) => {
    const da = band(a), db = band(b);
    if (da !== db) return da - db;
    if (a.lead?.starred !== b.lead?.starred) return a.lead?.starred ? -1 : 1;
    const na = a.lead?.nextTouch ?? "", nb = b.lead?.nextTouch ?? "";
    if (na !== nb) return na.localeCompare(nb);
    return (b.owner.parcels ?? 0) - (a.owner.parcels ?? 0);
  });
}

/** How many follow-ups are owed, leaving out the ones nobody is working. */
export function owed(rows: Row[], today: string): number {
  return rows.filter((r) => {
    const d = dueFor(r.lead, today);
    return d === "overdue" || d === "today";
  }).length;
}

/** What to call an owner when the county wrote two names. */
export function nameOf(o: Pick<Owner, "owner" | "owner2">): string {
  const a = (o.owner ?? "").trim();
  const b = (o.owner2 ?? "").trim();
  if (a && b && b !== a) return `${a} & ${b}`;
  return a || b || "(no name on the record)";
}

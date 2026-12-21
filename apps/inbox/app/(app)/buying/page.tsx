import { canSeeOffice } from "@/lib/roles";
import { requireStaff } from "@/lib/supabase-server";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { redirect } from "next/navigation";
import BuyingBoard from "@/components/BuyingBoard";
import {
  isStage, todayEastern, type BuyLead, type Owner, type Row, type Stage,
} from "@/lib/buying";

export const dynamic = "force-dynamic";
export const metadata = { title: "Buying — Larabee Homes" };

/** How many owners one page of the browse list shows. */
export const PAGE = 50;

/**
 * Owners to call: the county's park owners, and where each one has got to.
 *
 * Two halves, because they answer two different questions, and a screen that
 * answers the narrower one confidently is the fault this codebase keeps a
 * list of.
 *
 *   - THE WORKING LIST is everybody with a lead row: somebody has set a
 *     stage, written a note or said when to ring back. It is sorted by what
 *     is owed soonest and is the reason to open this screen in the morning.
 *   - BROWSING is the 3,575 owners the county records gave us, filtered. It
 *     is where a lead comes FROM, and most of it will never be touched.
 *
 * Nothing on this screen was imported by us and none of it has been checked:
 * a mailing address out of a county file is as old as the county's file.
 */
export default async function Buying(
  { searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> },
) {
  const me = await requireStaff();
  if (!me || !canSeeOffice(me.role)) redirect("/");

  const sp = await searchParams;
  const one = (k: string) => {
    const v = sp[k];
    return (Array.isArray(v) ? v[0] : v) ?? "";
  };

  const county = one("county");
  const q = one("q").trim();
  const strong = one("strong") === "1";
  const oos = one("oos") === "1";
  const min = Math.max(0, Math.min(500, Number(one("min")) || 0));
  const page = Math.max(0, Number(one("page")) || 0);
  const stage = isStage(one("stage")) ? (one("stage") as Stage) : "";

  const db = supabaseAdmin();

  // Named columns, and `sites` is not among them. It holds every parcel's
  // site address -- 5,300 characters for the biggest owner -- and the list
  // needs the count, which `parcels` already is. The one owner being opened
  // reads it from /api/buying.
  //
  // ONE STRING LITERAL, not a concatenation. The client infers the row type
  // from the text of the select, so a joined string makes every field on the
  // result an error object rather than a column -- which typechecks at the
  // call and fails at the first property read.
  const COLS = "key, owner, owner2, mail_address, mail_city, mail_state, mail_zip, parcels, acres, assessed_value, counties, strong, out_of_state, earliest_sale, lat, lon";

  /** A `.in()` of 500 keys is a 17 kB URL, which some proxy between here and
   *  Postgres will one day refuse. Asked a hundred at a time instead. */
  const inChunks = async <T,>(keys: string[], ask: (some: string[]) => Promise<T[]>) => {
    const out: T[] = [];
    for (let i = 0; i < keys.length; i += 100) out.push(...await ask(keys.slice(i, i + 100)));
    return out;
  };

  // Every lead there is, which is the working list. Few by definition: 3,575
  // owners and only the ones somebody has done something with.
  const { data: leadRows, error: leadErr } = await db.from("mhp_leads")
    .select("owner_key, stage, starred, next_touch, phone, email, notes, updated_at")
    .limit(2000);

  type LeadRaw = {
    owner_key: string; stage: string; starred: boolean; next_touch: string | null;
    phone: string | null; email: string | null; notes: string | null; updated_at: string;
  };
  const leads = new Map<string, BuyLead>();
  for (const l of (leadRows ?? []) as LeadRaw[]) {
    leads.set(l.owner_key, {
      stage: (isStage(l.stage) ? l.stage : "new") as Stage,
      starred: Boolean(l.starred),
      nextTouch: l.next_touch,
      phone: l.phone, email: l.email, notes: l.notes,
      updatedAt: l.updated_at,
    });
  }

  // How many times each of them has been contacted. Counted here rather than
  // per card, because a count per card is a query per card.
  type TouchRaw = { owner_key: string; at: string };
  const touchRows = await inChunks<TouchRaw>([...leads.keys()], async (some) => {
    const got = await db.from("mhp_touches").select("owner_key, at")
      .in("owner_key", some).order("at", { ascending: false }).limit(5000);
    return (got.data ?? []) as TouchRaw[];
  });
  const touched = new Map<string, { n: number; last: string }>();
  for (const t of touchRows) {
    const had = touched.get(t.owner_key);
    // Ordered newest first, so the first one seen for a key is the last one
    // that happened.
    touched.set(t.owner_key, { n: (had?.n ?? 0) + 1, last: had?.last ?? t.at });
  }

  // The owners behind those leads, whatever the filters say -- the working
  // list is not a filtered view of the browse list, it is the other half of
  // the screen.
  const workTrouble: string[] = [];
  const workRows = await inChunks<unknown>([...leads.keys()], async (some) => {
    const got = await db.from("mhp_owners").select(COLS).in("key", some);
    if (got.error) workTrouble.push(got.error.message);
    return (got.data ?? []) as unknown[];
  });

  // The browse half, filtered, counted and paged. `count: "exact"` rather
  // than the length of what came back: PostgREST stops at 1,000 rows by
  // default, so a list of 3,575 would have said "1,000 owners" and meant it.
  let browse = db.from("mhp_owners").select(COLS, { count: "exact" });
  if (county) browse = browse.eq("counties", county);
  if (strong) browse = browse.eq("strong", true);
  if (oos) browse = browse.eq("out_of_state", true);
  if (min > 0) browse = browse.gte("parcels", min);
  if (q) {
    // The owner's name OR the second name on the deed: a park held by a
    // couple is often filed under one of them only.
    const safe = q.replace(/[%,()]/g, " ");
    browse = browse.or(`owner.ilike.%${safe}%,owner2.ilike.%${safe}%`);
  }
  const { data: browseRows, count, error: browseErr } = await browse
    .order("parcels", { ascending: false, nullsFirst: false })
    .range(page * PAGE, page * PAGE + PAGE - 1);

  // The county list for the filter. Explicitly ranged past the default
  // thousand for the same reason as the count above, and only one column.
  const { data: countyRows } = await db.from("mhp_owners")
    .select("counties").range(0, 4999);
  const counties = [...new Set(((countyRows ?? []) as { counties: string | null }[])
    .map((r) => (r.counties ?? "").trim()).filter(Boolean))].sort();

  type Raw = Record<string, unknown>;
  const asOwner = (r: Raw): Owner => ({
    key: String(r.key),
    owner: (r.owner as string | null) ?? null,
    owner2: (r.owner2 as string | null) ?? null,
    mailAddress: (r.mail_address as string | null) ?? null,
    mailCity: (r.mail_city as string | null) ?? null,
    mailState: (r.mail_state as string | null) ?? null,
    mailZip: (r.mail_zip as string | null) ?? null,
    parcels: r.parcels === null || r.parcels === undefined ? null : Number(r.parcels),
    acres: r.acres === null || r.acres === undefined ? null : Number(r.acres),
    assessedValue: r.assessed_value === null || r.assessed_value === undefined
      ? null : Number(r.assessed_value),
    counties: (r.counties as string | null) ?? null,
    strong: r.strong === null || r.strong === undefined ? null : Boolean(r.strong),
    outOfState: r.out_of_state === null || r.out_of_state === undefined
      ? null : Boolean(r.out_of_state),
    earliestSale: (r.earliest_sale as string | null) ?? null,
    lat: r.lat === null || r.lat === undefined ? null : Number(r.lat),
    lon: r.lon === null || r.lon === undefined ? null : Number(r.lon),
  });

  const rowOf = (o: Owner): Row => {
    const t = touched.get(o.key);
    return { owner: o, lead: leads.get(o.key) ?? null, touches: t?.n ?? 0, lastTouch: t?.last ?? null };
  };

  // The stage filter narrows the WORKING list, which is the only half that
  // has stages -- an owner nobody has touched has no stage at all. Applied
  // here and not merely read out of the URL: a control that looks like a
  // filter and changes nothing is worse than no control, because the list it
  // leaves on screen looks like the answer.
  const working: Row[] = ((workRows ?? []) as Raw[]).map(asOwner).map(rowOf)
    .filter((r) => !stage || r.lead?.stage === stage);
  const browsing: Row[] = ((browseRows ?? []) as Raw[]).map(asOwner).map(rowOf);

  // A failed read must not read as "nobody". Three separate queries, and the
  // screen says which one could not be answered rather than drawing an empty
  // list that looks exactly like the truth.
  const problems = [
    leadErr ? `The leads could not be read: ${leadErr.message}` : "",
    workTrouble.length ? `The owners behind the leads could not be read: ${workTrouble[0]}` : "",
    browseErr ? `The county list could not be read: ${browseErr.message}` : "",
  ].filter(Boolean);

  return (
    <BuyingBoard
      working={working}
      browsing={browsing}
      total={count ?? null}
      counties={counties}
      today={todayEastern()}
      page={page}
      perPage={PAGE}
      filters={{ county, q, strong, oos, min, stage }}
      problems={problems}
      /* A viewer may read this screen (`canSeeOffice`) and the API refuses
         them (`desk`), so the controls are not offered. A button that always
         comes back 403 is worse than no button. */
      canEdit={me.role === "admin" || me.role === "office"}
    />
  );
}

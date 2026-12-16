import { NextResponse } from "next/server";
import { kindOf } from "@/lib/property";
import { supabaseServer, requireStaff } from "@/lib/supabase-server";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { layRow, clamp, angleOf } from "@/lib/park";
import { lookup, ringOf, middle, metres, refOf, nearbyOnStreet, holdsHomes, type ParcelFeature } from "@/lib/parcel";
import { layOut, type Plan } from "@/lib/parkplan";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The shape Postgres uses to say a column is not there. */
const missing = (e: { code?: string; message?: string } | null) =>
  !!e && (e.code === "42703" || e.code === "42P01"
    || /does not exist/i.test(e.message ?? ""));

/**
 * A park, as a plan: every pad, who owns the home on it, and who lives there.
 *
 * One request rather than one per lot. A park is fifty lots and a screen that
 * asks fifty times is a screen that takes four seconds to open on a phone in
 * a driveway, which is where this gets looked at.
 */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const staff = await requireStaff();
  if (!staff) return NextResponse.json({ error: "not signed in" }, { status: 401 });

  const { id } = await ctx.params;
  const supabase = await supabaseServer();

  // This park's own layout arrives with 035. Before it, every park drew
  // the one park whose streets were written into the code, which is
  // right with one park and wrong with two.
  // The property's own pin comes back too. A park with no plan used to
  // open on whichever park was written into the code, because the empty
  // plan it started from kept that park's centre -- and the pin on the
  // property is the one thing that says where THIS park is before
  // anybody describes it.
  let got0 = await supabase
    .from("properties").select("id, name, kind, plan, lat, lng").eq("id", id)
    .maybeSingle();
  let plans = true;
  if (got0.error) {
    plans = false;
    got0 = await supabase
      .from("properties").select("id, name, kind, lat, lng").eq("id", id).maybeSingle();
  }
  if (got0.error) {
    got0 = await supabase
      .from("properties").select("id, name, kind").eq("id", id).maybeSingle();
  }
  const property = got0.data as {
    id: string; name: string; kind: string | null;
    lat?: number | null; lng?: number | null;
    plan?: Record<string, unknown> | null;
  } | null;
  if (!property) return NextResponse.json({ error: "not found" }, { status: 404 });

  // The layout columns arrive with 024 and 030. Asked for tolerantly so the
  // page says "run the migration" rather than failing to open at all.
  const read = (cols: string) => supabase.from("units")
    .select(cols).eq("property_id", id).order("label");

  let pending = false;
  // Asked for in descending order of how much the database might have:
  // 031's ownership columns, then 024 and 030's layout columns, then the
  // bare minimum. A page that says "run the migration" beats one that
  // will not open.
  let got = await read(
    "id, label, lat, lng, map_x, map_y, map_rot, is_vacant, monthly_rent,"
    + " home_kind, we_manage, park_use, tenant_rent_cents");
  if (got.error && missing(got.error)) {
    got = await read(
      "id, label, lat, lng, map_x, map_y, map_rot, is_vacant, monthly_rent, home_kind, we_manage");
  }
  if (got.error && missing(got.error)) {
    got = await read("id, label, lat, lng, map_x, map_y, map_rot, is_vacant, monthly_rent");
  }
  if (got.error && missing(got.error)) {
    pending = true;
    got = await read("id, label, is_vacant, monthly_rent");
  }
  if (got.error) {
    return NextResponse.json({ error: got.error.message }, { status: 500 });
  }
  const rows = (got.data ?? []) as unknown as {
    id: string; label: string; is_vacant: boolean; monthly_rent: number | null;
    map_x?: number | null; map_y?: number | null; map_rot?: number | null;
    home_kind?: "poh" | "toh" | "ioh" | "none" | null;
    we_manage?: boolean | null;
    park_use?: "to_sell" | "we_rent" | "not_home" | null;
    tenant_rent_cents?: number | null;
    lat?: number | null; lng?: number | null;
  }[];
  const unitIds = rows.map((u) => u.id);

  // Who owns the home on each pad: the sale that has not ended. One query for
  // the park, matched up here, rather than a query per lot.
  const owners = new Map<string, Record<string, unknown>>();
  if (unitIds.length) {
    const sales = await supabase.from("home_sales")
      .select("unit_id, sold_on, price_cents, financed, monthly_cents, home_year, home_make, home_serial, owners(id, name)")
      .in("unit_id", unitIds).is("ended_on", null);
    if (sales.error && !missing(sales.error)) {
      console.error("reading home sales failed", sales.error);
    }
    for (const s of sales.data ?? []) {
      const o = s.owners as unknown as { id: string; name: string } | null;
      owners.set(s.unit_id as string, {
        ownerId: o?.id ?? null,
        owner: o?.name ?? null,
        soldOn: s.sold_on,
        priceCents: s.price_cents,
        financed: s.financed,
        monthlyCents: s.monthly_cents,
        homeYear: s.home_year,
        homeMake: s.home_make,
        homeSerial: s.home_serial,
      });
    }
  }

  // Who lives there. A pad can have a home nobody is in -- an investor's
  // empty rental is a different thing from a bare pad, and the plan should
  // not render them the same colour.
  const tenants = new Map<string, string>();
  if (unitIds.length) {
    const { data: people } = await supabase.from("contacts")
      .select("unit_id, full_name, phone, party")
      .in("unit_id", unitIds).eq("party", "current_tenant");
    for (const p of people ?? []) {
      if (p.unit_id) tenants.set(p.unit_id as string, p.full_name || p.phone || "Tenant");
    }
  }

  // --- the property line ---
  //
  // The county's is the default for every property; a line somebody drew
  // on this screen is an override and wins. So a property with no plan
  // of its own still opens on its own land, inside its own line, instead
  // of on a form asking for a parcel viewer's address bar.
  let plan = (property.plan ?? null) as Record<string, unknown> | null;
  // Where the homes are, so a county parcel that does not hold them -- a
  // corner lot that happens to carry the park's street address -- is never
  // taken for the park's line.
  const homes: [number, number][] = Array.isArray(plan?.rows) && (plan!.rows as unknown[]).length
    ? (() => { try { return layOut(plan as unknown as Plan).map((h) => [h.lng, h.lat] as [number, number]); }
               catch { return []; } })()
    : [];
  const county = await countyLine(id, homes);
  const countyRing = ringOf(county?.parcel);
  if (countyRing.length) {
    const drawn = Array.isArray(plan?.fence) && (plan!.fence as unknown[]).length > 3;
    if (!plan) {
      const c = middle(countyRing)!;
      plan = {
        centre: c, rows: [], fence: countyRing, fenceFrom: "county",
        pin: county!.ref ?? undefined,
        /* WHAT THE LOT WILL BE FILED UNDER HAS TO BE WHAT THE UNIT IS
           CALLED. Units on a one-home property are labelled with the
           property's own name; the county's address string carries the
           city, state and zip as well, and `place` matches labels
           exactly. A near-match is the fault that left The Retreat's
           sixty drags saving nothing. */
        address: (kindOf(property.kind ?? "").holds === "one"
          ? (property.name ?? county!.address)
          : county!.address) ?? undefined,
        /* A property that holds ONE home has no lot numbers to give --
           the address is the home. Anything that holds many is a park,
           where "Lot 7" is what a lease is filed under. */
        naming: kindOf(property.kind ?? "").holds === "one" ? "address" : "lot",
        size: { width: 4.88, length: 18.29 },
        bearing: 0, homeTurn: 0, padSpacing: 14, pairGap: 34, streetGap: 60,
        countFrom: "west",
      };
    } else if (!drawn && !homes.length) {
      // Only where there is nothing on the map yet. A park with homes
      // already shows a line, worked out round them, and that line is the
      // owner's: on 17 November this branch put a county parcel in its
      // place on Cross Creek without anybody choosing it.
      plan = { ...plan, fence: countyRing, fenceFrom: "county",
        pin: plan.pin ?? county!.ref ?? undefined };
    }
  }

  return NextResponse.json({
    property: {
      id: property.id, name: property.name, kind: property.kind,
      // Null means nobody has described this park and the county has no
      // line for it either, which the screen says rather than drawing
      // somebody else's park.
      plan,
    },
    // The county's own line, so a drawn override can be compared with it
    // and put back to it.
    county: countyRing.length ? { ring: countyRing, ref: county!.ref } : null,
    // The address matched no parcel: the ones on the same street in the same
    // town, nearest number first, to ask "is it one of these?" -- a park on
    // newly bought land is often still filed under the land's old address.
    nearby: !countyRing.length && !plan && county?.address
      ? await nearbyOnStreet(county.address) : [],
    // Every other property whose line is within reach, drawn faintly round
    // this one, so where two parcels meet -- or fail to -- can be seen.
    neighbours: await neighboursOf(id, countyRing.length ? middle(countyRing)
      : Array.isArray(plan?.centre) ? plan!.centre as [number, number] : null),
    plans,
    pending,
    lots: rows.map((u) => ({
      id: u.id,
      label: u.label,
      lat: u.lat === null || u.lat === undefined ? null : Number(u.lat),
      lng: u.lng === null || u.lng === undefined ? null : Number(u.lng),
      x: u.map_x ?? null,
      y: u.map_y ?? null,
      rot: u.map_rot ?? 0,
      kind: u.home_kind ?? null,
      manage: Boolean(u.we_manage),
      // Of the homes we still own, which are stock. Null before 033,
      // and the tally says so rather than counting the laundry.
      use: u.park_use ?? null,
      tenantRent: u.tenant_rent_cents ?? null,
      vacant: u.is_vacant,
      rent: u.monthly_rent,
      tenant: tenants.get(u.id) ?? null,
      sale: owners.get(u.id) ?? null,
    })),
  });
}

/**
 * Changing the plan: laying a street out, moving a pad, adding one.
 *
 * Writes go through the service role AFTER the read above has established
 * through the user's own client that this person may see the property. The
 * alternative is a second set of rules that drifts away from the first.
 */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const staff = await requireStaff();
  if (!staff) return NextResponse.json({ error: "not signed in" }, { status: 401 });

  const { id } = await ctx.params;
  const supabase = await supabaseServer();
  const { data: property } = await supabase
    .from("properties").select("id").eq("id", id).maybeSingle();
  if (!property) return NextResponse.json({ error: "not found" }, { status: 404 });

  const body = await req.json().catch(() => ({}));
  const db = supabaseAdmin();

  // --- a layout somebody has said is right ---
  //
  // The Retreat's sixty homes were put down and angled one at a time, and
  // then "distorted everywhere" -- by a button, a stale tab or a drag --
  // with the plan as the only copy. A lock is the owner saying "this is
  // the ground now", and it is kept HERE rather than on the screen,
  // because a screen that hides its buttons still has a second tab open
  // somewhere holding the old layout and a debounce waiting to save it.
  const { data: held } = await db.from("properties")
    .select("plan").eq("id", id).maybeSingle();
  const was = (held?.plan ?? null) as Record<string, unknown> | null;
  const locked = was?.locked === true;

  /* A SAVED PROPERTY LINE CHANGES ONLY WHEN SOMEBODY SAYS SO.
   * (Owner, 3 December 2026: "I don't want the property lines changing
   * unless I expressly state it.") The screen sends `lineChange` only from
   * the three things that are choosing a line -- saving a drawn boundary,
   * Use the county line, and taking it from the county. Every other write
   * keeps the line on file, whatever it carries: a stale tab, a debounce, a
   * fit, a re-describe or "Start over" cannot move it. */
  const keepLine = (incoming: Record<string, unknown>) => {
    const had = Array.isArray(was?.fence) && (was!.fence as unknown[]).length > 3;
    if (!had || body.lineChange === true) return incoming;
    return { ...incoming, fence: was!.fence, fenceFrom: was!.fenceFrom,
      ...(was!.pin !== undefined ? { pin: was!.pin } : {}) };
  };

  if (body.action === "lock") {
    const want = body.locked !== false;
    // Locking writes what was on screen, so the layout kept is the one
    // the owner was looking at when they said it was right -- including
    // homes dragged in this browser that never reached the server.
    // Unlocking changes the flag and nothing else.
    const given = body.plan;
    const base = want && given && typeof given === "object" && !Array.isArray(given)
      ? given as Record<string, unknown> : was;
    if (!base) return NextResponse.json({ error: "this park has no layout to lock" }, { status: 400 });
    if (want && locked && given) {
      return NextResponse.json({ error: "Already locked. Unlock it first." }, { status: 409 });
    }
    const plan = { ...keepLine(base), locked: want };
    const { error } = await db.from("properties").update({ plan }).eq("id", id);
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    return NextResponse.json({ ok: true, locked: want });
  }

  const moves = ["plan", "place", "unplace", "row", "move"];
  if (locked && moves.includes(String(body.action))) {
    return NextResponse.json({
      error: "This park's layout is locked, so nothing on the map was changed."
        + " Press Unlock layout first if it really needs to move.",
      locked: true,
    }, { status: 409 });
  }

  // --- lay out a street in one go ---
  if (body.action === "row") {
    const count = Number(body.count);
    if (!Number.isFinite(count) || count < 1 || count > 200) {
      return NextResponse.json({ error: "between 1 and 200 pads" }, { status: 400 });
    }
    const from = { x: clamp(Number(body.fromX)), y: clamp(Number(body.fromY)) };
    const to = { x: clamp(Number(body.toX)), y: clamp(Number(body.toY)) };
    const lots = layRow({
      count: Math.floor(count),
      startAt: Math.floor(Number(body.startAt) || 1),
      step: Math.floor(Number(body.step) || 1),
      from, to,
      // Taken from the street unless somebody overrode it, because homes face
      // the road and the road is the line the row follows.
      rot: Number.isFinite(Number(body.rot)) ? Number(body.rot) : angleOf(from, to),
    });

    // A label that already exists is MOVED, not duplicated. Re-laying a
    // street after getting the ends wrong is the normal case, and a second
    // lot 3107 would be a data problem created by a drawing mistake.
    const { data: existing } = await db.from("units")
      .select("id, label").eq("property_id", id);
    const byLabel = new Map((existing ?? []).map((u) => [String(u.label), u.id as string]));

    const made: string[] = [];
    for (const lot of lots) {
      const known = byLabel.get(lot.label);
      if (known) {
        const { error } = await db.from("units")
          .update({ map_x: lot.x, map_y: lot.y, map_rot: lot.rot }).eq("id", known);
        if (error) return NextResponse.json({ error: error.message }, { status: 500 });
      } else {
        const { error } = await db.from("units").insert({
          property_id: id, label: lot.label,
          map_x: lot.x, map_y: lot.y, map_rot: lot.rot,
          is_vacant: true,
        });
        if (error) return NextResponse.json({ error: error.message }, { status: 500 });
        made.push(lot.label);
      }
    }

    await db.from("properties").update({ map_kind: "plan" }).eq("id", id);
    return NextResponse.json({ ok: true, placed: lots.length, created: made.length });
  }

  // --- nudge one pad ---
  if (body.action === "move") {
    const patch: Record<string, number> = {};
    if (body.x !== undefined) patch.map_x = clamp(Number(body.x));
    if (body.y !== undefined) patch.map_y = clamp(Number(body.y));
    if (body.rot !== undefined) patch.map_rot = Math.round(Number(body.rot));
    const { error } = await db.from("units")
      .update(patch).eq("id", String(body.unitId)).eq("property_id", id);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ ok: true });
  }

  // --- one more pad, where they clicked ---
  if (body.action === "add") {
    const label = String(body.label ?? "").trim();
    if (!label) return NextResponse.json({ error: "give it a number" }, { status: 400 });
    const { error } = await db.from("units").insert({
      property_id: id, label,
      map_x: clamp(Number(body.x)), map_y: clamp(Number(body.y)),
      map_rot: Math.round(Number(body.rot) || 0),
      is_vacant: true,
    });
    if (error) {
      // The unique index on (property_id, label) is doing its job.
      return NextResponse.json({
        error: /duplicate|unique/i.test(error.message)
          ? `There is already a lot ${label} here.` : error.message,
      }, { status: 400 });
    }
    await db.from("properties").update({ map_kind: "plan" }).eq("id", id);
    return NextResponse.json({ ok: true });
  }

  // --- a home put somewhere by hand ---
  //
  // Written to the database rather than to the browser. These are
  // corrections somebody made by dragging fifty one pads into place, and
  // keeping them in local storage meant they lived on one machine, in
  // one browser, until something cleared it -- which is what happened.
  //
  // Stored as the pad's own position, not as an offset from where the
  // layout put it, so that changing the layout cannot move a corrected
  // home. A correction is a statement about the ground.
  if (body.action === "place") {
    const label = String(body.label ?? "").trim();
    const lat = Number(body.lat), lng = Number(body.lng);
    if (!label) return NextResponse.json({ error: "which lot" }, { status: 400 });
    if (!Number.isFinite(lat) || !Number.isFinite(lng)
        || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
      return NextResponse.json({ error: "that is not a place" }, { status: 400 });
    }
    // The rows that were actually written come back, because an update
    // against a label no lot carries succeeds and changes nothing. A
    // caller that treats that as saved will throw away the only other
    // copy of the correction.
    const { data, error } = await db.from("units")
      .update({ lat, lng }).eq("property_id", id).eq("label", label)
      .select("id");
    if (error) {
      return NextResponse.json({
        error: missing(error)
          ? "Migration 024 hasn't been run, so there is nowhere to keep this."
          : error.message,
      }, { status: 400 });
    }
    if (!data?.length) {
      return NextResponse.json({
        error: `There is no lot ${label} here yet, so there is nothing to move.`,
      }, { status: 404 });
    }
    return NextResponse.json({ ok: true, hit: data.length });
  }

  // --- a lot, renumbered ---
  //
  // The number on the ground does not always match the number on a plan:
  // a pad gets split, a number is skipped, a run is renumbered after a
  // sale. Correcting it in front of the park beats going back and
  // describing the whole park again.
  if (body.action === "rename") {
    const from = String(body.from ?? "").trim();
    const to = String(body.to ?? "").trim();
    if (!from || !to) {
      return NextResponse.json({ error: "which lot, and what to" }, { status: 400 });
    }
    if (from === to) return NextResponse.json({ ok: true, hit: 0 });
    // Two lots with the same number is a park where nothing can be filed
    // against the right one, so this refuses rather than making one.
    const { data: clash } = await db.from("units")
      .select("id").eq("property_id", id).eq("label", to).limit(1);
    if (clash?.length) {
      return NextResponse.json({
        error: `There is already a ${to} here.`,
      }, { status: 409 });
    }
    // The rows written come back, for the same reason as `place`: an
    // update against a label no lot carries succeeds and changes nothing.
    const { data, error } = await db.from("units")
      .update({ label: to }).eq("property_id", id).eq("label", from)
      .select("id");
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    if (!data?.length) {
      return NextResponse.json({
        error: `There is no lot ${from} here, so there is nothing to rename.`,
      }, { status: 404 });
    }
    return NextResponse.json({ ok: true, hit: data.length });
  }

  // --- put a home back where the layout wants it ---
  if (body.action === "unplace") {
    const labels: unknown[] = Array.isArray(body.labels) ? body.labels : [];
    const q = db.from("units").update({ lat: null, lng: null }).eq("property_id", id);
    const { error } = labels.length
      ? await q.in("label", labels.map((l) => String(l)))
      : await q.not("lat", "is", null);
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    return NextResponse.json({ ok: true });
  }

  // --- the whole park at once ---
  //
  // Fifty one lots typed in one at a time is an afternoon, and an afternoon
  // nobody spends, so the park sits empty and the map has nothing to say
  // about any of it. The plan already knows every number; this writes them.
  // Only the columns that exist before 024 are named, so seeding works on a
  // database where the layout migrations have not been run yet.
  if (body.action === "seed") {
    const given: unknown[] = Array.isArray(body.labels) ? body.labels : [];
    const labels = [...new Set(
      given.map((l) => String(l ?? "").trim()).filter(Boolean),
    )];
    if (!labels.length) return NextResponse.json({ error: "nothing to add" }, { status: 400 });

    const { data: have } = await db.from("units")
      .select("label").eq("property_id", id);
    const known = new Set((have ?? []).map((u: { label: string }) => u.label));
    const fresh = labels.filter((l) => !known.has(l));
    if (!fresh.length) return NextResponse.json({ ok: true, added: 0 });

    const { error } = await db.from("units").insert(
      fresh.map((label) => ({ property_id: id, label, is_vacant: true })),
    );
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    await db.from("properties").update({ map_kind: "plan" }).eq("id", id);
    return NextResponse.json({ ok: true, added: fresh.length });
  }

  // --- the same answer for a whole park at once ---
  //
  // Fifty one lots, each needing who owns the home and what it is for, is
  // a hundred clicks to say a thing that is true of nearly all of them.
  // Setting the common answer and correcting the handful that differ is
  // the same work in about six.
  //
  // Only lots that have not been answered are touched, unless `over` says
  // otherwise, so running it a second time after correcting a few does
  // not undo the corrections.
  if (body.action === "kinds") {
    const kind = String(body.kind ?? "");
    if (!["poh", "toh", "ioh", "none"].includes(kind)) {
      return NextResponse.json({ error: "pick who owns the homes" }, { status: 400 });
    }
    const manage = kind === "poh" ? true : kind === "none" ? false : Boolean(body.manage);

    const patch: Record<string, unknown> = { home_kind: kind, we_manage: manage };
    if (kind === "poh") {
      const want = String(body.use ?? "");
      patch.park_use = ["to_sell", "we_rent", "not_home"].includes(want) ? want : "to_sell";
    } else {
      patch.park_use = null;
    }

    // Named lots, or every lot nobody has answered for yet.
    const given: unknown[] = Array.isArray(body.labels) ? body.labels : [];
    const labels = given.map((l) => String(l ?? "").trim()).filter(Boolean);

    // Over the top of answers somebody has already given, or only the
    // lots nobody has answered for. Default is to leave corrections
    // alone, so running this twice is safe.
    const over = Boolean(body.over);
    const run = async (cols: Record<string, unknown>) => {
      let q = db.from("units").update(cols).eq("property_id", id);
      if (labels.length) q = q.in("label", labels);
      else if (!over) q = q.or("home_kind.is.null,home_kind.eq.none");
      return q.select("id");
    };

    let got = await run(patch);
    if (got.error && /park_use/.test(got.error.message)) {
      delete patch.park_use;
      got = await run(patch);
    }
    if (got.error) {
      return NextResponse.json({
        error: /home_kind|we_manage/.test(got.error.message)
          ? "Migration 031 hasn't been run yet, so there is nowhere to record this."
          : got.error.message,
      }, { status: 400 });
    }
    return NextResponse.json({ ok: true, marked: got.data?.length ?? 0 });
  }

  // --- how this park is laid out ---
  //
  // Written whole. A plan is read and changed as one thing -- move the
  // block, turn it, widen the street -- and a patch of one field would
  // be a second way to say the same thing.
  if (body.action === "plan") {
    if (!body.plan || typeof body.plan !== "object" || Array.isArray(body.plan)) {
      return NextResponse.json({ error: "that is not a plan" }, { status: 400 });
    }
    const plan = keepLine(body.plan as Record<string, unknown>);
    const { error } = await db.from("properties").update({ plan }).eq("id", id);
    if (error) {
      return NextResponse.json({
        error: /plan/.test(error.message) && missing(error)
          ? "Migration 035 hasn't been run, so there is nowhere to keep this park's layout."
          : error.message,
      }, { status: 400 });
    }
    return NextResponse.json({ ok: true });
  }

  return NextResponse.json({ error: "unknown action" }, { status: 400 });
}

/**
 * This property's county parcel: what is on file, or a lookup now.
 *
 * Looked up the first time anybody opens a property that has none, and
 * kept. The service is the state's, reachable from the deployment though
 * not from a development machine; a failed lookup costs nothing but a
 * line that is not drawn yet, and the next opening tries again.
 */
async function countyLine(id: string, homes: [number, number][]): Promise<{
  parcel: ParcelFeature | null; ref: string | null; address: string | null;
} | null> {
  const db = supabaseAdmin();
  const got = await db.from("properties")
    .select("address, lat, lng, parcel_geojson, parcel_ref").eq("id", id).maybeSingle();
  if (got.error || !got.data) return null;
  const row = got.data as {
    address: string | null; lat: number | null; lng: number | null;
    parcel_geojson: ParcelFeature | null; parcel_ref: string | null;
  };
  const address = row.address?.replace(/,\s*Lot\s*#.*$/i, "") ?? null;
  if (row.parcel_geojson) {
    // Kept on file, but not used as this park's line if its homes are not
    // on it: the parcel answers "what does the address match", which is a
    // narrower question than "where is the park".
    return holdsHomes(ringOf(row.parcel_geojson), homes)
      ? { parcel: row.parcel_geojson, ref: row.parcel_ref, address }
      : { parcel: null, ref: null, address };
  }
  if (!address) return { parcel: null, ref: null, address };
  const pin = row.lat != null && row.lng != null
    ? [Number(row.lng), Number(row.lat)] as [number, number] : null;
  const found = await lookup(address, pin);
  if (!found || !holdsHomes(ringOf(found), homes)) return { parcel: null, ref: null, address };
  const ref = refOf(found);
  await db.from("properties").update({
    parcel_geojson: found, parcel_ref: ref, parcel_at: new Date().toISOString(),
  }).eq("id", id);
  return { parcel: found, ref, address };
}

/** Other properties' lines near this one: a drawn override where there
 *  is one, the county's otherwise -- the same rule as this property's. */
async function neighboursOf(id: string, at: [number, number] | null) {
  if (!at) return [];
  const db = supabaseAdmin();
  const { data } = await db.from("properties")
    .select("id, name, plan, parcel_geojson").neq("id", id)
    .or("parcel_geojson.not.is.null,plan.not.is.null");
  const out: { id: string; name: string; ring: number[][]; from: "county" | "drawn" }[] = [];
  for (const p of (data ?? []) as {
    id: string; name: string; plan: { fence?: number[][]; fenceFrom?: string } | null;
    parcel_geojson: ParcelFeature | null;
  }[]) {
    const drawn = p.plan?.fence && p.plan.fence.length > 3 && p.plan.fenceFrom !== "county"
      ? p.plan.fence : null;
    const ring = drawn ?? (p.plan?.fence?.length ? p.plan.fence : ringOf(p.parcel_geojson));
    const c = middle(ring);
    if (!c || metres(c, at) > 1500) continue;
    out.push({ id: p.id, name: p.name, ring, from: drawn ? "drawn" : "county" });
  }
  return out;
}

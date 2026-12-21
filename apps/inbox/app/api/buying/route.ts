import { NextResponse } from "next/server";
import { requireStaff } from "@/lib/supabase-server";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { isStage, isTouchKind, sitesOf, type Touch } from "@/lib/buying";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** A plain-text field, trimmed, with empty meaning "cleared" rather than "". */
const text = (v: unknown, max: number): string | null => {
  const s = String(v ?? "").trim();
  if (!s) return null;
  return s.slice(0, max);
};

async function desk() {
  const me = await requireStaff();
  if (me?.role !== "admin" && me?.role !== "office") return null;
  return me;
}

/**
 * Whether this is a real owner on the county list.
 *
 * `mhp_leads.owner_key` is deliberately not a foreign key -- the owner table
 * is bulk-loaded and will be reloaded, and a cascade would take somebody's
 * notes with it -- so nothing in the database refuses a key that stands for
 * nobody. A lead filed against a mistyped key is a lead no screen will ever
 * show again, which is indistinguishable from the save having failed.
 */
async function ownerExists(db: ReturnType<typeof supabaseAdmin>, key: string) {
  const { data, error } = await db.from("mhp_owners").select("key").eq("key", key).maybeSingle();
  if (error) throw new Error(error.message);
  return Boolean(data);
}

/** One owner in full: every site address, and everything said to them. */
export async function GET(req: Request) {
  const me = await desk();
  if (!me) return NextResponse.json({ error: "not allowed" }, { status: 403 });

  const key = new URL(req.url).searchParams.get("key") ?? "";
  if (!key) return NextResponse.json({ error: "which owner?" }, { status: 400 });

  const db = supabaseAdmin();

  // `sites` is held back from the list -- it is every parcel's address, up to
  // 5,300 characters for one owner -- and read only for the one being opened.
  const { data: owner, error: oErr } = await db.from("mhp_owners")
    .select("key, sites, by_use, by_owner, by_legal, by_subdiv")
    .eq("key", key).maybeSingle();
  if (oErr) return NextResponse.json({ error: oErr.message }, { status: 500 });
  if (!owner) return NextResponse.json({ error: "no such owner" }, { status: 404 });

  // The key is named. `mhp_touches` has one link to `staff` today, so a bare
  // `staff(full_name)` would resolve -- and the day a second one is added
  // PostgREST refuses the WHOLE select, `data` comes back null, and the log
  // reads as empty rather than as broken. That is the fault `embed-check`
  // exists for; naming it costs nothing now.
  const { data: rows, error: tErr } = await db.from("mhp_touches")
    .select("id, kind, body, at, by, staff!mhp_touches_by_fkey(full_name)")
    .eq("owner_key", key).order("at", { ascending: false }).limit(200);
  // A touch log that cannot be read is said so, not drawn as "nothing was
  // ever said to them". The absence of an answer is not an answer.
  if (tErr) return NextResponse.json({ error: tErr.message }, { status: 500 });

  type Raw = Touch & { staff: { full_name: string | null } | null };
  const touches = ((rows ?? []) as unknown as Raw[]).map((r) => ({
    id: r.id, kind: r.kind, body: r.body, at: r.at,
    who: r.staff?.full_name ?? null,
  }));

  return NextResponse.json({
    sites: sitesOf(owner.sites as string | null),
    why: {
      use: Boolean(owner.by_use), owner: Boolean(owner.by_owner),
      legal: Boolean(owner.by_legal), subdivision: Boolean(owner.by_subdiv),
    },
    touches,
  });
}

/**
 * Stage, star, next call, phone, email, notes.
 *
 * An upsert, because a lead row does not exist until somebody does something
 * with the owner -- 3,575 owners and a handful being worked, so the row is
 * made by the first press rather than by the import.
 */
export async function PATCH(req: Request) {
  const me = await desk();
  if (!me) return NextResponse.json({ error: "not allowed" }, { status: 403 });

  const body = await req.json().catch(() => ({}));
  const key = String(body.key ?? "");
  if (!key) return NextResponse.json({ error: "which owner?" }, { status: 400 });

  const db = supabaseAdmin();
  try {
    if (!(await ownerExists(db, key))) {
      return NextResponse.json({ error: "no such owner on the county list" }, { status: 404 });
    }
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }

  const patch: Record<string, unknown> = {};
  if ("stage" in body) {
    // No default. A stage the database would refuse is refused here with the
    // word in it, rather than silently becoming 'new' -- which would read as
    // the press having worked and put the deal back to the start.
    if (!isStage(body.stage)) {
      return NextResponse.json({ error: `not a stage: ${body.stage}` }, { status: 400 });
    }
    patch.stage = body.stage;
  }
  if ("starred" in body) patch.starred = Boolean(body.starred);
  if ("nextTouch" in body) {
    const d = String(body.nextTouch ?? "").trim();
    if (d && !DAY.test(d)) {
      return NextResponse.json({ error: "a date like 2027-01-15" }, { status: 400 });
    }
    patch.next_touch = d || null;
  }
  if ("phone" in body) patch.phone = text(body.phone, 40);
  if ("email" in body) patch.email = text(body.email, 200);
  if ("notes" in body) patch.notes = text(body.notes, 8000);

  if (!Object.keys(patch).length) {
    return NextResponse.json({ error: "nothing to change" }, { status: 400 });
  }

  // `updated_at` defaults to now() on insert and would otherwise sit there
  // stale through every update, so the screen's "changed 3 days ago" would be
  // the day the lead was made rather than the day it last moved.
  const { data, error } = await db.from("mhp_leads")
    .upsert({ owner_key: key, ...patch, updated_at: new Date().toISOString(), updated_by: me.id },
            { onConflict: "owner_key" })
    .select("owner_key, stage, starred, next_touch, phone, email, notes, updated_at")
    .single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true, lead: data });
}

/**
 * Write down what was said, and when to ring back.
 *
 * `by` is set from the session rather than taken from the request: the row
 * policy on this table requires `by = auth.uid()`, and this route writes with
 * the service role, which skips row policies -- so the rule has to be kept
 * here or the log says nobody made the call.
 */
export async function POST(req: Request) {
  const me = await desk();
  if (!me) return NextResponse.json({ error: "not allowed" }, { status: 403 });

  const body = await req.json().catch(() => ({}));
  const key = String(body.key ?? "");
  if (!key) return NextResponse.json({ error: "which owner?" }, { status: 400 });
  if (!isTouchKind(body.kind)) {
    return NextResponse.json({ error: `not a kind: ${body.kind}` }, { status: 400 });
  }

  const db = supabaseAdmin();
  try {
    if (!(await ownerExists(db, key))) {
      return NextResponse.json({ error: "no such owner on the county list" }, { status: 404 });
    }
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }

  const { data, error } = await db.from("mhp_touches")
    .insert({ owner_key: key, kind: body.kind, body: text(body.body, 8000), by: me.id })
    .select("id, kind, body, at").single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  // Logging a call and saying when to ring back is one press, so the stage
  // and the next date come with it. Reported separately: a touch that went in
  // and a lead that did not is not a failed save, and saying it failed would
  // have somebody log the same call twice.
  const also: Record<string, unknown> = {};
  if (isStage(body.stage)) also.stage = body.stage;
  if ("nextTouch" in body) {
    const d = String(body.nextTouch ?? "").trim();
    if (!d || DAY.test(d)) also.next_touch = d || null;
  }
  let leadError: string | null = null;
  if (Object.keys(also).length) {
    const { error: lErr } = await db.from("mhp_leads")
      .upsert({ owner_key: key, ...also, updated_at: new Date().toISOString(), updated_by: me.id },
              { onConflict: "owner_key" });
    if (lErr) leadError = lErr.message;
  }

  return NextResponse.json({
    ok: true,
    touch: { ...data, who: me.full_name ?? null },
    ...(leadError ? { leadError } : {}),
  });
}

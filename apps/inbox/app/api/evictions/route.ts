import { NextResponse } from "next/server";
import { requireStaff, supabaseServer } from "@/lib/supabase-server";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { CASE_COLS, notThere, startingFacts, toCase, type CaseRow } from "@/lib/evictions-data";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export type EvictionDesk = { cases: CaseRow[]; me: string; owner: boolean };

/** Every case. Admins only, here and in the database. */
export async function GET() {
  const me = await requireStaff();
  if (!me) return NextResponse.json({ error: "not signed in" }, { status: 401 });
  if (me.role !== "admin") return NextResponse.json({ error: "Evictions are open to admins only." }, { status: 403 });
  const { data, error } = await (await supabaseServer()).from("eviction_cases")
    .select(CASE_COLS).order("created_at", { ascending: false }).limit(1000);
  if (error) {
    return NextResponse.json({ error: notThere(error)
      ? "Evictions are not set up in the database yet." : `The cases could not be read: ${error.message}` }, { status: 500 });
  }
  return NextResponse.json({ cases: (data ?? []).map((r) => toCase(r as Record<string, unknown>)),
    me: me.full_name, owner: Boolean(me.reads_all_dms) } satisfies EvictionDesk);
}

/** Open a case for one tenant. Only ever because a person pressed Start. */
export async function POST(req: Request) {
  const me = await requireStaff();
  if (!me) return NextResponse.json({ error: "not signed in" }, { status: 401 });
  if (me.role !== "admin") return NextResponse.json({ error: "Evictions are open to admins only." }, { status: 403 });
  const b = await req.json().catch(() => ({})) as { contactId?: unknown };
  const contactId = String(b.contactId ?? "");
  const db = supabaseAdmin();

  const { data: who, error: whoError } = await db.from("contacts")
    .select("id, full_name, rm_tenant_id").eq("id", contactId).maybeSingle();
  if (whoError) return NextResponse.json({ error: whoError.message }, { status: 500 });
  if (!who) return NextResponse.json({ error: "Choose the tenant first." }, { status: 400 });

  const { data: open, error: openError } = await db.from("eviction_cases")
    .select("id, status").eq("contact_id", who.id);
  if (openError) return NextResponse.json({ error: openError.message }, { status: 500 });
  const now = open?.find((c) => c.status !== "closed");
  if (now) return NextResponse.json({ ok: true, id: now.id, already: true });

  try {
    const start = await startingFacts(db, who.id, who.rm_tenant_id ?? null);
    const { data: made, error } = await db.from("eviction_cases").insert({
      rm_tenant_id: who.rm_tenant_id ?? null, contact_id: who.id, unit_id: start.unitId,
      property_id: start.propertyId, status: "preparing", facts: start.facts, created_by: me.id,
    }).select("id").single();
    if (error) throw new Error(error.message);
    await db.from("eviction_events").insert({
      case_id: made.id, by_staff: me.id, who_name: me.full_name, body: "Case started",
    });
    return NextResponse.json({ ok: true, id: made.id });
  } catch (e) {
    return NextResponse.json({ error: `The case was not started. ${(e as Error).message}` }, { status: 500 });
  }
}

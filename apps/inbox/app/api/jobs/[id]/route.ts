import { NextResponse } from "next/server";
import { requireStaff, supabaseServer } from "@/lib/supabase-server";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { signMedia } from "@/lib/media";
import { canSeeOffice, canSeeRepairs, isDesk } from "@/lib/roles";

export const runtime = "nodejs";

/** One job, opened: its photographs, what has happened on it, the last of the
 *  tenant's thread, and what the person going has said back.
 *
 *  Asked for when a job is opened rather than with the list, because signing
 *  every picture on every job is a round trip each for things nobody opened. */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const staff = await requireStaff();
  if (!staff) return NextResponse.json({ error: "not signed in" }, { status: 401 });
  if (!canSeeRepairs(staff.role)) {
    return NextResponse.json({ error: "not allowed" }, { status: 403 });
  }

  const { id } = await ctx.params;
  /* Maintenance staff: the repair, its photographs, its history and what the
     tenant said. Not the vendors' threads, where a price is as likely as
     anything. */
  const office = canSeeOffice(staff.role);
  const db = office ? await supabaseServer() : supabaseAdmin();
  const { data: job, error } = await db.from("work_orders")
    .select("id, conversation_id, assigned_vendor, reported_photos, completion_photos, completion_waiver")
    .eq("id", id).maybeSingle();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  if (!job) return NextResponse.json({ error: "not found" }, { status: 404 });

  const said = async (thread: string | null, n: number, show = office) => {
    if (!thread || !show) return [];
    const { data } = await db.from("messages")
      .select("id, direction, body, body_en, channel, status, created_at")
      .eq("conversation_id", thread).in("channel", ["sms", "email"])
      .order("created_at", { ascending: false }).limit(n);
    return (data ?? []).reverse().map((m) => ({
      id: m.id, mine: m.direction === "outbound", body: m.body_en || m.body,
      at: m.created_at, failed: m.status === "failed" || m.status === "undelivered",
      delivered: m.status === "delivered",
    }));
  };
  /* Everybody on it from outside, the main person first, each with the last
     of what was said and when they opened their link. */
  const { data: beside, error: besideError } = await db.from("work_order_helpers")
    .select("contact_id").eq("work_order_id", id).not("contact_id", "is", null).order("added_at");
  if (besideError) return NextResponse.json({ error: besideError.message }, { status: 500 });
  const outside = [job.assigned_vendor, ...(beside ?? []).map((h) => h.contact_id)].filter(Boolean) as string[];
  const people = Promise.all(outside.map(async (contactId) => {
    const [{ data: thread }, { data: who }] = await Promise.all([
      db.from("conversations").select("id").eq("contact_id", contactId)
        .order("last_message_at", { ascending: false }).limit(1).maybeSingle(),
      db.from("contacts").select("full_name, company, jobs_seen_at").eq("id", contactId).maybeSingle(),
    ]);
    return { id: contactId, name: who?.full_name || who?.company || "Vendor", seenAt: who?.jobs_seen_at ?? null,
             thread: (thread?.id ?? null) as string | null, said: await said(thread?.id ?? null, 4) };
  }));

  const [events, tenant, vendors, issue] = await Promise.all([
    db.from("work_order_events").select("id, at, kind, body, who_name")
      .eq("work_order_id", id).order("at", { ascending: false }).limit(100),
    said(job.conversation_id, office ? 6 : 20, true),
    people,
    job.conversation_id
      ? db.from("messages").select("external_id").eq("conversation_id", job.conversation_id)
          .like("external_id", "rm:issue:%").limit(2)
      : Promise.resolve({ data: [] as { external_id: string | null }[] }),
  ]);
  if (events.error) {
    return NextResponse.json({ error: events.error.message }, { status: 500 });
  }

  const before = (job.reported_photos ?? []) as string[];
  const after = (job.completion_photos ?? []) as string[];
  const signed = await signMedia(db, [...before, ...after]);
  const files = (paths: string[]) => paths.map((path) => ({ path, src: signed.get(path) ?? null }));

  return NextResponse.json({
    events: (events.data ?? []).map((e) => ({
      id: e.id, at: e.at, kind: e.kind, body: e.body, who: e.who_name })),
    tenantSaid: tenant, vendors: office ? vendors : vendors.map((v) => ({ ...v, thread: null })),
    before: files(before), after: files(after), waiver: job.completion_waiver,
    // Two issues on one thread cannot say which this job is.
    rmIssue: issue.data?.length === 1
      ? String(issue.data[0]!.external_id).replace("rm:issue:", "") : null,
  });
}

/** Record what a job cost, or which trade it was.
 *
 *  Saves on its own as soon as a field is left, because this gets filled in
 *  while holding a stack of invoices and a "Save" button at the bottom of a
 *  long list is a button that does not get pressed. */
export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const staff = await requireStaff();
  if (!staff) return NextResponse.json({ error: "not signed in" }, { status: 401 });
  if (!isDesk(staff.role)) return NextResponse.json({ error: "not allowed" }, { status: 403 });

  const { id } = await ctx.params;
  const { costCents, invoiceRef, tradeId, finding } = await req.json();

  const patch: Record<string, unknown> = {};
  if (costCents !== undefined) {
    if (costCents !== null && (!Number.isInteger(costCents) || costCents < 0)) {
      return NextResponse.json({ error: "that isn't an amount" }, { status: 400 });
    }
    patch.cost_cents = costCents;
    // Who and when, so a figure someone questions later has an author. Cleared
    // along with the price, rather than left pointing at a number that is gone.
    patch.costed_by = costCents === null ? null : staff.id;
    patch.costed_on = costCents === null ? null : new Date().toISOString().slice(0, 10);
  }
  if (invoiceRef !== undefined) patch.invoice_ref = String(invoiceRef).trim() || null;
  if (finding !== undefined) patch.finding = String(finding ?? "").trim().slice(0, 1000) || null;
  if (tradeId !== undefined) patch.trade_id = tradeId || null;
  if (!Object.keys(patch).length) return NextResponse.json({ ok: true });

  const { error } = await supabaseAdmin().from("work_orders").update(patch).eq("id", id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}

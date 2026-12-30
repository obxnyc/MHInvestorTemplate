import { NextResponse } from "next/server";
import { supabaseServer, requireStaff } from "@/lib/supabase-server";
import { canSeeOffice, canSeeRepairs, canWorkRepairs, isDesk, labelOf } from "@/lib/roles";
import { workerFor } from "@/lib/worker-for";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { prettyPhone, realPhone } from "@/lib/format";
import { reachFor } from "@/lib/reachable";
import { isEmployee, WORKERS } from "@/lib/workers";
import { askOf, COMBINED, WRAP_DAYS, type DeskJob, type DeskVendor } from "@/lib/desk";
import { ASKED } from "@/lib/visit-talk";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export type DeskRow = DeskJob & {
  tenant: { id: string; name: string | null; phone: string | null; tel: string | null } | null;
  reach: { by: "sms" | "email" | "none"; to?: string; why?: string };
  /** Whether there is a number to call them on. */
  canCall: boolean;
  placeHint: string | null;
  /** The message it came from. Two repairs split from one request share it. */
  requestId: string | null;
  costCents: number | null; invoiceRef: string | null;
  evidence: number; proof: number;
  /** Anybody on it besides the main person. */
  helpers: Helper[];
  /** Whether everybody is reminded before the visit. */
  reminders: boolean;
};
export type Helper = { kind: "contact" | "staff"; id: string; name: string; textedAt: string | null };

const JOB = "id, summary, detail, status, urgency, trade_id, unit_id, assigned_vendor, assigned_tech, scheduled_for, visit_ends_at, visit_reminders, due_at, created_at, completed_at, conversation_id, source_message, cost_cents, invoice_ref, follow_up_at, finding, reported_photos, completion_photos, units(label, property_id, properties(name, market_id)), vendor:assigned_vendor(full_name, company), tech:assigned_tech(full_name), conversations(status, place_hint, contacts(id, full_name, phone, email))";

/**
 * Everything the maintenance screen draws, in one answer.
 *
 * A read that fails is reported. An empty list would read as "nothing needs
 * you", which is the one wrong answer this screen must never give.
 */
export async function GET() {
  const staff = await requireStaff();
  if (!staff) return NextResponse.json({ error: "not signed in" }, { status: 401 });
  if (!canSeeRepairs(staff.role)) {
    return NextResponse.json({ error: "not allowed" }, { status: 403 });
  }

  /* Maintenance staff see every work order and none of the money. The database
     shows them only their own rows, and a row policy cannot leave a column
     out, so theirs is read here and the money taken off below. */
  const office = canSeeOffice(staff.role);
  const db = office ? await supabaseServer() : supabaseAdmin();
  const [open, shut, trades, vendors, people, twins, extra, asks] = await Promise.all([
    db.from("work_orders").select(JOB)
      .not("status", "in", "(done,cancelled)").order("created_at").limit(1000),
    db.from("work_orders").select(JOB)
      .in("status", ["done", "cancelled"])
      .order("completed_at", { ascending: false, nullsFirst: false }).limit(400),
    db.from("trades").select("id, label, sort").order("sort"),
    db.from("contacts")
      .select("id, full_name, company, phone, party, preferred, insured_until, vendor_trades(trade_id), vendor_markets(market_id)")
      .in("party", WORKERS).order("full_name"),
    db.from("staff").select("id, full_name, role").eq("active", true).order("full_name"),
    db.from("work_order_events").select("work_order_id").eq("kind", "cancelled").in("body", COMBINED),
    db.from("work_order_helpers").select("work_order_id, contact_id, staff_id, texted_at").order("added_at").limit(1000),
    db.from("visit_requests").select("work_order_id, step, asked_at, want_from, want_to, visit_at, confirmed")
      .in("step", ASKED).limit(1000),
  ]);
  const failed = open.error ?? shut.error ?? trades.error ?? vendors.error ?? people.error ?? twins.error ?? extra.error ?? asks.error;
  if (failed) {
    return NextResponse.json(
      { error: `The jobs could not be read: ${failed.message}` }, { status: 500 });
  }

  const names = new Map([...(vendors.data ?? []).map((v) => [v.id, v.full_name || v.company] as const),
    ...(people.data ?? []).map((p) => [p.id, p.full_name] as const)]);
  const beside = new Map<string, Helper[]>();
  for (const h of extra.data ?? []) {
    const id = (h.contact_id ?? h.staff_id) as string;
    beside.set(h.work_order_id, [...(beside.get(h.work_order_id) ?? []), {
      kind: h.contact_id ? "contact" : "staff", id, name: names.get(id) || "Someone no longer on file",
      textedAt: h.texted_at }]);
  }

  const asked = new Map((asks.data ?? []).map((a) => [a.work_order_id as string, a]));
  const combined = new Set((twins.data ?? []).map((e) => e.work_order_id as string));
  const rows = [...(open.data ?? []), ...(shut.data ?? [])];
  const cut = Date.now() - WRAP_DAYS * 864e5;
  const live = rows.filter((r) => !["done", "cancelled"].includes(r.status)
    || (r.completed_at && Date.parse(r.completed_at) > cut)).map((r) => r.id as string);

  const { data: events, error: eventsError } = live.length
    ? await db.from("work_order_events").select("work_order_id, kind, at")
        .in("work_order_id", live).order("at")
    : { data: [], error: null };
  if (eventsError) {
    return NextResponse.json(
      { error: `The job history could not be read: ${eventsError.message}` }, { status: 500 });
  }
  const last = new Map<string, string>();
  for (const e of events ?? []) last.set(`${e.work_order_id}:${e.kind}`, e.at as string);
  const when = (id: string, ...kinds: string[]) => kinds
    .map((k) => last.get(`${id}:${k}`)).filter((x): x is string => Boolean(x))
    .sort().at(-1) ?? null;

  const hide = (r: DeskRow["reach"]): DeskRow["reach"] => (office ? r : { by: r.by, why: r.why });
  const jobs: DeskRow[] = rows.map((r) => {
    const unit = r.units as unknown as { label: string | null; property_id: string;
      properties: { name: string; market_id: string | null } | null } | null;
    const vendor = r.vendor as unknown as { full_name: string | null; company: string | null } | null;
    const tech = r.tech as unknown as { full_name: string } | null;
    const convo = r.conversations as unknown as { status: string; place_hint: string | null;
      contacts: { id: string; full_name: string | null; phone: string | null; email: string | null } | null } | null;
    const person = convo?.contacts ?? null;
    const tel = realPhone(person?.phone);
    const property = unit?.properties?.name ?? null;
    /* A single house is a property and a unit with the same name. */
    const where = unit
      ? [...new Set([property, unit.label].filter(Boolean))].join(" · ") || null : null;
    return {
      id: r.id, duplicate: r.status === "cancelled" && combined.has(r.id), summary: r.summary, detail: r.detail, status: r.status,
      urgency: r.urgency ?? 3, urgencySet: last.has(`${r.id}:urgency`),
      tradeId: r.trade_id, unitId: r.unit_id, propertyId: unit?.property_id ?? null,
      marketId: unit?.properties?.market_id ?? null, where,
      vendorId: r.assigned_vendor, staffId: r.assigned_tech,
      who: vendor?.full_name || vendor?.company || tech?.full_name || null,
      scheduledFor: r.scheduled_for, dueAt: r.due_at,
      createdAt: r.created_at, completedAt: r.completed_at,
      assignedAt: when(r.id, "assigned", "vendor_texted", "vendor_told"),
      partsAt: when(r.id, "parts"),
      followUpAt: r.follow_up_at, finding: r.finding,
      tenantToldAt: when(r.id, "tenant_told", "wrapped"),
      conversationId: r.conversation_id,
      threadOpen: Boolean(convo) && convo!.status !== "closed",
      tenant: person ? { id: person.id, name: person.full_name,
        // Maintenance staff call and text from here, on the company number.
        phone: office && tel ? prettyPhone(tel) : null, tel: office ? tel : null } : null,
      canCall: Boolean(tel),
      reach: convo ? hide(reachFor(person))
        : { by: "none", why: "This job did not come from a tenant, so there is nobody to message." },
      requestId: r.source_message,
      placeHint: convo?.place_hint ?? null,
      costCents: office ? r.cost_cents : null, invoiceRef: office ? r.invoice_ref : null,
      evidence: (r.reported_photos ?? []).length,
      proof: (r.completion_photos ?? []).length,
      helpers: beside.get(r.id) ?? [],
      visitEndsAt: r.visit_ends_at, reminders: r.visit_reminders !== false,
      ask: askOf(asked.get(r.id)),
    };
  });

  const list: DeskVendor[] = (vendors.data ?? []).map((v) => {
    const tel = realPhone(v.phone);
    return {
      id: v.id, name: v.full_name || v.company || prettyPhone(v.phone), company: v.company,
      phone: tel ? prettyPhone(tel) : null, canText: Boolean(tel), employee: isEmployee(v.party), preferred: v.preferred,
      trades: ((v.vendor_trades ?? []) as { trade_id: string }[]).map((x) => x.trade_id),
      markets: ((v.vendor_markets ?? []) as { market_id: string }[]).map((x) => x.market_id),
      insuredUntil: v.insured_until,
    };
  });

  const employees = new Set((vendors.data ?? []).filter((v) => isEmployee(v.party))
    .map((v) => (v.full_name ?? "").trim().toLowerCase()));

  return NextResponse.json({
    jobs, trades: trades.data ?? [], vendors: list,
    // Somebody whose job is the building or the desk. Showings and crew are
    // not sent to a repair from here.
    // An employee who also signs in is on the list once, as the Employee: that
    // is the one who is texted.
    staff: (people.data ?? []).filter((p) => isDesk(p.role)
      || (p.role === "tech" && !employees.has(p.full_name.trim().toLowerCase())))
      .map((p) => ({ id: p.id, name: p.full_name, sub: labelOf(p.role) })),
    canEdit: canWorkRepairs(staff.role), office,
    me: office ? null : (await workerFor(db, staff.full_name))?.id ?? staff.id,
  });
}

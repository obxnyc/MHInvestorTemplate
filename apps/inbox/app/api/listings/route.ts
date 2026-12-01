import { NextResponse } from "next/server";
import { supabaseServer, requireStaff } from "@/lib/supabase-server";
import { isDesk } from "@/lib/roles";
import { toE164 } from "@/lib/phone";
import { listingScript } from "@/lib/listing-script";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Listing alerts (076), for the office.
 *
 *   GET                       the listings, the last alert emails and how
 *                             each went, and the alert settings
 *   GET ?script=1             (admin) the Gmail script, key written in
 *   PATCH { id, status }      watching / pursuing / pass
 *   PUT { phones, alertsOn }  who is texted
 */

async function gate() {
  const me = await requireStaff();
  if (!me) return { err: NextResponse.json({ error: "not signed in" }, { status: 401 }) };
  if (!isDesk(me.role)) return { err: NextResponse.json({ error: "office and admin only" }, { status: 403 }) };
  return { me };
}

export async function GET(req: Request) {
  const g = await gate(); if (g.err) return g.err;
  const db = await supabaseServer();
  if (new URL(req.url).searchParams.get("script")) {
    if (g.me!.role !== "admin") return NextResponse.json({ error: "admins only" }, { status: 403 });
    const { data: key, error } = await db.rpc("listings_inbound_key");
    if (error || !key) return NextResponse.json({ error: error?.message ?? "no key yet: migration 076 has not been applied" }, { status: 500 });
    const base = process.env.PUBLIC_BASE_URL ?? "https://app.larabeehomesllc.com";
    return NextResponse.json({ script: listingScript(base, String(key)) });
  }
  const [l, e, s] = await Promise.all([
    db.from("listings").select("id, url, source, title, asset_class, price, units, acres, address, city, state, occupancy, summary, broker_name, broker_firm, matched_boxes, match_note, status, alerted_at, alert_detail, times_seen, first_seen, last_seen")
      .order("first_seen", { ascending: false }).limit(500),
    db.from("listing_emails").select("id, from_addr, subject, received_at, status, detail, listings, matched, created_at")
      .order("created_at", { ascending: false }).limit(25),
    db.from("acquisition_settings").select("alert_phones, alerts_on").maybeSingle(),
  ]);
  if (l.error) return NextResponse.json({
    error: /listings/.test(l.error.message) ? "Migration 076 has not been applied yet, so there is nowhere for listings to go." : l.error.message,
  }, { status: 500 });
  return NextResponse.json({
    listings: l.data, emails: e.data ?? [],
    phones: s.data?.alert_phones ?? [], alertsOn: s.data?.alerts_on !== false,
    textingReady: Boolean(process.env.TWILIO_MESSAGING_SERVICE_SID),
    admin: g.me!.role === "admin",
  });
}

export async function PATCH(req: Request) {
  const g = await gate(); if (g.err) return g.err;
  const b = await req.json().catch(() => ({})) as { id?: string; status?: string };
  if (!/^[0-9a-f-]{36}$/.test(String(b.id))) return NextResponse.json({ error: "which listing?" }, { status: 400 });
  if (!["new", "watching", "pursuing", "pass"].includes(String(b.status))) return NextResponse.json({ error: "unknown status" }, { status: 400 });
  const db = await supabaseServer();
  const { data, error } = await db.from("listings").update({ status: b.status, updated_by: g.me!.id })
    .eq("id", b.id!).select("id, status").single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ listing: data });
}

export async function PUT(req: Request) {
  const g = await gate(); if (g.err) return g.err;
  const b = await req.json().catch(() => ({})) as { phones?: string[]; alertsOn?: boolean };
  const raw = Array.isArray(b.phones) ? b.phones.map(String).map((p) => p.trim()).filter(Boolean) : [];
  const bad = raw.filter((p) => !toE164(p));
  if (bad.length) return NextResponse.json({ error: `Not a phone number: ${bad.join(", ")}` }, { status: 400 });
  const phones = [...new Set(raw.map((p) => toE164(p)!))].slice(0, 5);
  const db = await supabaseServer();
  const { data, error } = await db.from("acquisition_settings")
    .upsert({ id: true, alert_phones: phones, alerts_on: b.alertsOn !== false, updated_by: g.me!.id })
    .select("alert_phones, alerts_on").single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ phones: data.alert_phones, alertsOn: data.alerts_on });
}

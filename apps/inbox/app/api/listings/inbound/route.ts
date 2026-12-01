import { NextResponse } from "next/server";
import { createHash } from "node:crypto";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { requireStaff } from "@/lib/supabase-server";
import { isDesk } from "@/lib/roles";
import { sendSms } from "@/lib/notify";
import { toE164 } from "@/lib/phone";
import type { BuyBox } from "@/lib/buybox";
import { readAlert } from "@/lib/listing-reader";
import { alertText, emailText, matchBoxes, sourceOf } from "@/lib/listings";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * One saved-search alert email in, its listings out (076).
 *
 * Two callers:
 *   - the Gmail Apps Script, presenting the key the database generated
 *     (listings_key_ok) -- this is the always-on path
 *   - somebody in the office pasting an alert or a listing by hand
 *     ({ paste }), signed in -- for trying it, and for Facebook and
 *     Craigslist posts copied off a phone. Pasted ones are not texted:
 *     the person pasting already knows.
 *
 * The email is recorded BEFORE it is read, so a read that dies half way
 * leaves a row saying so. A failed read answers 502, so the script leaves
 * the email unmarked and offers it again on the next run; the same email
 * offered after a good read is answered "already" and nothing happens twice.
 *
 * Writes use the service role: the caller on the always-on path is a script,
 * not a person, and the tables refuse inserts from signed-in users anyway.
 */

type Body = {
  messageId?: string; from?: string; subject?: string; date?: string;
  html?: string; text?: string; paste?: string;
};

async function who(req: Request): Promise<"script" | "person" | null> {
  const auth = req.headers.get("authorization") ?? "";
  const key = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  if (key) {
    const { data } = await supabaseAdmin().rpc("listings_key_ok", { k: key });
    return data === true ? "script" : null;
  }
  const me = await requireStaff();
  return me && isDesk(me.role) ? "person" : null;
}

export async function POST(req: Request) {
  const caller = await who(req);
  if (!caller) return NextResponse.json({ error: "not allowed" }, { status: 401 });
  const b = await req.json().catch(() => ({})) as Body;
  const db = supabaseAdmin();

  const pasted = caller === "person" ? (b.paste ?? "").trim() : "";
  if (caller === "person" && !pasted) return NextResponse.json({ error: "Paste an alert email or a listing first." }, { status: 400 });
  const body = pasted || emailText(b.html, b.text);
  if (!body.trim()) return NextResponse.json({ error: "the email was empty" }, { status: 400 });
  const messageId = pasted
    ? `paste:${createHash("sha256").update(pasted).digest("hex").slice(0, 32)}`
    : String(b.messageId ?? "").slice(0, 300);
  if (!messageId) return NextResponse.json({ error: "no message id" }, { status: 400 });

  const { data: prior } = await db.from("listing_emails").select("id, status").eq("message_id", messageId).maybeSingle();
  if (prior && prior.status !== "failed") return NextResponse.json({ already: true, status: prior.status });

  const from = pasted ? "pasted by hand" : String(b.from ?? "").slice(0, 300);
  const subject = pasted ? pasted.split("\n")[0].slice(0, 200) : String(b.subject ?? "").slice(0, 500);
  const received = b.date && !Number.isNaN(Date.parse(b.date)) ? new Date(b.date).toISOString() : new Date().toISOString();

  const { data: boxes } = await db.from("buy_boxes").select("*").eq("active", true);
  const read = await readAlert({ from, subject, body }, (boxes ?? []) as BuyBox[]);

  const record = async (row: Record<string, unknown>) => {
    const { data, error } = await db.from("listing_emails").upsert(
      { message_id: messageId, from_addr: from, subject, received_at: received, ...row },
      { onConflict: "message_id" }).select("id").single();
    if (error) throw new Error(error.message);
    return data.id as string;
  };

  if (!read.ok) {
    await record({ status: read.refused ? "refused" : "failed", detail: read.detail, listings: 0, matched: 0 });
    // A refusal will refuse again; anything else is worth another try.
    return NextResponse.json({ error: read.detail }, { status: read.refused ? 200 : 502 });
  }
  if (!read.alert || !read.listings.length) {
    await record({ status: "none", detail: read.alert ? "an alert with no listings in it" : "not a listing alert", listings: 0, matched: 0 });
    return NextResponse.json({ listings: 0 });
  }

  const emailId = await record({ status: "read", detail: null, listings: read.listings.length, matched: 0 });
  const urls = read.listings.map((l) => l.url);
  const { data: have } = await db.from("listings").select("id, url, times_seen").in("url", urls);
  const known = new Map((have ?? []).map((h) => [h.url, h]));

  const { data: settings } = await db.from("acquisition_settings").select("alert_phones, alerts_on").maybeSingle();
  const phones = (settings?.alert_phones ?? []).map((p: string) => toE164(p)).filter(Boolean) as string[];
  const texting = caller === "script" && settings?.alerts_on !== false && phones.length > 0;

  let matched = 0, fresh = 0, texted = 0;
  const now = new Date().toISOString();
  for (const l of read.listings) {
    const source = sourceOf(l.url, from);
    const matches = matchBoxes(l, (boxes ?? []) as BuyBox[], (box) => l.in_areas.includes(box.id));
    if (matches.length) matched++;
    const old = known.get(l.url);
    if (old) {
      // Seen before: the first sighting stands; this one is counted.
      await db.from("listings").update({ times_seen: (old.times_seen ?? 1) + 1, last_seen: now }).eq("id", old.id);
      continue;
    }
    fresh++;
    const note = matches.map((m) => m.unknown.length ? `not given: ${m.unknown.join(", ")}` : "fits on every number given").join("; ") || null;
    const { data: row, error } = await db.from("listings").insert({
      url: l.url, source, title: l.title, asset_class: l.asset_class, price: l.price, units: l.units, acres: l.acres,
      address: l.address, city: l.city, state: l.state, occupancy: l.occupancy, summary: l.summary,
      broker_name: l.broker_name, broker_firm: l.broker_firm,
      matched_boxes: matches.map((m) => m.box.id), match_note: note, first_email: emailId,
    }).select("id").single();
    if (error) {
      // Two alerts racing with the same listing: the other one has it.
      if (/duplicate key/.test(error.message)) continue;
      return NextResponse.json({ error: error.message }, { status: 500 });
    }
    if (!texting || !matches.length) continue;

    // CLAIMED before sent: only the request that sets alerted_at texts it.
    const { data: claim } = await db.from("listings").update({ alerted_at: now })
      .eq("id", row.id).is("alerted_at", null).select("id").maybeSingle();
    if (!claim) continue;
    const msg = alertText({ ...l, source }, matches[0]);
    const results = await Promise.all(phones.map((p) => sendSms(p, msg)));
    const ok = results.filter(Boolean).length;
    texted += ok ? 1 : 0;
    await db.from("listings").update({ alert_detail: `texted ${ok} of ${phones.length}` }).eq("id", row.id);
  }
  await db.from("listing_emails").update({ matched }).eq("id", emailId);
  return NextResponse.json({
    listings: read.listings.length, new: fresh, matched, texted,
    note: caller === "person" ? "Pasted listings are kept but not texted." : undefined,
  });
}

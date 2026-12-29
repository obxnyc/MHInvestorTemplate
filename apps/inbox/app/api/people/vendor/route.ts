import { NextResponse } from "next/server";
import { requireStaff } from "@/lib/supabase-server";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { WORKERS } from "@/lib/workers";
import { toE164, isValidPhone } from "@/lib/twilio";

export const runtime = "nodejs";

/** Add or update a trade.
 *
 *  Keyed on the phone number, so a contractor who has already texted the line
 *  becomes a vendor rather than a second record for the same person. That is
 *  the whole reason the directory is built on contacts: the plumber you text
 *  and the plumber in the rolodex have to be the same row, or the notes end up
 *  on the one nobody opens. */
export async function POST(req: Request) {
  const me = await requireStaff();
  if (me?.role !== "admin" && me?.role !== "office") {
    return NextResponse.json({ error: "not allowed" }, { status: 403 });
  }

  const { id, fullName, company, phone, email, notes, preferred, trades, markets, employee } =
    await req.json();
  const name = String(fullName ?? "").trim();
  const typed = String(phone ?? "").trim();
  const e164 = typed ? toE164(typed) : "";
  if (!name) return NextResponse.json({ error: "A name is required." }, { status: 400 });
  if (typed && !isValidPhone(e164)) {
    return NextResponse.json({ error: "That doesn't look like a phone number." }, { status: 400 });
  }

  const db = supabaseAdmin();

  /* NO NUMBER YET IS ALLOWED. Refusing to save somebody without one is how
     the man who does all the heating work was never on file: the name was
     known, the number was in a phone in another room, and the ticket was
     closed with his name typed into the description. He can be put on a job
     and cannot be texted until a number is added.

     `contacts.phone` is not null and unique, so it holds a key that is
     plainly not a number, the way intake already does. */
  let known: string | null = null;
  /* Not said is left as it was: a screen that does not ask must not turn an
     employee back into somebody who sends invoices. */
  let party = employee === true ? "tech" : "vendor";
  if (id) {
    const { data } = await db.from("contacts").select("id, phone, party")
      .eq("id", String(id)).in("party", WORKERS).maybeSingle();
    if (!data) return NextResponse.json({ error: "They are not on file any more." }, { status: 404 });
    known = data.phone;
    if (typeof employee !== "boolean") party = data.party;
    if (e164 && e164 !== known) {
      const { data: taken } = await db.from("contacts").select("full_name")
        .eq("phone", e164).neq("id", String(id)).maybeSingle();
      if (taken) {
        return NextResponse.json({
          error: `${taken.full_name || "Somebody else"} already has that number.` }, { status: 409 });
      }
      const { error } = await db.from("contacts").update({ phone: e164 }).eq("id", String(id));
      if (error) return NextResponse.json({ error: error.message }, { status: 500 });
      known = e164;
    }
  } else if (!e164) {
    const { data: same } = await db.from("contacts").select("id")
      .in("party", WORKERS).ilike("full_name", name.replace(/[%_\\]/g, "\\$&")).limit(1);
    if (same?.length) {
      return NextResponse.json({ error: `${name} is already on file.` }, { status: 409 });
    }
  }

  const { data: contact, error } = await db.from("contacts")
    .upsert({
      phone: known ?? (e164 || `none:${crypto.randomUUID()}`),
      full_name: name,
      party,
      company: String(company ?? "").trim() || null,
      email: String(email ?? "").trim().toLowerCase() || null,
      notes: String(notes ?? "").trim() || null,
      preferred: Boolean(preferred),
    }, { onConflict: "phone" })
    .select("id").single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  // Replaced wholesale rather than merged: the form shows every trade and
  // market with the current ones ticked, so what comes back IS the answer.
  // Merging would make unticking impossible.
  const tradeIds: string[] = Array.isArray(trades) ? trades : [];
  const marketIds: string[] = Array.isArray(markets) ? markets : [];

  await db.from("vendor_trades").delete().eq("contact_id", contact.id);
  if (tradeIds.length) {
    await db.from("vendor_trades")
      .insert(tradeIds.map((t) => ({ contact_id: contact.id, trade_id: t })));
  }
  await db.from("vendor_markets").delete().eq("contact_id", contact.id);
  if (marketIds.length) {
    await db.from("vendor_markets")
      .insert(marketIds.map((m) => ({ contact_id: contact.id, market_id: m })));
  }

  return NextResponse.json({ ok: true, id: contact.id });
}

import { NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { requireStaff } from "@/lib/supabase-server";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { isDesk, canSeeOffice } from "@/lib/roles";
import { isTestTenant, newYork } from "@/lib/delinquency";
import {
  DEFAULT_POLICY, DEMAND_METHODS, OWES, REMINDERS, addDays, dollars, isReminder, livesThere, shortDay, whyNot, wordingProblem,
  type Policy, type Reminder,
} from "@/lib/collections";
import {
  draftsToday, isOpen, readSettings, returnsOnFile, sendDrafts, syncCollections, tenants, textContact, textable,
  type ReturnRow, type Tenant,
} from "@/lib/collections-sync";
import { checkReturns, enterOne } from "@/lib/returns-sync";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

type Row = Record<string, unknown>;
const no = (error: string, status = 400) => NextResponse.json({ error }, { status });

/** One tenant on the list. */
export type RentRow = Omit<Tenant, "contactId" | "evictionStatus" | "planWas"> & { quiet: string | null };
export type RentDesk = {
  today: string;
  rows: RentRow[];
  /** Everybody a returned payment could belong to, while one is unmatched. */
  people: { id: number; name: string; place: string | null }[];
  /** Returned payments nobody has been matched to. */
  unmatched: ReturnRow[];
  /** Moved out still owing: not worked from here, and said rather than left out. */
  past: { count: number; cents: number };
  pull: { at: string; ok: boolean; partial: boolean } | null;
  report: { at: string; problems: string[] } | null;
  noPhone: number;
  policy: Policy;
  settings: { sending: boolean; autoSend: boolean; sendHour: number; enabled: Reminder[]; wording: Record<string, string>; returnsMode: string; nsfFeeCents: number };
  canEdit: boolean;
  isAdmin: boolean;
};

export async function GET(req: Request) {
  const me = await requireStaff();
  if (!me || !canSeeOffice(me.role)) return no("not allowed", 403);
  const url = new URL(req.url), db = supabaseAdmin();
  try {
    if (url.searchParams.get("drafts") === "1") {
      const { drafts, skipped } = await draftsToday(db);
      return NextResponse.json({ drafts: drafts.map((d) => ({ key: d.key, rmTenantId: d.rmTenantId, name: d.name, kind: d.kind, body: d.body })), skipped });
    }
    const id = Number(url.searchParams.get("id"));
    if (url.searchParams.has("id")) return Number.isInteger(id) ? NextResponse.json(await story(db, id)) : no("which tenant?");

    const [all, returns, settings, pulls, reports] = await Promise.all([
      tenants(db), returnsOnFile(db), readSettings(db),
      db.from("collection_pulls").select("at, ok, partial").order("at", { ascending: false }).limit(1),
      db.from("return_reports").select("at, problems").order("at", { ascending: false }).limit(1),
    ]);
    const today = newYork(new Date()).day;
    const here = all.filter((t) => livesThere(t.status) && !isTestTenant(t.name));
    const lately = addDays(today, -35);
    const listed = all.filter((t) => t.returnedCents > 0 || (!isTestTenant(t.name) && (t.evictionOpen
      || (livesThere(t.status) && (t.balanceCents >= OWES || Boolean(t.plan) || (t.paidUpAt ?? "") >= lately)))));
    const gone = all.filter((t) => !livesThere(t.status) && t.balanceCents >= OWES && !listed.includes(t));
    const unmatched = returns.filter((x) => !x.rmTenantId && isOpen(x));
    const p = pulls.data?.[0] ?? null, r = reports.data?.[0] ?? null;
    const out: RentDesk = {
      today, policy: settings.policy, canEdit: isDesk(me.role), isAdmin: me.role === "admin",
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      rows: listed.map(({ contactId, evictionStatus, planWas, ...t }) => ({ ...t, quiet: whyNot(t) })),
      unmatched,
      people: unmatched.length ? all.map((t) => ({ id: t.rmTenantId, name: t.name, place: t.place })).sort((a, b) => a.name.localeCompare(b.name)) : [],
      past: { count: gone.length, cents: gone.reduce((s, t) => s + t.balanceCents, 0) },
      pull: p, report: r, noPhone: here.filter((t) => !t.phone).length,
      settings: {
        sending: settings.sending, autoSend: settings.autoSend, sendHour: settings.sendHour, enabled: [...settings.enabled],
        wording: settings.wording as Record<string, string>, returnsMode: settings.returnsMode, nsfFeeCents: settings.nsfFeeCents,
      },
    };
    return NextResponse.json(out);
  } catch (e) {
    console.error("collections read failed", e);
    return no(`The list could not be read: ${(e as Error).message}`, 500);
  }
}

/** One tenant's history: notes, steps, and every text and call with them. */
async function story(db: SupabaseClient, id: number) {
  const { data: contacts, error } = await db.from("contacts").select("id").eq("rm_tenant_id", id);
  if (error) throw new Error(error.message);
  const who = ((contacts ?? []) as Row[]).map((c) => String(c.id));
  const since = new Date(Date.now() - 120 * 86_400_000).toISOString();
  // Private conversations stay private, whatever they were about (072).
  const { data: convos } = who.length
    ? await db.from("conversations").select("id").in("contact_id", who).is("private_to", null).order("last_message_at", { ascending: false }) : { data: [] };
  const threads = ((convos ?? []) as Row[]).map((c) => String(c.id));
  const [events, messages, calls] = await Promise.all([
    db.from("collection_events").select("at, kind, body, staff:staff!collection_events_by_fkey(full_name)")
      .eq("rm_tenant_id", id).order("at", { ascending: false }).limit(200),
    threads.length ? db.from("messages").select("direction, body, body_en, created_at, staff:staff!messages_sent_by_fkey(full_name)")
      .in("conversation_id", threads).gte("created_at", since).order("created_at", { ascending: false }).limit(100) : { data: [], error: null },
    who.length ? db.from("calls").select("direction, missed, duration_seconds, created_at, summary, conversation_id")
      .in("contact_id", who).gte("created_at", since).order("created_at", { ascending: false }).limit(50) : { data: [], error: null },
  ]);
  const bad = events.error ?? messages.error ?? calls.error;
  if (bad) throw new Error(bad.message);
  const by = (r: Row) => (r.staff as { full_name?: string } | null)?.full_name ?? null;
  const said = ((messages.data ?? []) as Row[]).map((m) => ({
    at: String(m.created_at), kind: m.direction === "inbound" ? "heard" : "sent", body: String(m.body_en || m.body || ""), who: by(m),
  }));
  const texts = new Set(said.map((m) => m.body.trim()));
  const items = [
    ...said,
    // Our own reminder is both an event and a message. Show the message.
    ...((events.data ?? []) as Row[]).map((e) => ({ at: String(e.at), kind: String(e.kind), body: String(e.body), who: by(e) }))
      .filter((e) => !(e.kind === "text" && texts.has(e.body.replace(/^Texted(?: automatically)?: “|”$/g, "").trim()))),
    ...((calls.data ?? []) as Row[]).filter((c) => !c.conversation_id || threads.includes(String(c.conversation_id))).map((c) => ({
      at: String(c.created_at), kind: "call", who: null,
      body: [c.direction === "inbound" ? (c.missed ? "Missed call from them" : "They called") : "We called", c.summary].filter(Boolean).join(". "),
    })),
  ].filter((i) => i.body.trim()).sort((a, b) => b.at.localeCompare(a.at)).slice(0, 150);
  return { items, thread: threads[0] ?? null };
}

const cents = (v: unknown): number | null => {
  const s = String(v ?? "").replace(/[$,\s]/g, "");
  const n = Number(s);
  return s && Number.isFinite(n) && n >= 0 && n < 1_000_000 ? Math.round(n * 100) : null;
};
const isDay = (v: unknown): v is string =>
  typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v))
  && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v;

/** Everything that changes the record, each by name. Who did it comes from the
 *  session and never from the request. */
export async function POST(req: Request) {
  const me = await requireStaff();
  if (!me || !isDesk(me.role)) return no("not allowed", 403);
  const body = await req.json().catch(() => ({})) as Row;
  const db = supabaseAdmin();
  try { return await act(db, me, body); } catch (e) {
    console.error("collections action failed", { action: body.action, e });
    return no(`Nothing was saved: ${(e as Error).message}`, 500);
  }
}

async function act(db: SupabaseClient, me: { id: string; role: string }, body: Row) {
  const action = String(body.action ?? ""), today = newYork(new Date()).day, admin = me.role === "admin";
  const id = Number(body.id);
  const done = (said: string, more: Row = {}) => NextResponse.json({ ok: true, said, ...more });
  const must = (r: { error: { message: string } | null }) => { if (r.error) throw new Error(r.error.message); };
  const log = async (kind: string, words: string, tenant = id) =>
    must(await db.from("collection_events").insert({ rm_tenant_id: tenant, kind, by: me.id, body: words.slice(0, 4000) }));

  switch (action) {
    case "refresh": {
      const r = await syncCollections(db, 38);
      if (!r.ok) return no(`Rent Manager could not be read. ${r.error}`, 502);
      const c = await checkReturns(db, (await readSettings(db)).nsfFeeCents, 12);
      return done(r.partial ? "Rent Manager was slow, so only some balances were updated. Press again to finish." : `Balances updated from Rent Manager.${c.error ? ` ${c.error}` : ""}`);
    }
    case "send-reminders": {
      const keys = new Set(Array.isArray(body.keys) ? (body.keys as unknown[]).map(String) : []);
      if (!keys.size) return no("Select the texts to send.");
      // Rebuilt here: the words that go out are the server's, never the browser's.
      const r = await sendDrafts(db, (await draftsToday(db)).drafts.filter((d) => keys.has(d.key)), me.id);
      if (r.stopped) return no(r.stopped, 409);
      return done(`${r.sent} sent.${r.failed.length ? ` Not sent: ${r.failed.map((f) => `${f.name} (${f.why})`).join(", ")}` : ""}`);
    }
    case "settings": return settings(db, me.id, admin, body, done);
    case "return-tenant": {
      if (!Number.isInteger(id)) return no("Choose the tenant.");
      const [t] = await tenants(db, [id]);
      if (!t) return no("That tenant is not in Rent Manager's list.", 404);
      const { data: r } = await db.from("payment_returns").select("txn, cents, paid_on, account, entry_at").eq("txn", String(body.txn ?? "")).maybeSingle();
      if (!r) return no("That returned payment is not on file.", 404);
      if (r.entry_at) return no("That one has already been sent to Rent Manager.", 409);
      must(await db.from("payment_returns").update({ rm_tenant_id: id, matched_by: me.id, books: "unchecked", books_why: null, rm_payment_id: null }).eq("txn", r.txn));
      await log("payment", `Returned payment of ${dollars(Number(r.cents))} from ${shortDay(String(r.paid_on))} matched to this tenant.`);
      await checkReturns(db, (await readSettings(db)).nsfFeeCents, 20, String(r.txn));
      return done(`Matched to ${t.name}.`);
    }
    case "return-settle": {
      const how = String(body.how ?? "").trim();
      if (how.length < 3) return no("Say how it was dealt with.");
      const { data: r } = await db.from("payment_returns").select("txn, cents, rm_tenant_id, settled_at").eq("txn", String(body.txn ?? "")).maybeSingle();
      if (!r) return no("That returned payment is not on file.", 404);
      if (r.settled_at) return no("That one is already dealt with.", 409);
      must(await db.from("payment_returns").update({ settled_at: new Date().toISOString(), settled_by: me.id, settled_how: how.slice(0, 500) }).eq("txn", r.txn));
      if (r.rm_tenant_id) await log("payment", `Returned payment of ${dollars(Number(r.cents))} dealt with: ${how}`, Number(r.rm_tenant_id));
      return done("Marked as dealt with.");
    }
    case "return-enter": {
      const s = await readSettings(db);
      if (s.returnsMode === "off") return no("Entering returned payments in Rent Manager is switched off.", 409);
      const o = await enterOne(db, String(body.txn ?? ""), s.nsfFeeCents, me.id);
      return o.state === "entered" ? done(o.say) : no(o.say, 409);
    }
  }

  // Everything from here is about one tenant.
  if (!Number.isInteger(id)) return no("which tenant?");
  const [t] = await tenants(db, [id]);
  if (!t) return no("That tenant is not on the list.", 404);

  switch (action) {
    case "note": {
      const words = String(body.body ?? "").trim();
      if (!words) return no("Write the note first.");
      await log("note", words);
      return done("Note saved.");
    }
    case "plan": {
      const list = (Array.isArray(body.payments) ? body.payments as Row[] : []).map((p) => ({ cents: cents(p.amount), dueOn: p.dueOn }));
      if (!list.length || list.length > 24) return no("Add at least one payment.");
      if (list.some((p) => !p.cents || !isDay(p.dueOn))) return no("Every payment needs an amount and a date.");
      if (list.some((p) => String(p.dueOn) < today)) return no("A payment date has already passed.");
      if (list.some((p) => String(p.dueOn) > addDays(today, 366))) return no("A payment date is more than a year away.");
      if (new Set(list.map((p) => p.dueOn)).size !== list.length) return no("Two payments are on the same day. Add them together.");
      const pays = (list as { cents: number; dueOn: string }[]).sort((a, b) => a.dueOn.localeCompare(b.dueOn));
      if (t.planId) must(await db.from("collection_plans").update({ ended_at: new Date().toISOString(), ended_by: me.id }).eq("id", t.planId));
      const made = await db.from("collection_plans").insert({
        rm_tenant_id: id, made_by: me.id, balance_at_cents: t.balanceCents, note: String(body.note ?? "").trim() || null,
        message_id: typeof body.messageId === "string" && body.messageId ? body.messageId : null,
      }).select("id").single();
      must(made);
      const { error } = await db.from("collection_promises").insert(pays.map((p) => ({
        plan_id: made.data!.id, rm_tenant_id: id, amount_cents: p.cents, due_on: p.dueOn, made_by: me.id, balance_at_cents: t.balanceCents,
      })));
      if (error) {
        // A plan with no payments on it reads as paid. Better none at all.
        await db.from("collection_plans").delete().eq("id", made.data!.id);
        throw new Error(error.message);
      }
      await log("promise", `${pays.length > 1 ? "Payment plan" : "Agreed payment"}: ${pays.map((p) => `${dollars(p.cents)} on ${shortDay(p.dueOn)}`).join(", ")}.`);
      return done(pays.length > 1 ? "Payment plan saved." : "Agreed payment saved.");
    }
    case "end-plan": {
      if (!t.planId) return no("There is no plan to end.");
      const why = String(body.why ?? "").trim();
      must(await db.from("collection_plans").update({ ended_at: new Date().toISOString(), ended_by: me.id }).eq("id", t.planId));
      await log("promise", `Payment plan ended${why ? `: ${why}` : "."}`);
      return done("Plan ended.");
    }
    case "demand": {
      const amount = cents(body.amount), words = String(body.body ?? "").trim(), method = String(body.method ?? "");
      if (!isDay(body.servedOn)) return no("Which day was it given?");
      if (String(body.servedOn) > today) return no("A demand cannot be recorded before it is given.");
      if (String(body.servedOn) < addDays(today, -60)) return no("That is more than 60 days ago. Give a new demand.");
      if (!(method in DEMAND_METHODS)) return no("How was it given?");
      if (!amount) return no("How much does it demand?");
      if (words.length < 40) return no("Keep the wording of the demand on file.");
      must(await db.from("rent_demands").insert({ rm_tenant_id: id, served_on: body.servedOn, method, amount_cents: amount, body: words.slice(0, 8000), served_by: me.id }));
      await log("stage", `Demand for ${dollars(amount)}. ${DEMAND_METHODS[method]} on ${shortDay(String(body.servedOn))}.`);
      return done("Demand recorded.");
    }
    case "void-demand": {
      if (!t.demand) return no("There is no demand on file.");
      must(await db.from("rent_demands").update({ voided_at: new Date().toISOString(), voided_by: me.id }).eq("id", t.demand.id).is("voided_at", null));
      await log("stage", `The demand of ${shortDay(t.demand.servedOn)} was recorded by mistake and no longer counts.`);
      return done("That demand no longer counts.");
    }
    case "texts": {
      const off = body.off === true;
      must(await db.from("collection_accounts").update({ texts_off: off }).eq("rm_tenant_id", id));
      await log("system", off ? "Rent texts turned off for this tenant." : "Rent texts turned back on for this tenant.");
      return done(off ? "Rent texts are off for this tenant." : "Rent texts are on for this tenant.");
    }
    case "text": {
      const words = String(body.body ?? "").trim();
      if (!words) return no("Write the text first.");
      if (!(await readSettings(db)).sending) return no("Rent texts are switched off.", 409);
      const why = whyNot(t);
      if (why) return no(`Not sent: ${why}.`, 409);
      if (!textable(newYork(new Date()).hour)) return no("Texts go between 8am and 7pm.", 409);
      const r = await textContact(db, t.contactId!, words.slice(0, 1000), me.id);
      return r.ok ? done("Sent.") : no(r.error ?? "Not sent.", 502);
    }
  }
  return no(`unknown action: ${action}`);
}

async function settings(db: SupabaseClient, by: string, admin: boolean, body: Row, done: (s: string) => NextResponse) {
  if (!admin) return no("Only an admin changes these settings.", 403);
  const cur = await readSettings(db);
  const patch: Row = { updated_by: by, updated_at: new Date().toISOString() };
  if (body.policy !== undefined) {
    const policy: Policy = { ...cur.policy };
    for (const [k, v] of Object.entries(body.policy as Row)) {
      if (!(k in DEFAULT_POLICY)) continue;
      const n = Number(v);
      if (v === "" || !Number.isInteger(n) || n < 1 || n > 60) return no("Use whole numbers of days, from 1 to 60.");
      policy[k as keyof Policy] = n;
    }
    if (policy.lateAfterDay < policy.dueDay || policy.lateAfterDay > 27) return no("Rent has to be late on or after the day it is due, and before the 28th.");
    if (policy.lateAfterDay - policy.dueDay < 4) return no("North Carolina allows a late fee only once rent is five days late.");
    if (policy.demandDays < 10) return no("North Carolina's demand gives at least ten days.");
    patch.policy = policy;
  }
  if (body.enabled !== undefined) patch.enabled = REMINDERS.filter((r) => Array.isArray(body.enabled) && (body.enabled as unknown[]).includes(r));
  if (body.wording !== undefined) {
    const next: Record<string, string> = {};
    for (const [k, v] of Object.entries(body.wording as Row)) {
      if (!isReminder(k)) continue;
      const words = String(v ?? "").trim(), wrong = wordingProblem(k, words);
      if (wrong) return no(wrong);
      next[k] = words;
    }
    patch.wording = { ...cur.wording, ...next };
  }
  if (body.sendHour !== undefined) {
    const h = Number(body.sendHour);
    if (!Number.isInteger(h) || !textable(h)) return no("Texts go between 8am and 7pm.");
    patch.send_hour = h;
  }
  if (body.autoSend !== undefined) patch.auto_send = body.autoSend === true;
  if (body.sending !== undefined) Object.assign(patch, { sending: body.sending === true, sending_by: by, sending_at: new Date().toISOString() });
  if (body.returnsMode !== undefined) {
    if (!["off", "press", "auto"].includes(String(body.returnsMode))) return no("Choose off, by hand or automatic.");
    patch.returns_mode = body.returnsMode;
  }
  if (body.nsfFee !== undefined) {
    const fee = cents(body.nsfFee);
    if (fee === null || fee > 3500) return no("North Carolina allows an NSF fee of up to $35.");
    patch.nsf_fee_cents = fee;
  }
  const { error } = await db.from("collection_settings").update(patch).eq("id", true);
  if (error) throw new Error(error.message);
  return done("Settings saved.");
}

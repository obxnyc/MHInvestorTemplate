/**
 * Late rent: reading Rent Manager into the record, and texting.
 *
 * The rules are in `collections.ts` and are pure. This file is the part that
 * touches the world: Rent Manager, the database and the shared line.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { readRoster } from "./delinquency-pull";
import { isTestTenant, newYork, num, pick, readCharge, readName, readOwed } from "./delinquency";
import { openCases } from "./eviction-link";
import { sendSms } from "./notify";
import { canSmsFromLine } from "./phone";
import {
  DEFAULT_POLICY, OWES, addDays, dollars, isReminder, judgePlan, lateOf, liveDemand, livesThere, nextStep, optWords,
  readPromise, remindersDue, shortDay,
  type Charge, type Demand, type Draft, type Person, type Plan, type PlanState, type Policy, type Reading,
  type Reminder, type Returned, type Skipped, type Step,
} from "./collections";

type Db = SupabaseClient;
type Row = Record<string, unknown>;

/** A failed read is said. An empty answer would read as "nobody owes". */
async function rows(q: PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<Row[]> {
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  return (data ?? []) as Row[];
}

/* ------------------------------------------------------------------ settings */

export type Settings = {
  policy: Policy;
  enabled: Set<Reminder>;
  wording: Partial<Record<Reminder, string>>;
  /** Off: no rent text leaves, whoever presses. */
  sending: boolean;
  autoSend: boolean;
  sendHour: number;
  /** Whether returned payments may be entered in Rent Manager. */
  returnsMode: "off" | "press" | "auto";
  nsfFeeCents: number;
};

export async function readSettings(db: Db): Promise<Settings> {
  const [d] = await rows(db.from("collection_settings")
    .select("policy, enabled, auto_send, send_hour, sending, wording, returns_mode, nsf_fee_cents").eq("id", true));
  const raw = (d?.policy ?? {}) as Partial<Policy>;
  const policy: Policy = { ...DEFAULT_POLICY };
  for (const k of Object.keys(DEFAULT_POLICY) as (keyof Policy)[]) {
    const n = Number(raw[k]);
    if (raw[k] !== undefined && Number.isFinite(n) && n >= 0) policy[k] = n;
  }
  const mode = d?.returns_mode;
  return {
    policy, enabled: new Set(((d?.enabled ?? []) as unknown[]).filter(isReminder)),
    wording: (d?.wording ?? {}) as Settings["wording"],
    sending: d?.sending === true, autoSend: d?.auto_send === true, sendHour: Number(d?.send_hour ?? 9),
    returnsMode: mode === "press" || mode === "auto" ? mode : "off",
    nsfFeeCents: Number(d?.nsf_fee_cents ?? 3500),
  };
}

/* ------------------------------------------------------------------ the read */

export type SyncResult = { ok: boolean; error: string | null; tenants: number; owing: number; partial: boolean };

/**
 * Read every balance from Rent Manager and bring the record up to date.
 *
 * A PARTIAL READ ZEROES NOBODY. Somebody not read this time keeps the balance
 * and the time they were last read, and a stale time is what stops a text.
 */
export async function syncCollections(db: Db, seconds = 35): Promise<SyncResult> {
  const today = newYork(new Date()).day;
  const { policy } = await readSettings(db);
  const got = await readRoster(seconds);
  const lost = async (error: string, tenants = 0): Promise<SyncResult> => {
    await db.from("collection_pulls").insert({ ok: false, tenants, detail: error });
    return { ok: false, error, tenants, owing: 0, partial: false };
  };
  if (!got.ok) return lost(got.error);

  const readAs = { ...got.readAs };
  const seen: { id: number; name: string; status: string | null; cents: number; upcoming: number; charges: Charge[]; oldest: string | null }[] = [];
  for (const t of got.rows) {
    const id = num(pick(t, ["TenantID", "TenantId", "ID"], readAs, "tenantId"));
    // Due today counts as due; `readOwed` leaves out anything on or after its day.
    const o = readOwed(t, readAs, addDays(today, 1));
    if (id === null || !o) continue; // said nothing about money: not "paid up"
    const status = pick(t, ["Status", "TenantStatus"], readAs, "status");
    const open = t.OpenReceivables ?? t.openReceivables ?? t.OpenCharges;
    const charges = (Array.isArray(open) ? open : []).flatMap((raw): Charge[] => {
      const c = raw && typeof raw === "object" ? readCharge(raw as Row, readAs) : null;
      return c && c.open > 0.004 && !(c.date && c.date > today) ? [{ due: c.date, cents: Math.round(c.open * 100) }] : [];
    });
    const cents = Math.max(0, Math.round(o.balance * 100));
    seen.push({
      id, cents, upcoming: Math.max(0, Math.round(o.notYetDue * 100)), oldest: o.oldest,
      name: readName(String(pick(t, ["Name", "LastNameFirstName", "TenantDisplayID"], readAs, "name") ?? "")) ?? `Tenant ${id}`,
      status: typeof status === "string" ? status : null,
      charges: charges.length || !cents ? charges : [{ due: null, cents }],
    });
  }

  /* Who they are on this side. Several contacts can share a tenancy; one the
     shared line can text is preferred. */
  const ids = seen.map((s) => s.id);
  const contact = new Map<number, { id: string; unit: string | null; place: string | null; textable: boolean }>();
  const before = new Map<number, Row>();
  try {
    for (let i = 0; i < ids.length; i += 200) {
      const some = ids.slice(i, i + 200);
      for (const c of await rows(db.from("contacts").select("id, phone, rm_tenant_id, unit_id, units(label, properties(name))").in("rm_tenant_id", some))) {
        const textable = typeof c.phone === "string" && canSmsFromLine(c.phone);
        const had = contact.get(Number(c.rm_tenant_id));
        if (had && (had.textable || !textable)) continue;
        const u = c.units as { label: string | null; properties: { name: string | null } | null } | null;
        const prop = u?.properties?.name ?? null;
        contact.set(Number(c.rm_tenant_id), {
          id: String(c.id), unit: (c.unit_id as string | null) ?? null, textable,
          place: !u ? null : !prop ? u.label : !u.label || u.label === prop ? prop : `${prop} · ${u.label}`,
        });
      }
      for (const r of await rows(db.from("collection_accounts").select("rm_tenant_id, balance_cents, paid_up_at").in("rm_tenant_id", some))) {
        before.set(Number(r.rm_tenant_id), r);
      }
    }
  } catch (e) { return lost(`reading the record: ${(e as Error).message}`, seen.length); }

  const now = new Date().toISOString();
  const upserts = seen.map((s) => {
    const c = contact.get(s.id), had = before.get(s.id);
    const cleared = had && Number(had.balance_cents) >= OWES && s.cents < OWES;
    return {
      rm_tenant_id: s.id, name: s.name, rm_status: s.status, balance_cents: s.cents, upcoming_cents: s.upcoming,
      late_cents: lateOf(s.charges, today, policy).cents, charges: s.charges, oldest_charge: s.oldest,
      contact_id: c?.id ?? null, unit_id: c?.unit ?? null, place: c?.place ?? null, read_at: now, updated_at: now,
      paid_up_at: s.cents >= OWES ? null : cleared ? now : (had?.paid_up_at ?? null),
    };
  });
  const readings = seen.filter((s) => {
    const had = before.get(s.id);
    return had ? Number(had.balance_cents) !== s.cents : s.cents > 0;
  }).map((s) => ({ rm_tenant_id: s.id, at: now, cents: s.cents }));
  for (let i = 0; i < upserts.length; i += 200) {
    const { error } = await db.from("collection_accounts").upsert(upserts.slice(i, i + 200), { onConflict: "rm_tenant_id" });
    if (error) return lost(`writing balances: ${error.message}`, seen.length);
  }
  if (readings.length) {
    const { error } = await db.from("collection_readings").insert(readings);
    if (error) return lost(`writing payments: ${error.message}`, seen.length);
  }

  await tellPlans(db);
  const owing = seen.filter((s) => s.cents >= OWES).length;
  await db.from("collection_pulls").insert({
    ok: true, tenants: seen.length, owing, partial: got.partial, detail: `via ${got.using}; read as ${JSON.stringify(readAs)}`,
  });
  return { ok: true, error: null, tenants: seen.length, owing, partial: got.partial };
}

/** Write it in the history the first time a plan is seen to be missed, back on
 *  track, or paid. */
async function tellPlans(db: Db) {
  const all = await tenants(db);
  for (const t of all) {
    if (!t.plan || !t.planId || t.plan.state === t.planWas) continue;
    const { data } = await db.from("collection_plans")
      .update({ state: t.plan.state, ...(t.plan.state === "done" ? { ended_at: new Date().toISOString() } : {}) })
      .eq("id", t.planId).is("ended_at", null).select("id");
    if (!data?.length) continue;
    await db.from("collection_events").insert({
      rm_tenant_id: t.rmTenantId, kind: "promise",
      body: t.plan.state === "done" ? "The payment plan is paid."
        : t.plan.state === "on_track" ? "The payment plan is back on track."
          : `Missed payment: ${dollars(t.plan.next!.amountCents - t.plan.next!.paidCents)} was due ${shortDay(t.plan.next!.dueOn)}.`,
    });
  }
}

/* ------------------------------------------------------------------ everybody, as they stand */

export type ReturnRow = Returned & {
  txn: string; resident: string; property: string | null; code: string | null; reason: string; bank: string | null;
  rmTenantId: number | null; books: "unchecked" | "standing" | "reversed" | "unsure"; booksWhy: string | null;
  feeCents: number | null; enteredAt: string | null; doneAt: string | null; problem: string | null; settled: string | null;
  checkedAt: string | null;
};

export type Tenant = Person & {
  contactId: string | null;
  place: string | null;
  readAt: string | null;
  paidUpAt: string | null;
  charges: Charge[];
  demand: Demand | null;
  planId: string | null;
  planWas: string | null;
  planSize: number;
  /** Something they wrote that reads like a day and an amount. */
  offer: { cents: number; dueOn: string; from: string; messageId: string } | null;
  returned: ReturnRow[];
  evictionStatus: string | null;
  step: Step;
};

const iso = (v: unknown) => { const t = Date.parse(String(v)); return Number.isNaN(t) ? new Date().toISOString() : new Date(t).toISOString(); };
const RETURNS = "txn, paid_on, resident, property, reason, code, cents, bank, rm_tenant_id, books, books_why, reversed_on, fee_cents, entry_at, entry_done_at, entry_problem, settled_at, settled_how, checked_at";

export const toReturn = (r: Row): ReturnRow => ({
  txn: String(r.txn), cents: Number(r.cents), paidOn: String(r.paid_on), reversedOn: (r.reversed_on as string | null) ?? null,
  resident: String(r.resident), property: (r.property as string | null) ?? null, code: (r.code as string | null) ?? null,
  reason: String(r.reason), bank: (r.bank as string | null) ?? null, rmTenantId: r.rm_tenant_id ? Number(r.rm_tenant_id) : null,
  books: r.books as ReturnRow["books"], booksWhy: (r.books_why as string | null) ?? null,
  feeCents: r.fee_cents === null || r.fee_cents === undefined ? null : Number(r.fee_cents),
  enteredAt: (r.entry_at as string | null) ?? null, doneAt: (r.entry_done_at as string | null) ?? null,
  problem: (r.entry_problem as string | null) ?? null, settled: r.settled_at ? String(r.settled_how ?? "Dealt with") : null,
  checkedAt: (r.checked_at as string | null) ?? null,
});
/** Still to be dealt with: not reversed, and nobody has said it is handled. */
export const isOpen = (r: ReturnRow) => !r.settled && r.books !== "reversed";

export async function returnsOnFile(db: Db): Promise<ReturnRow[]> {
  return (await rows(db.from("payment_returns").select(RETURNS)
    .gte("paid_on", addDays(newYork(new Date()).day, -200)).order("paid_on", { ascending: false }).limit(900))).map(toReturn);
}

/**
 * Every tenant with everything the rules need, or only the ones asked for.
 * The screen, the thread, the texts and the eviction screen all read this, so
 * they cannot disagree about where somebody stands.
 */
export async function tenants(db: Db, only?: number[]): Promise<Tenant[]> {
  const now = new Date(), today = newYork(now).day;
  const ago = (days: number) => new Date(now.getTime() - days * 86_400_000).toISOString();
  const { policy } = await readSettings(db);
  let aq = db.from("collection_accounts")
    .select("rm_tenant_id, name, rm_status, contact_id, place, balance_cents, upcoming_cents, charges, read_at, texts_off, paid_up_at, contacts(phone)");
  if (only) aq = aq.in("rm_tenant_id", only);
  const accounts = await rows(aq.limit(1000));
  if (!accounts.length) return [];
  const ids = accounts.map((a) => Number(a.rm_tenant_id));
  const mine = new Set(ids);

  const [plans, demands, texts, outs, returns, heard, cases] = await Promise.all([
    rows(db.from("collection_plans").select("id, rm_tenant_id, made_at, balance_at_cents, state").is("ended_at", null)),
    rows(db.from("rent_demands").select("id, rm_tenant_id, served_on, method, amount_cents, body, who:staff!rent_demands_served_by_fkey(full_name)")
      .is("voided_at", null).gte("served_on", addDays(today, -400))),
    rows(db.from("collection_texts").select("rm_tenant_id, claimed_at, status").gte("claimed_at", ago(40)).neq("status", "failed").limit(1000)),
    rows(db.from("text_optouts").select("phone")),
    returnsOnFile(db),
    rows(db.from("messages").select("id, body, body_en, created_at, conversations!inner(contact_id, private_to)")
      .eq("direction", "inbound").gte("created_at", ago(10)).order("created_at", { ascending: false }).limit(1000)),
    openCases(ids),
  ]);
  const planIds = plans.filter((p) => mine.has(Number(p.rm_tenant_id))).map((p) => String(p.id));
  const parts = planIds.length
    ? await rows(db.from("collection_promises").select("id, plan_id, amount_cents, due_on").in("plan_id", planIds)) : [];
  const readings = await readingsFor(db, plans.map((p) => Number(p.rm_tenant_id)).filter((id) => mine.has(id)));

  const optedOut = new Set(outs.map((o) => String(o.phone)));
  const lastText = new Map<number, string>();
  for (const t of texts) {
    const id = Number(t.rm_tenant_id), on = newYork(new Date(String(t.claimed_at))).day;
    if (on > (lastText.get(id) ?? "")) lastText.set(id, on);
  }
  const lastHeard = new Map<string, Row>();
  for (const m of heard) {
    const c = (m.conversations as { contact_id?: string } | null)?.contact_id;
    if (c && !lastHeard.has(c)) lastHeard.set(c, m);
  }

  return accounts.map((a): Tenant => {
    const id = Number(a.rm_tenant_id), contactId = (a.contact_id as string | null) ?? null;
    const raw = (a.contacts as { phone: string | null } | null)?.phone ?? null;
    const phone = raw && canSmsFromLine(raw) ? raw : null;
    const charges = (Array.isArray(a.charges) ? a.charges : []) as Charge[];
    const late = lateOf(charges, today, policy);
    const back = returns.filter((r) => r.rmTenantId === id);
    const owedBack = back.filter((r) => isOpen(r) && r.books === "standing").reduce((s, r) => s + r.cents, 0);
    const balance = Number(a.balance_cents);

    const row = plans.find((p) => Number(p.rm_tenant_id) === id);
    const plan: Plan | null = row ? {
      id: String(row.id), madeAt: iso(row.made_at), balanceAtCents: Number(row.balance_at_cents),
      instalments: parts.filter((x) => x.plan_id === row.id)
        .map((x) => ({ id: String(x.id), amountCents: Number(x.amount_cents), dueOn: String(x.due_on) })),
    } : null;
    const stand: PlanState | null = plan
      ? judgePlan(plan, readings.get(id) ?? [], balance, today, back.filter((r) => r.books === "reversed" || (r.books === "standing" && isOpen(r)))) : null;

    const theirs = demands.filter((d) => Number(d.rm_tenant_id) === id).map((d): Demand => ({
      id: String(d.id), servedOn: String(d.served_on), method: String(d.method), amountCents: Number(d.amount_cents),
      body: String(d.body), by: (d.who as { full_name?: string } | null)?.full_name ?? null,
    }));
    const demand = liveDemand(theirs, late.since);
    const said = contactId ? lastHeard.get(contactId) : undefined;
    // A private conversation is not quoted on a screen the whole office reads.
    const aside = Boolean((said?.conversations as { private_to?: unknown } | null | undefined)?.private_to);
    const words = said && !aside ? String(said.body_en || said.body || "") : "";
    const offer = said && (!plan || iso(said.created_at) > plan.madeAt)
      ? readPromise(words, newYork(new Date(iso(said.created_at))).day) : null;
    const fresh = !!a.read_at && now.getTime() - Date.parse(String(a.read_at)) < 2 * 3_600_000;
    const open = cases.get(id) ?? null;

    const t = {
      rmTenantId: id, name: String(a.name), phone, status: (a.rm_status as string | null) ?? null,
      balanceCents: balance, upcomingCents: Number(a.upcoming_cents ?? 0), lateCents: late.cents, lateSince: late.since,
      plan: stand, fresh, optedOut: Boolean(raw && optedOut.has(raw)), held: a.texts_off === true,
      evictionOpen: Boolean(open), returnedCents: owedBack, heardAt: said ? iso(said.created_at) : null, lastTextOn: lastText.get(id) ?? null,
      contactId, place: (a.place as string | null) ?? null, readAt: (a.read_at as string | null) ?? null,
      paidUpAt: (a.paid_up_at as string | null) ?? null, charges, demand,
      planId: plan?.id ?? null, planWas: row ? String(row.state) : null, planSize: plan?.instalments.length ?? 0,
      offer: offer && offer.dueOn >= today && !optWords(words) ? { ...offer, messageId: String(said!.id) } : null,
      returned: back, evictionStatus: open?.status ?? null,
    };
    return { ...t, step: nextStep({ ...t, offered: Boolean(t.offer) }, today, policy) };
  });
}

export async function readingsFor(db: Db, ids: number[]): Promise<Map<number, Reading[]>> {
  const out = new Map<number, Reading[]>();
  for (let i = 0; i < ids.length; i += 25) {
    for (const r of await rows(db.from("collection_readings").select("rm_tenant_id, at, cents")
      .in("rm_tenant_id", ids.slice(i, i + 25)).gte("at", new Date(Date.now() - 200 * 86_400_000).toISOString())
      .order("at", { ascending: true }).limit(1000))) {
      const list = out.get(Number(r.rm_tenant_id)) ?? [];
      list.push({ at: iso(r.at), cents: Number(r.cents) });
      out.set(Number(r.rm_tenant_id), list);
    }
  }
  return out;
}

/* ------------------------------------------------------------------ texting */

/**
 * Text a tenant from the shared line, INTO their conversation, so the reply
 * lands beside everything else they have said and whoever answers can see what
 * was sent. Never a side channel.
 */
export async function textContact(
  db: Db, contactId: string, body: string, staffId: string | null,
): Promise<{ ok: boolean; messageId: string | null; error: string | null }> {
  const { data: who } = await db.from("contacts").select("id, phone").eq("id", contactId).maybeSingle();
  if (!who?.phone || !canSmsFromLine(who.phone)) {
    return { ok: false, messageId: null, error: "There is no mobile number the shared line can text." };
  }
  let { data: convo } = await db.from("conversations")
    .select("id").eq("contact_id", contactId).neq("status", "closed")
    .order("last_message_at", { ascending: false, nullsFirst: false }).limit(1).maybeSingle();
  if (!convo) {
    const { data, error } = await db.from("conversations").insert({
      contact_id: contactId, category: "collections", source: "sms", subject: "Rent", assigned_to: staffId,
      claimed_at: staffId ? new Date().toISOString() : null,
    }).select("id").single();
    if (error) return { ok: false, messageId: null, error: error.message };
    convo = data;
  }
  const sid = await sendSms(who.phone, body);
  const { data: msg, error } = await db.from("messages").insert({
    conversation_id: convo!.id, direction: "outbound", channel: "sms", body,
    twilio_sid: sid, status: sid ? "queued" : "failed", sent_by: staffId,
  }).select("id").single();
  await db.from("conversations").update({
    last_message_at: new Date().toISOString(), last_message_preview: body.slice(0, 160),
  }).eq("id", convo!.id);
  if (!sid) return { ok: false, messageId: msg?.id ?? null, error: "The carrier did not take it." };
  return { ok: true, messageId: msg?.id ?? null, error: error ? "Sent, but not written to the conversation." : null };
}

export type Ready = Draft & { contactId: string | null };

/** The texts due today that have not gone, and who was left out and why. */
export async function draftsToday(db: Db, settings?: Settings): Promise<{ day: string; drafts: Ready[]; skipped: Skipped[] }> {
  const s = settings ?? await readSettings(db);
  const day = newYork(new Date()).day;
  const people = (await tenants(db)).filter((t) => livesThere(t.status) && !isTestTenant(t.name));
  const sent = new Set((await rows(db.from("collection_texts").select("key")
    .gte("claimed_at", new Date(Date.now() - 45 * 86_400_000).toISOString()).limit(1000))).map((r) => String(r.key)));
  const { drafts, skipped } = remindersDue(day, people, sent, s.enabled, s.policy, s.wording);
  const contactOf = new Map(people.map((p) => [p.rmTenantId, p.contactId]));
  return { day, skipped, drafts: drafts.map((d) => ({ ...d, contactId: contactOf.get(d.rmTenantId) ?? null })) };
}

/** Texts go between 8 in the morning and 7 at night, Eastern. The law's own
 *  window closes at 9. */
export const textable = (hour: number) => hour >= 8 && hour < 19;

/**
 * Send the given drafts. Nothing goes while the switch is off, whoever asks.
 *
 * Each is CLAIMED in the ledger before it is sent: a second press, or the
 * schedule waking while somebody presses, loses the insert and sends nothing.
 */
export async function sendDrafts(
  db: Db, drafts: Ready[], staffId: string | null,
): Promise<{ sent: number; failed: { name: string; why: string }[]; stopped: string | null }> {
  const failed: { name: string; why: string }[] = [];
  let sent = 0;
  if (!(await readSettings(db)).sending) return { sent, failed, stopped: "Rent texts are switched off." };
  if (!textable(newYork(new Date()).hour)) return { sent, failed, stopped: "Texts go between 8am and 7pm." };
  for (const d of drafts) {
    const { error: claimed } = await db.from("collection_texts").insert({
      key: d.key, rm_tenant_id: d.rmTenantId, kind: d.kind, sent_by: staffId,
    });
    if (claimed) continue;
    const r = d.contactId ? await textContact(db, d.contactId, d.body, staffId)
      : { ok: false, messageId: null, error: "There is no contact on file." };
    await db.from("collection_texts").update({ status: r.ok ? "sent" : "failed", detail: r.error, message_id: r.messageId }).eq("key", d.key);
    if (!r.ok) { failed.push({ name: d.name, why: r.error ?? "Not sent." }); continue; }
    sent++;
    await db.from("collection_events").insert({
      rm_tenant_id: d.rmTenantId, kind: "text", by: staffId, body: `${staffId ? "Texted" : "Texted automatically"}: “${d.body}”`,
    });
  }
  return { sent, failed, stopped: null };
}

/** STOP, START, or a plain request, from a text that has just come in. */
export async function heardOptOut(db: Db, phone: string, words: string, messageId: string | null) {
  const what = optWords(words);
  if (!what) return;
  if (what === "start") { await db.from("text_optouts").delete().eq("phone", phone); return; }
  const { error } = await db.from("text_optouts").upsert(
    { phone, scope: what, words: words.slice(0, 500), message_id: messageId, at: new Date().toISOString(), by: null }, { onConflict: "phone" });
  if (error) console.error("opt-out not recorded", { phone: phone.slice(-4), error: error.message });
}

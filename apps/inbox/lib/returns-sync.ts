/**
 * Payments that came back: reading Zego's report into the record, and asking
 * Rent Manager whether it knows. The rules are `returns.ts`.
 */
import { unzipSync, strFromU8 } from "fflate";
import type { SupabaseClient } from "@supabase/supabase-js";
import { rmAuthorize, rmPost, type RmSession } from "./rentmanager";
import { newYork } from "./delinquency";
import { enterReturn, type Books, type Ledger, type Outcome } from "./returns-post";
import { feeFor, inBooks, readReport, reasonWords, sheetRows, whoseIs, type Return } from "./returns";

type Db = SupabaseClient;
type Row = Record<string, unknown>;

/** An .xlsx is a zip of XML. Null when the file is not one. */
export function openReport(bytes: Uint8Array): { returns: Return[]; problems: string[] } | null {
  try {
    /* Only the sheets and their strings, and never a file that says it unpacks
       to something enormous. */
    const files = unzipSync(bytes, {
      filter: (f) => /^xl\/(worksheets\/sheet\d+|sharedStrings)\.xml$/.test(f.name) && f.originalSize < 20_000_000,
    });
    const strings = files["xl/sharedStrings.xml"];
    const shared = strings
      ? [...strFromU8(strings).matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)]
        .map((m) => [...m[1].matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map((x) => x[1]).join(""))
      : [];
    const sheets = Object.keys(files).filter((n) => n.includes("/worksheets/")).sort();
    if (!sheets.length) return null;
    return readReport(sheets.flatMap((n) => sheetRows(strFromU8(files[n]), shared)));
  } catch { return null; }
}

/** Put a report on file. A return already there is left exactly as it is. */
export async function fileReport(
  db: Db, bytes: Uint8Array, o: { source: "email" | "upload"; by: string | null; trusted: boolean },
): Promise<{ ok: boolean; found: number; added: number; problems: string[] }> {
  const got = openReport(bytes);
  if (!got) {
    const problems = ["That file is not a Zego report (.xlsx)."];
    await db.from("return_reports").insert({ source: o.source, by: o.by, problems });
    return { ok: false, found: 0, added: 0, problems };
  }
  const { data: people, error: noPeople } = await db.from("collection_accounts").select("rm_tenant_id, name").limit(5000);
  if (noPeople) throw new Error(noPeople.message);
  const { data: past } = await db.from("payment_returns").select("account, rm_tenant_id").not("rm_tenant_id", "is", null).limit(5000);
  const known = new Map(((past ?? []) as Row[]).filter((r) => r.account).map((r) => [String(r.account), Number(r.rm_tenant_id)]));
  const tenants = ((people ?? []) as Row[]).map((p) => ({ id: Number(p.rm_tenant_id), name: String(p.name) }));
  let added = 0;
  if (got.returns.length) {
    const { data, error } = await db.from("payment_returns").upsert(got.returns.map((r) => ({
      txn: r.txn, paid_on: r.paidOn, resident: r.resident, account: r.account, property: r.property,
      reason: r.reason, code: r.code, cents: r.cents, bank: r.bank, trusted: o.trusted,
      rm_tenant_id: whoseIs(r, tenants, known),
    })), { onConflict: "txn", ignoreDuplicates: true }).select("txn");
    if (error) throw new Error(error.message);
    added = data?.length ?? 0;
  }
  await db.from("return_reports").insert({
    source: o.source, by: o.by, found: got.returns.length, added, problems: got.problems,
  });
  return { ok: !got.problems.length, found: got.returns.length, added, problems: got.problems };
}

/* ------------------------------------------------------------------ Rent Manager */

const day = (v: unknown) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null);

async function list(s: RmSession, path: string): Promise<Row[] | null> {
  const res = await fetch(`${s.base}${path}`, {
    headers: { [s.header]: s.token, Accept: "application/json" }, cache: "no-store", signal: AbortSignal.timeout(20_000),
  }).catch(() => null);
  const data = res?.ok ? await res.json().catch(() => null) : null;
  return Array.isArray(data) ? data as Row[] : null;
}

/** Payments and charges on one account. Null when either could not be read:
 *  "no such payment" and "could not look" must never be the same answer. */
export async function readLedger(s: RmSession, tenantId: number): Promise<Ledger | null> {
  const [pays, charges] = await Promise.all([
    list(s, `/Tenants/${tenantId}/Payments`), list(s, `/Tenants/${tenantId}/Charges`),
  ]);
  if (!pays || !charges) return null;
  return {
    payments: pays.flatMap((p) => {
      const on = day(p.TransactionDate), id = Number(p.PaymentID ?? p.ID);
      return on && id ? [{ id, cents: Math.round(Number(p.Amount) * 100), on, reversedOn: day(p.ReversalDate) }] : [];
    }),
    charges: charges.flatMap((c) => {
      const on = day(c.TransactionDate), id = Number(c.ChargeID ?? c.ID);
      return on && id ? [{ id, cents: Math.round(Number(c.Amount) * 100), on }] : [];
    }),
  };
}

const COLS = "txn, paid_on, resident, account, property, reason, code, cents, trusted, rm_tenant_id, books, rm_payment_id, entry_at, entry_done_at, settled_at";

async function takenBy(db: Db, tenantId: number, not: string): Promise<Set<number>> {
  const { data, error } = await db.from("payment_returns").select("rm_payment_id")
    .eq("rm_tenant_id", tenantId).neq("txn", not).not("rm_payment_id", "is", null);
  if (error) throw new Error(error.message);
  return new Set(((data ?? []) as Row[]).map((r) => Number(r.rm_payment_id)));
}

/** Ask Rent Manager about every return it has not yet been seen to reverse. */
export async function checkReturns(
  db: Db, feeCents: number, seconds = 15, only?: string,
): Promise<{ checked: number; standing: number; error: string | null }> {
  let q = db.from("payment_returns").select(COLS).not("rm_tenant_id", "is", null).neq("books", "reversed").is("settled_at", null);
  if (only) q = q.eq("txn", only);
  const { data, error } = await q.order("paid_on", { ascending: true }).limit(200);
  if (error) return { checked: 0, standing: 0, error: error.message };
  const rows = (data ?? []) as Row[];
  if (!rows.length) return { checked: 0, standing: 0, error: null };
  const auth = await rmAuthorize();
  if (!auth.ok) return { checked: 0, standing: 0, error: "Rent Manager would not accept the sign-in." };
  const until = Date.now() + seconds * 1000;
  const ledgers = new Map<number, Ledger | null>();
  let checked = 0, standing = 0, lost = 0;
  for (const r of rows) {
    if (Date.now() > until) break;
    const id = Number(r.rm_tenant_id);
    if (!ledgers.has(id)) ledgers.set(id, await readLedger(auth.session, id));
    const led = ledgers.get(id);
    if (!led) { lost++; continue; }
    const b = inBooks({ cents: Number(r.cents), paidOn: String(r.paid_on) }, led.payments, led.charges, await takenBy(db, id, String(r.txn)), feeCents);
    checked++;
    if (b.state === "standing") standing++;
    await db.from("payment_returns").update({
      books: b.state, checked_at: new Date().toISOString(),
      books_why: b.state === "unsure" ? b.why : null,
      rm_payment_id: b.state === "unsure" ? null : b.paymentId,
      reversed_on: b.state === "reversed" ? b.reversedOn : null,
      fee_cents: b.state === "reversed" ? b.feeCents : null,
    }).eq("txn", r.txn);
  }
  return { checked, standing, error: lost ? `${lost} accounts could not be read in Rent Manager.` : null };
}

/** Enter one in Rent Manager. The caller has checked that it may. */
export async function enterOne(db: Db, txn: string, feeCents: number, by: string | null): Promise<Outcome> {
  const { data: r } = await db.from("payment_returns").select(COLS).eq("txn", txn).maybeSingle();
  if (!r) return { state: "nothing", say: "That returned payment is not on file." };
  if (r.settled_at) return { state: "nothing", say: "That one is already dealt with." };
  const auth = await rmAuthorize();
  if (!auth.ok) return { state: "nothing", say: "Rent Manager would not accept the sign-in, so nothing was entered." };
  const tenantId = r.rm_tenant_id ? Number(r.rm_tenant_id) : null;
  const books: Books = {
    read: (id) => readLedger(auth.session, id),
    post: async (path, payload) => { const a = await rmPost(path, auth.session, payload); return { ok: a.ok, status: a.status, body: a.body }; },
  };
  const out = await enterReturn({
    txn, cents: Number(r.cents), paidOn: String(r.paid_on), tenantId,
    enteredAt: r.entry_at ? String(r.entry_at) : null, why: reasonWords(r.code as string | null, String(r.reason)),
  }, tenantId ? await takenBy(db, tenantId, txn) : new Set(), feeFor({ code: r.code as string | null, reason: String(r.reason) }, feeCents), newYork(new Date()).day, books, {
    take: async (t) => {
      const { data } = await db.from("payment_returns").update({ entry_at: new Date().toISOString(), entry_by: by, entry_problem: null })
        .eq("txn", t).is("entry_at", null).select("txn");
      return Boolean(data?.length);
    },
    release: async (t, why) => { await db.from("payment_returns").update({ entry_at: null, entry_by: null, entry_problem: why }).eq("txn", t); },
  });
  if (out.state === "nothing" || out.state === "refused") return out;
  await db.from("payment_returns").update({
    ...(out.reversedOn ? { books: "reversed", reversed_on: out.reversedOn, rm_payment_id: out.paymentId, fee_cents: out.feeCents ?? null } : {}),
    entry_done_at: out.state === "entered" ? new Date().toISOString() : null,
    entry_problem: out.state === "in_doubt" ? out.say : null,
  }).eq("txn", txn);
  if (tenantId) {
    await db.from("collection_events").insert({
      rm_tenant_id: tenantId, kind: "payment", by,
      body: `Returned payment of $${(Number(r.cents) / 100).toFixed(2)} from ${r.paid_on}. ${out.say}`,
    });
  }
  return out;
}

/** The automatic run: only what came from Zego itself, and only what Rent
 *  Manager was just seen to be counting as paid. */
export async function enterAll(db: Db, feeCents: number, until: number): Promise<{ entered: number; problems: string[] }> {
  const { data } = await db.from("payment_returns").select("txn, resident")
    .eq("books", "standing").eq("trusted", true).is("entry_at", null).is("settled_at", null)
    // One Rent Manager refused waits for a person, rather than being sent again every hour.
    .is("entry_problem", null).limit(50);
  let entered = 0;
  const problems: string[] = [];
  for (const r of (data ?? []) as { txn: string; resident: string }[]) {
    if (Date.now() > until) break;
    const o = await enterOne(db, r.txn, feeCents, null);
    if (o.state === "entered") entered++; else problems.push(`${r.txn}: ${o.say}`);
  }
  return { entered, problems };
}

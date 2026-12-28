import { NextResponse } from "next/server";
import { cronKeyOk } from "@/lib/cron-key";
import { rmAuthorize, rmGet, type RmSession } from "@/lib/rentmanager";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * What Rent Manager calls a phone number, and how it marks a payment the
 * bank sent back. Neither is documented anywhere reachable, and guessing at
 * them is how a returned payment goes on looking paid.
 *
 * Reads only. Answers with field NAMES, and for payments with the values of
 * the fields that say when, how much and whether it was reversed. No names,
 * numbers or addresses.
 *
 *   ?tenant=123  whose payments to look at
 */
const PHONES = [
  "/Tenants?embeds=Contacts.PhoneNumbers", "/Tenants?embeds=Contacts,Contacts.PhoneNumbers",
  "/Tenants?embeds=PhoneNumbers", "/Tenants?embeds=PrimaryContact.PhoneNumbers",
  "/Contacts?embeds=PhoneNumbers", "/Contacts", "/PhoneNumbers",
];
const payments = (id: number) => [
  `/Tenants/${id}/Payments`, `/Payments?filters=TenantID,eq,${id}`, `/Payments?filters=AccountID,eq,${id}`,
  `/Tenants/${id}/PaymentReversals`, `/PaymentReversals?filters=AccountID,eq,${id}`,
  `/Payments?filters=AccountID,eq,${id}&embeds=PaymentReversals`, `/Payments?filters=AccountID,eq,${id}&embeds=Reversal`,
  `/Tenants/${id}?embeds=Payments`, `/Tenants/${id}/Transactions`,
];
const TELLING = /date|revers|nsf|return|void|amount|type|^id$|paymentid|transactionid/i;

async function told(path: string, s: RmSession) {
  const res = await fetch(`${s.base}${path}`, {
    headers: { [s.header]: s.token, Accept: "application/json" },
    cache: "no-store", signal: AbortSignal.timeout(20_000),
  }).catch(() => null);
  const data = res?.ok ? await res.json().catch(() => null) : null;
  const list = (Array.isArray(data) ? data : data ? [data] : []) as Record<string, unknown>[];
  return list.slice(-12).map((r) => Object.fromEntries(Object.entries(r)
    .filter(([k, v]) => TELLING.test(k) && (typeof v !== "object" || Array.isArray(v)))
    .map(([k, v]) => [k, Array.isArray(v) ? `${v.length} × ${Object.keys(v[0] ?? {}).join(",")}` : v])));
}

/* What a path would accept. OPTIONS asks and changes nothing: the answer is
   the Allow header, which is how a server lists the methods it supports. */
const WRITES = (id: number) => [
  `/Tenants/${id}/PaymentReversals`, `/Tenants/${id}/Payments`, `/Tenants/${id}/Charges`,
  `/Payments`, `/Charges`, "/PaymentReversals",
];
async function allows(path: string, s: RmSession) {
  const res = await fetch(`${s.base}${path}`, {
    method: "OPTIONS", headers: { [s.header]: s.token, Accept: "application/json" },
    cache: "no-store", signal: AbortSignal.timeout(20_000),
  }).catch(() => null);
  return { asked: path, status: res?.status ?? 0,
    allow: res?.headers.get("allow") ?? res?.headers.get("access-control-allow-methods") ?? null,
    says: res ? (await res.text()).slice(0, 300) : null };
}

/* The $35 the office adds by hand after a returned payment: which charge
   type it is and how it is worded, so an automatic one would match. */
async function feeCharges(id: number, s: RmSession) {
  const res = await fetch(`${s.base}/Tenants/${id}/Charges?embeds=ChargeType`, {
    headers: { [s.header]: s.token, Accept: "application/json" },
    cache: "no-store", signal: AbortSignal.timeout(20_000),
  }).catch(() => null);
  const data = res?.ok ? await res.json().catch(() => null) : null;
  if (!Array.isArray(data)) return { fees: null, status: res?.status ?? 0 };
  const rows = data as Record<string, unknown>[];
  return { fields: Object.keys(rows[0] ?? {}),
    fees: rows.filter((r) => /nsf|return/i.test(`${r.Comment ?? ""} ${JSON.stringify(r.ChargeType ?? "")}`)
      || Number(r.Amount) === 35).slice(-6) };
}

export async function GET(req: Request) {
  if (!(await cronKeyOk(req, "report_key_ok"))) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const auth = await rmAuthorize();
  if (!auth.ok) return NextResponse.json({ error: "Rent Manager would not accept the sign-in." }, { status: 502 });
  const s = auth.session;
  const id = Number(new URL(req.url).searchParams.get("tenant"));
  const out: unknown[] = [];
  for (const p of PHONES) out.push(await rmGet(`${p}${p.includes("?") ? "&" : "?"}pagesize=2`, s));
  if (Number.isInteger(id) && id > 0) {
    for (const p of payments(id)) {
      const got = await rmGet(p, s);
      out.push(got.ok ? { ...got, records: await told(p, s) } : got);
    }
    for (const p of WRITES(id)) out.push(await allows(p, s));
    out.push(await feeCharges(id, s));
  }
  return NextResponse.json({ out });
}

/* The database's scheduler can only post. */
export const POST = GET;

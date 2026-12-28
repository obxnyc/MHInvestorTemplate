/**
 * Who owes, read from Rent Manager this morning and placed at their unit
 * from what the tenant import already joined.
 *
 * The arithmetic and the wording are in `delinquency.ts`; this is the
 * fetching, which nothing on this machine can reach, so it reports what it
 * saw rather than assuming.
 */
import { rmAuthorize, type RmSession } from "./rentmanager";
import { supabaseAdmin } from "./supabase-admin";
import {
  daysBetween, pick, readName, readOwed, num, entityOf,
  type Entity, type OwnerRef,
  type Debtor, type Report,
} from "./delinquency";

const PAGE = 100;

/* The spellings to try, most informative first. One at a time and never
   as one embeds list: an embed this account refuses fails the whole
   request, and the request would then fall back to bare records that say
   nothing about money. Open receivables come first because they also say
   how OLD the debt is, which a bare balance cannot. */
const TENANT_PATHS = [
  "/Tenants?embeds=OpenReceivables",
  "/Tenants?embeds=Balance",
  "/Tenants",
];

async function page(session: RmSession, path: string, p: number): Promise<Record<string, unknown>[]> {
  const join = path.includes("?") ? "&" : "?";
  const res = await fetch(`${session.base}${path}${join}pagesize=${PAGE}&pagenumber=${p}`, {
    headers: { [session.header]: session.token, Accept: "application/json" },
    cache: "no-store",
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error(`${path} answered ${res.status}`);
  const data = await res.json().catch(() => null);
  return Array.isArray(data) ? data as Record<string, unknown>[] : [];
}

/** Read the whole roster through one spelling. Null when that spelling is
 *  refused OR answers without any balance on it -- a roster with no money
 *  on it is not "nobody owes". */
async function through(
  session: RmSession, path: string, until: number, tried: string[],
): Promise<{ rows: Record<string, unknown>[]; partial: boolean; readAs: Record<string, string> } | null> {
  const rows: Record<string, unknown>[] = [];
  let partial = false;
  try {
    for (let p = 1; p <= 60; p++) {
      if (Date.now() > until) { partial = true; break; }
      const batch = await page(session, path, p);
      rows.push(...batch);
      if (batch.length < PAGE) break;
      // Check the first page says something about money before reading
      // the other fifty -- a spelling with no balance on it is a waste of
      // the minute this has.
      if (p === 1) {
        const probe: Record<string, string> = {};
        if (!batch.some((t) => readOwed(t, probe) !== null)) {
          tried.push(`${path}: no balance on the records (fields: ${Object.keys(batch[0] ?? {}).join(", ")})`);
          return null;
        }
      }
    }
  } catch (e) {
    tried.push((e as Error).message);
    return null;
  }
  const readAs: Record<string, string> = {};
  if (!rows.some((t) => readOwed(t, readAs) !== null)) {
    tried.push(`${path}: no balance on the records (fields: ${Object.keys(rows[0] ?? {}).join(", ")})`);
    return null;
  }
  return { rows, partial, readAs };
}

export type Roster =
  | { ok: false; error: string }
  | { ok: true; rows: Record<string, unknown>[]; partial: boolean; readAs: Record<string, string>; using: string };

/** Every tenant record with its balance on it, however many spellings and
 *  sign-ins that takes. The morning report and the collections screen read
 *  the same roster, so they cannot disagree about who owes. */
export async function readRoster(seconds = 42): Promise<Roster> {
  let auth = await rmAuthorize();
  if (!auth.ok) {
    return { ok: false, error: "Rent Manager would not accept the sign-in, so no balances could be read." };
  }
  const until = Date.now() + seconds * 1000;
  let tried: string[] = [];

  type Got = NonNullable<Awaited<ReturnType<typeof through>>>;
  const attempt = async (session: RmSession): Promise<{ got: Got; using: string } | null> => {
    for (const path of TENANT_PATHS) {
      const g = await through(session, path, until, tried);
      if (g) return { got: g, using: path };
      if (Date.now() > until) return null;
    }
    return null;
  };
  let found = await attempt(auth.session);

  /* A SIGN-IN REMEMBERED IS NOT A SIGN-IN THAT STILL WORKS. The token is
     kept for 45 minutes in a warm instance, and Rent Manager can stop
     honouring it sooner -- 17 November went out saying "answered 401"
     three times over, on a token from an earlier call, while a fresh
     sign-in a few minutes later read every balance. A 401 on the data
     is a stale token, not a refused password (that fails at sign-in), so
     sign in again and ask once more. */
  if (!found && auth.cached && tried.some((t) => / answered 401\b/.test(t))) {
    auth = await rmAuthorize(true);
    if (auth.ok) {
      const before = tried;
      tried = [];
      found = await attempt(auth.session);
      if (!found) tried = [...before, "-- signed in afresh and asked again --", ...tried];
    }
  }
  if (!found) {
    return {
      ok: false,
      error: "Rent Manager answered, but none of the ways of asking returned a balance. "
        + tried.join(" | "),
    };
  }

  return { ok: true, using: found.using, ...found.got };
}

export async function pullDelinquency(day: string, seconds = 42): Promise<Report> {
  const blank: Report = {
    day, ok: false, error: null, debtors: [], tenantsRead: 0, partial: false,
    using: null, readAs: {},
  };
  const found = await readRoster(seconds);
  if (!found.ok) return { ...blank, error: found.error };

  const { using, rows, partial, readAs } = found;
  const early = { total: 0, tenants: 0 };
  const owing: { id: number; name: string; status: string | null; balance: number; oldest: string | null }[] = [];
  for (const t of rows) {
    const id = num(pick(t, ["TenantID", "TenantId", "ID"], readAs, "tenantId"));
    if (id === null) continue;
    const o = readOwed(t, readAs, day);
    if (o && o.notYetDue >= 0.01) { early.total += o.notYetDue; early.tenants += 1; }
    // A credit is not a debt, and a few cents is rounding.
    if (!o || o.balance < 1) continue;
    const name = readName(String(pick(t, ["Name", "LastNameFirstName", "TenantDisplayID"], readAs, "name") ?? ""))
      ?? `Tenant ${id}`;
    const status = pick(t, ["Status", "TenantStatus"], readAs, "status");
    owing.push({
      id, name,
      status: typeof status === "string" ? status : null,
      balance: o.balance, oldest: o.oldest,
    });
  }

  /* WHERE THEY LIVE, from what the tenant import already joined:
     contacts.rm_tenant_id -> unit -> property. A tenant the import never
     placed still appears, saying so, rather than vanishing from a list
     about money. */
  const place = new Map<number, string>();
  const phone = new Map<number, string>();
  const entity = new Map<number, Entity>();
  if (owing.length) {
    const db = supabaseAdmin();
    const { data } = await db.from("contacts")
      .select("rm_tenant_id, phone, units(label, owners!units_home_owner_id_fkey(name, kind), properties(name, owners!properties_owner_id_fkey(name, kind)))")
      .in("rm_tenant_id", owing.map((o) => o.id));
    for (const c of (data ?? []) as unknown as {
      rm_tenant_id: number;
      phone: string | null;
      units: {
        label: string | null;
        owners: OwnerRef;
        properties: { name: string | null; owners: OwnerRef } | null;
      } | null;
    }[]) {
      /* A tenant with no number on file is stored under a placeholder
         (`rm:tenant:<id>`, because the column is unique and not null).
         That is not a number to ring. */
      if (c.phone && /^\+\d{8,15}$/.test(c.phone)) phone.set(Number(c.rm_tenant_id), c.phone);
      const u = c.units;
      if (!u) continue;
      entity.set(Number(c.rm_tenant_id), entityOf(u.owners, u.properties?.owners ?? null));
      // A house is a property whose one unit carries its own address, so
      // the two say the same thing; say it once.
      const prop = u.properties?.name ?? null;
      const where = !prop ? (u.label ?? "") : !u.label || u.label === prop ? prop : `${prop} · ${u.label}`;
      if (where) place.set(Number(c.rm_tenant_id), where);
    }
  }

  const debtors: Debtor[] = owing.map((o) => ({
    rmTenantId: o.id, name: o.name, status: o.status,
    place: place.get(o.id) ?? null,
    phone: phone.get(o.id) ?? null,
    entity: entity.get(o.id) ?? null,
    balance: o.balance, oldest: o.oldest,
    daysLate: o.oldest ? daysBetween(o.oldest, day) : null,
  }));

  return {
    ...blank, ok: true, debtors, tenantsRead: rows.length, partial, using, readAs,
    notYetDue: { total: Math.round(early.total * 100) / 100, tenants: early.tenants },
  };
}

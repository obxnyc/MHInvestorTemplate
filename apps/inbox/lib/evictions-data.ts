import { supabaseAdmin } from "./supabase-admin";
import type { SupabaseClient } from "@supabase/supabase-js";
import { prettyPhone } from "./format";
import {
  countyOf, emptyDefendant, emptyFacts, readFacts, homeAddress, realDay,
  type Case, type Facts, type Status,
} from "./evictions";

/** One string literal: the client reads the row type out of it. */
export const CASE_COLS = "id, rm_tenant_id, contact_id, unit_id, property_id, status, facts, approved_by, approved_at, filed_on, envelope, case_number, court_at, court_place, service_on, served_on, served_how, returned_why, judgment_on, money_cents, appeal_on, writ_on, lockout_at, possession_on, closed_on, closed_why, created_at, updated_at";

export type CaseRow = Case & {
  rmTenantId: number | null; contactId: string | null; unitId: string | null;
  courtPlace: string | null; moneyCents: number | null; closedOn: string | null;
  closedWhy: string | null; createdAt: string; updatedAt: string;
};

export function toCase(r: Record<string, unknown>): CaseRow {
  const s = (k: string) => (r[k] as string | null) ?? null;
  return {
    id: String(r.id), status: r.status as Status, facts: readFacts(r.facts),
    rmTenantId: (r.rm_tenant_id as number | null) ?? null, contactId: s("contact_id"), unitId: s("unit_id"),
    approvedAt: s("approved_at"), filedOn: s("filed_on"), envelope: s("envelope"), caseNumber: s("case_number"),
    courtAt: s("court_at"), courtPlace: s("court_place"), serviceOn: s("service_on"),
    servedOn: s("served_on"), servedHow: s("served_how") as Case["servedHow"], returnedWhy: s("returned_why"),
    judgmentOn: s("judgment_on"), moneyCents: (r.money_cents as number | null) ?? null,
    appealOn: s("appeal_on"), writOn: s("writ_on"), lockoutAt: s("lockout_at"),
    possessionOn: s("possession_on"), closedOn: s("closed_on"), closedWhy: s("closed_why"),
    createdAt: String(r.created_at), updatedAt: String(r.updated_at),
  };
}

/**
 * Which of these tenants have an open case.
 *
 * A read that failed THROWS: the rent texts stop on this answer, and "could
 * not read" is not "no case". It uses the server's own key and takes no
 * client, because eviction cases are readable by admins only, and an office
 * person's client would be told "none" with no error.
 */
export async function openEvictions(rmTenantIds: number[]) {
  const db = supabaseAdmin();
  const out = new Map<number, { id: string; status: Status; courtOn: string | null; caseNumber: string | null }>();
  for (let i = 0; i < rmTenantIds.length; i += 200) {
    const { data, error } = await db.from("eviction_cases")
      .select("id, rm_tenant_id, status, court_at, case_number")
      .in("rm_tenant_id", rmTenantIds.slice(i, i + 200)).neq("status", "closed");
    if (error) throw new Error(`Eviction cases could not be read: ${error.message}`);
    for (const r of data ?? []) {
      out.set(r.rm_tenant_id as number, {
        id: r.id as string, status: r.status as Status,
        courtOn: r.court_at ? new Date(r.court_at as string).toLocaleDateString("en-CA", { timeZone: "America/New_York" }) : null,
        caseNumber: r.case_number as string | null,
      });
    }
  }
  return out;
}

/** The table is not in this database yet, as opposed to a read that failed. */
export const notThere = (e: { code?: string } | null) => e?.code === "42P01" || e?.code === "PGRST205";

const last = <T,>(rows: T[] | null | undefined) => rows?.[0] ?? null;
/** "Doe, Jane" as the form wants it. Two people joined by "and" or "&" are two
 *  defendants, and each is named in full. */
export function tenantNames(raw: string): string[] {
  const flip = (s: string) => {
    const m = /^([^,]+),\s*([^,]+)$/.exec(s.trim());
    return m && !/^(jr|sr|i{2,3}|iv)\.?$/i.test(m[2].trim()) ? `${m[2].trim()} ${m[1].trim()}` : s.trim();
  };
  const parts = raw.split(/\s+(?:&|and)\s+/i).map(flip).filter(Boolean);
  /* "Jane and John Doe": the first is short of a surname, so it is left whole
     for a person to correct rather than filled in by guessing. */
  if (parts.length > 1 && parts.some((p) => !/\s/.test(p))) return [flip(raw)];
  return parts.slice(0, 2);
}

/**
 * What is already on file about a tenant, laid out as the forms ask for it.
 *
 * Only facts. What cannot be known here (the lease, who owns the home, the
 * military check) is left blank and the screen asks for it. The landlord and
 * the signer come from the last case, because they are nearly always the
 * same, and from the last case at the SAME property first.
 */
export async function startingFacts(
  db: SupabaseClient, contactId: string, rmTenantId: number | null,
): Promise<{ facts: Facts; unitId: string | null; propertyId: string | null }> {
  const f = emptyFacts();
  const { data: who, error } = await db.from("contacts")
    .select("id, full_name, phone, unit_id").eq("id", contactId).maybeSingle();
  if (error || !who) throw new Error(error?.message ?? "That tenant is no longer on file.");

  type Home = { id: string; label: string | null; property_id: string; tenant_rent_cents: number | null;
    properties: { name: string; address: string | null } | null };
  const { data: home, error: homeError } = who.unit_id
    ? await db.from("units").select("id, label, property_id, tenant_rent_cents, properties(name, address)")
        .eq("id", who.unit_id).maybeSingle()
    : { data: null, error: null };
  if (homeError) throw new Error(homeError.message);
  const unit = home as unknown as Home | null;

  const where = homeAddress(unit?.label ?? "", unit?.properties?.address ?? "");
  f.premises = [where.street, where.city].filter(Boolean).join(", ");
  f.county = countyOf(where.city || where.street);

  const phone = /^\+\d{8,15}$/.test(who.phone ?? "") ? prettyPhone(who.phone as string) : "";
  f.defendants = (tenantNames(who.full_name ?? "")).map((name, i) => ({
    ...emptyDefendant(), name, ...where, county: f.county, phone: i ? "" : phone,
  }));
  if (!f.defendants.length) f.defendants = [emptyDefendant()];
  f.rentCents = unit?.tenant_rent_cents ?? null;

  if (rmTenantId !== null) {
    const { data: owed, error: owedError } = await db.from("collection_accounts")
      .select("balance_cents, oldest_charge").eq("rm_tenant_id", rmTenantId).limit(1);
    if (owedError && !notThere(owedError)) throw new Error(owedError.message);
    const o = last(owed);
    if (o && (o.balance_cents ?? 0) > 0) {
      f.pastDueCents = o.balance_cents; f.rentDueOn = realDay(o.oldest_charge);
    }
    const { data: asked, error: askedError } = await db.from("rent_demands")
      .select("served_on, method").eq("rm_tenant_id", rmTenantId)
      .order("served_on", { ascending: false }).limit(1);
    if (askedError && !notThere(askedError)) throw new Error(askedError.message);
    const d = last(asked);
    if (d) { f.demandOn = realDay(d.served_on); f.demandMethod = d.method ?? ""; }
  }

  const { data: earlier, error: earlierError } = await db.from("eviction_cases")
    .select("property_id, facts").order("created_at", { ascending: false }).limit(50);
  if (earlierError) throw new Error(earlierError.message);
  const like = earlier?.find((r) => unit && r.property_id === unit.property_id) ?? last(earlier);
  if (like) {
    const was = readFacts(like.facts);
    f.signer = was.signer; f.signerStreet = was.signerStreet; f.signerCity = was.signerCity;
    /* A different property can have a different landlord, and the wrong one
       loses the case. */
    if (unit && like.property_id === unit.property_id) f.plaintiff = was.plaintiff;
  }
  return { facts: f, unitId: unit?.id ?? null, propertyId: unit?.property_id ?? null };
}

/**
 * Who lives in the unit.
 *
 * One unit out of 417 knew. The portfolio import brought properties,
 * units and owners across and stopped — and `/Tenants` and `/Leases`
 * both answer on this account and nothing had ever fetched either. The
 * same shape as `/ServiceManagerIssues`, which sat there readable for
 * weeks while tenants wondered where their maintenance requests went.
 *
 * THE LEASE IS THE JOIN. A tenant record says who somebody is and which
 * property they are on; it does not say which unit. The lease says
 * `TenantID` and `UnitID` in one row, which is exactly "who lives at
 * 114 Lisas Way". Without it a tenant can only be placed at a park, and
 * "somebody at The Retreat" is not an answer to "whose fridge is out".
 *
 * WHAT IT IS FOR. A maintenance request arrives naming nobody. The
 * office picks the property — and then has to type the tenant's name
 * and number from memory. With this, the person arrives with the
 * address.
 *
 * FIELD NAMES ARE A HYPOTHESIS, as everywhere else against this
 * account: Rent Manager Express, documentation not reachable from the
 * machine this was written on. So every field is read through `pick`,
 * which tries the spellings rmAPI is known to use and REPORTS which one
 * answered. A guess that says what it saw is correctable in one round;
 * a guess that fails silently is not correctable at all.
 */
import { rmAuthorize, type RmSession } from "./rentmanager";
import { supabaseAdmin } from "./supabase-admin";
import { toE164, isValidPhone } from "./phone";

const PAGE = 100;

/** The first of these keys the record actually has, and what it was
 *  called. An empty value is NOT an answer: `text()` nulls it, and
 *  recording the name anyway would make the map — which is the whole
 *  diagnosis when a field comes back missing — say the wrong thing. */
function pick(
  row: Record<string, unknown>, keys: string[],
  readAs?: Record<string, string>, as?: string,
): unknown {
  for (const k of keys) {
    const v = row[k];
    if (v === undefined || v === null) continue;
    if (typeof v === "string" && v.trim() === "") continue;
    if (readAs && as && !readAs[as]) readAs[as] = k;
    return v;
  }
  return null;
}

const text = (v: unknown): string | null => {
  const s = typeof v === "string" ? v.trim()
    : typeof v === "number" ? String(v) : "";
  return s || null;
};

const num = (v: unknown): number | null => {
  const n = typeof v === "number" ? v : Number(String(v ?? "").trim());
  return Number.isFinite(n) ? n : null;
};

/** "Larabee, Megan" is how Rent Manager writes a name and not how
 *  anybody says one. */
function readName(raw: string | null): string | null {
  if (!raw) return null;
  const s = raw.trim();
  const comma = s.indexOf(",");
  if (comma < 0) return s;
  const last = s.slice(0, comma).trim();
  const first = s.slice(comma + 1).trim();
  return first && last ? `${first} ${last}` : s;
}

/** The placeholder written into `contacts.phone` for somebody who has
 *  never given us a number. The column will not take a null and is
 *  unique, so two tenants without numbers must not collide. */
export function tenantPlaceholder(tenantId: number | string): string {
  return `rm:tenant:${tenantId}`;
}

/** One lease, as much of it as matters for placing somebody. */
export type Lease = {
  tenantId: number; unitId: number | null;
  propertyId: number | null; movedIn: string;
};

/**
 * Which unit each tenant is in now.
 *
 * A tenant with several leases is the ordinary case over a few years --
 * they move within the park, or renew onto a new lease record -- and
 * the one that matters is the one they are living under TODAY. Take the
 * wrong one and the office is sent to the house they left.
 *
 * Newest move-in wins. Dates compare as strings because Rent Manager
 * writes them ISO-first; a date it writes some other way sorts
 * unpredictably rather than wrongly-but-confidently, and a lease with
 * no date at all loses to any lease that has one.
 */
export function unitByTenant(leases: Lease[]): Map<number, Lease> {
  const best = new Map<number, Lease>();
  for (const l of leases) {
    const had = best.get(l.tenantId);
    if (!had || l.movedIn > had.movedIn) best.set(l.tenantId, l);
  }
  return best;
}

async function page<T>(session: RmSession, path: string, p: number): Promise<T[]> {
  const join = path.includes("?") ? "&" : "?";
  const res = await fetch(`${session.base}${path}${join}pagesize=${PAGE}&pagenumber=${p}`, {
    headers: { [session.header]: session.token, Accept: "application/json" },
    cache: "no-store",
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error(`${path} answered ${res.status}`);
  const data = await res.json().catch(() => null);
  return Array.isArray(data) ? data as T[] : [];
}

/** Every page, or as many as the cap allows. */
async function all<T>(
  session: RmSession, paths: string[], cap: number, until: number,
): Promise<{ rows: T[]; using: string | null; more: boolean }> {
  /* SEVERAL SPELLINGS, TRIED ONE AT A TIME AND NOT AS ONE LIST.
     Asked as a single embeds list, one bad name fails the whole request
     — which is how the first Service Manager attempt silently fell back
     to bare records and dropped the status and the category. */
  for (const path of paths) {
    try {
      const rows: T[] = [];
      let more = false;
      for (let p = 1; p <= cap; p++) {
        if (Date.now() > until) { more = true; break; }
        const batch = await page<T>(session, path, p);
        rows.push(...batch);
        if (batch.length < PAGE) break;
        if (p === cap) more = true;
      }
      return { rows, using: path, more };
    } catch { /* the next spelling */ }
  }
  return { rows: [], using: null, more: false };
}

export type TenantRow = {
  rmTenantId: number;
  name: string | null;
  phone: string | null;
  email: string | null;
  status: string | null;
  rmUnitId: number | null;
  rmPropertyId: number | null;
};

export type TenantResult = {
  ok: boolean;
  signedIn: boolean;
  dryRun: boolean;
  /** What Rent Manager handed over. */
  tenants: number;
  leases: number;
  /** How many could be put in one of our units. The number that matters:
   *  a tenant with no unit cannot answer "who lives at this address". */
  placed: number;
  /** Written: new people, and people we already had. */
  added: number;
  updated: number;
  /** Already held under a different record and joined to it rather than
   *  duplicated. */
  merged: number;
  failed: number;
  more: boolean;
  /** How many tenants came with a number somebody could text. */
  phones: number;
  /** Tenants whose number is held by a contact this could not safely join. */
  numberTaken: number;
  /** Which spelling the numbers came from, when not the tenants' own. */
  usingPhones: string | null;
  /** Which endpoint spelling answered, and which field answered for each
   *  thing we wanted. The map, for when something comes back missing. */
  usingTenants: string | null;
  usingLeases: string | null;
  readAs: Record<string, string>;
  /** The field names on the first record of each, so a missing field can
   *  be named rather than guessed at. */
  tenantShape: string[] | null;
  leaseShape: string[] | null;
  samples: TenantRow[];
  /** For the tenants asked about by id: why they did or did not land on a
   *  unit here. Every lease Rent Manager has for them, and whether this
   *  app holds the unit each one names. */
  explained?: Explained[];
  error: string | null;
};

export type Explained = {
  rmTenantId: number;
  name: string | null;
  status: string | null;
  tenantPropertyId: number | null;
  leases: { unitId: number | null; propertyId: number | null; movedIn: string; unitHere: string | null }[];
  why: string;
};

/* The spellings to try, most informative first. An embed this account
   refuses 404s the whole request, so each is its own attempt. */
/* On 28 December 2026 the live account refused the slash spelling and
   answered plain `Contacts`: 347 tenants, their emails, and not one phone
   number. The numbers hang off each contact, so the dotted spellings are
   tried first, and `phones` on the result says whether they answered. */
const TENANT_PATHS = [
  "/Tenants?embeds=Contacts.PhoneNumbers",
  "/Tenants?embeds=Contacts,Contacts.PhoneNumbers",
  "/Tenants?embeds=Contacts,Contacts/PhoneNumbers,Addresses",
  "/Tenants?embeds=Contacts",
  "/Tenants",
];
const LEASE_PATHS = ["/Leases", "/Leases?embeds=Unit"];
/* If no spelling above brings a number, the contacts are asked for by
   themselves and joined back on ContactID. */
const CONTACT_PATHS = ["/Contacts?embeds=PhoneNumbers", "/PhoneNumbers"];

type Rec = Record<string, unknown>;
const recs = (v: unknown): Rec[] => (Array.isArray(v) ? v as Rec[] : []);

/** The number to text out of several: a mobile before a home line, the one
 *  marked primary before the rest, and never a fax. */
export function bestPhone(nums: Rec[], readAs: Record<string, string> = {}): string | null {
  let best: { phone: string; score: number } | null = null;
  for (const n of nums) {
    const raw = text(pick(n, ["PhoneNumber", "StrippedPhoneNumber", "Number", "Phone"], readAs, "phone"));
    const e164 = raw ? toE164(raw) : null;
    if (!e164 || !isValidPhone(e164)) continue;
    const inner = pick(n, ["PhoneNumberType", "Type"]);
    const kind = text(inner && typeof inner === "object" ? pick(inner as Rec, ["Name", "Description"]) : inner)
      ?? text(pick(n, ["PhoneNumberTypeName", "TypeName"])) ?? "";
    if (/fax/i.test(kind)) continue;
    const score = (/cell|mobile|text/i.test(kind) ? 2 : 0) + (n.IsPrimary === true ? 1 : 0);
    if (!best || score > best.score) best = { phone: e164, score };
  }
  return best?.phone ?? null;
}

/** Whether two spellings can be the same person: the same surname and the
 *  same first initial. Used only when they already share a phone number. */
export function samePerson(a: string | null, b: string | null): boolean {
  const words = (s: string | null) => (s ?? "").toLowerCase().replace(/[^a-z ]/g, " ").split(/\s+/).filter(Boolean);
  const x = words(a), y = words(b);
  return x.length > 1 && y.length > 1 && x[0][0] === y[0][0] && x.at(-1) === y.at(-1);
}

/** A tenant's number and email, which live on their Contacts rather than
 *  on the tenant record itself. The primary contact is asked first. */
function reachOf(
  t: Rec, readAs: Record<string, string>, byContact?: Map<number, Rec[]>,
): { phone: string | null; email: string | null } {
  const people = recs(t.Contacts ?? t.contacts)
    .sort((a, b) => Number(b.IsPrimary === true) - Number(a.IsPrimary === true));
  let phone: string | null = null;
  let email: string | null = null;
  for (const c of people) {
    email ??= text(pick(c, ["Email", "EmailAddress"], readAs, "email"));
    phone ??= bestPhone([
      ...recs(c.PhoneNumbers ?? c.phoneNumbers),
      ...(byContact?.get(num(pick(c, ["ContactID", "ContactId"])) ?? -1) ?? []),
    ], readAs);
  }
  // Some accounts hang them straight off the tenant.
  email ??= text(pick(t, ["Email", "EmailAddress"], readAs, "email"));
  phone ??= bestPhone([...recs(t.PhoneNumbers), { PhoneNumber: pick(t, ["Phone", "PhoneNumber"]) }], readAs);
  return { phone, email };
}

const isStandIn = (phone: string | null) => !/^\+\d{8,15}$/.test(phone ?? "");

/** Whether the contact holding this number is this tenant. Two people in one
 *  home share a phone, and a vendor can rent from us: neither is joined. */
const joinable = (c: { full_name: string | null; party: string | null; rm_tenant_id: number | null }, name: string | null) =>
  c.rm_tenant_id === null && c.party !== "vendor" && c.party !== "tech" && (!c.full_name?.trim() || samePerson(c.full_name, name));

/**
 * Bring the tenant roster across and attach each person to their unit.
 *
 * A rehearsal unless told otherwise, same as every other import here:
 * the first run of something that writes hundreds of people into a live
 * inbox should be readable before it is believed.
 */
export async function pullTenants(
  opts: { dryRun?: boolean; seconds?: number; pages?: number; explain?: number[] } = {},
): Promise<TenantResult> {
  const dryRun = opts.dryRun !== false;
  const blank: TenantResult = {
    ok: false, signedIn: false, dryRun,
    tenants: 0, leases: 0, placed: 0, added: 0, updated: 0, merged: 0,
    failed: 0, more: false, phones: 0, numberTaken: 0, usingPhones: null,
    usingTenants: null, usingLeases: null, readAs: {},
    tenantShape: null, leaseShape: null, samples: [], error: null,
  };

  const auth = await rmAuthorize();
  if (!auth.ok) {
    return { ...blank, error: "Rent Manager would not accept the sign-in." };
  }
  const session = auth.session;
  const until = Date.now() + (opts.seconds ?? 35) * 1000;
  const cap = opts.pages ?? 40;
  const readAs: Record<string, string> = {};

  let leaseRows: Record<string, unknown>[] = [];
  let tenantRows: Record<string, unknown>[] = [];
  let usingLeases: string | null = null;
  let usingTenants: string | null = null;
  let more = false;
  try {
    const l = await all<Record<string, unknown>>(session, LEASE_PATHS, cap, until);
    leaseRows = l.rows; usingLeases = l.using; more = more || l.more;
    const t = await all<Record<string, unknown>>(session, TENANT_PATHS, cap, until);
    tenantRows = t.rows; usingTenants = t.using; more = more || t.more;
  } catch (e) {
    return { ...blank, signedIn: true, error: (e as Error).message };
  }

  /* WHICH UNIT, FROM THE LEASE.
     A tenant with several leases is the common case over a few years, so
     the newest move-in wins — the one they are living under now. */
  const read: Lease[] = [];
  for (const l of leaseRows) {
    const tid = num(pick(l, ["TenantID", "TenantId"], readAs, "leaseTenant"));
    if (tid === null) continue;
    read.push({
      tenantId: tid,
      unitId: num(pick(l, ["UnitID", "UnitId"], readAs, "leaseUnit")),
      propertyId: num(pick(l, ["PropertyID", "PropertyId"], readAs, "leaseProperty")),
      movedIn: text(pick(l, ["MoveInDate", "ArrivalDate", "CreateDate"])) ?? "",
    });
  }
  const unitOf = unitByTenant(read);

  const out: TenantResult = {
    ...blank, ok: true, signedIn: true,
    tenants: tenantRows.length, leases: leaseRows.length,
    usingTenants, usingLeases, readAs, more,
    tenantShape: tenantRows[0] ? Object.keys(tenantRows[0]) : null,
    leaseShape: leaseRows[0] ? Object.keys(leaseRows[0]) : null,
  };

  const phonesOf = (map?: Map<number, Rec[]>) =>
    tenantRows.filter((t) => reachOf(t, {}, map).phone).length;
  let byContact: Map<number, Rec[]> | undefined;
  if (tenantRows.length && !phonesOf()) {
    for (const path of CONTACT_PATHS) {
      const c = await all<Rec>(session, [path], cap, until);
      const map = new Map<number, Rec[]>();
      for (const r of c.rows) {
        const id = num(pick(r, ["ContactID", "ContactId", "ParentID"]));
        if (id === null) continue;
        map.set(id, [...(map.get(id) ?? []), ...(path.startsWith("/Contacts") ? recs(r.PhoneNumbers) : [r])]);
      }
      if (!phonesOf(map)) continue;
      byContact = map; out.usingPhones = path;
      break;
    }
  }

  const people: TenantRow[] = [];
  for (const t of tenantRows) {
    const id = num(pick(t, ["TenantID", "TenantId", "ID"], readAs, "tenantId"));
    if (id === null) continue;
    const lease = unitOf.get(id);
    const { phone, email } = reachOf(t, readAs, byContact);
    people.push({
      rmTenantId: id,
      name: readName(text(pick(t,
        ["Name", "LastNameFirstName", "TenantDisplayID"], readAs, "name"))),
      phone, email,
      status: text(pick(t, ["Status", "TenantStatus"], readAs, "status")),
      rmUnitId: lease?.unitId ?? null,
      rmPropertyId: lease?.propertyId
        ?? num(pick(t, ["PropertyID", "PropertyId"], readAs, "tenantProperty")),
    });
  }
  out.placed = people.filter((p) => p.rmUnitId !== null).length;
  out.phones = people.filter((p) => p.phone).length;
  out.samples = people.slice(0, 8);

  /* WHY SOMEBODY HAS NO HOME HERE. Three different faults look identical
     on the report ("not matched to a unit"): Rent Manager has no lease for
     them, the lease names a unit this app never imported, or the lease
     carries no unit at all. Asked about by id, each is said by name. */
  if (opts.explain?.length) {
    const db = supabaseAdmin();
    const { data: us } = await db.from("units")
      .select("label, rm_unit_id, properties(name)").not("rm_unit_id", "is", null);
    const here = new Map<number, string>();
    for (const u of (us ?? []) as unknown as { label: string; rm_unit_id: number; properties: { name: string } | null }[]) {
      here.set(Number(u.rm_unit_id), [u.properties?.name, u.label].filter(Boolean).join(" · "));
    }
    out.explained = opts.explain.map((id) => {
      const p = people.find((x) => x.rmTenantId === id);
      const ls = read.filter((l) => l.tenantId === id)
        .sort((a, b) => b.movedIn.localeCompare(a.movedIn))
        .map((l) => ({ ...l, unitHere: l.unitId !== null ? here.get(l.unitId) ?? null : null }));
      const newest = ls[0];
      const why = !p ? "Rent Manager did not return this tenant at all."
        : !ls.length ? "Rent Manager has no lease for this tenant, so there is no unit to follow."
        : newest.unitId === null ? "The newest lease names no unit."
        : !newest.unitHere ? `The newest lease is on Rent Manager unit ${newest.unitId}, which this app has never imported.`
        : `The newest lease is on ${newest.unitHere}; the next import will place them.`;
      return {
        rmTenantId: id, name: p?.name ?? null, status: p?.status ?? null,
        tenantPropertyId: p?.rmPropertyId ?? null,
        leases: ls.map(({ unitId, propertyId, movedIn, unitHere }) => ({ unitId, propertyId, movedIn, unitHere })),
        why,
      };
    });
  }
  if (dryRun) return out;

  /* ----------------------------------------------------------- writing */
  const db = supabaseAdmin();

  const { data: unitRows } = await db.from("units")
    .select("id, rm_unit_id").not("rm_unit_id", "is", null);
  const unitByRm = new Map<number, string>();
  for (const u of unitRows ?? []) {
    unitByRm.set(Number(u.rm_unit_id), String(u.id));
  }

  /* A HOUSE WHOSE ONE UNIT WAS NEVER LINKED. 107 Marian Ave and 1587 Salem
     Church Rd were imported as properties with one unit each, but the unit
     carried no Rent Manager id -- so when Austin Williams and Liam Finney
     signed leases on Rent Manager units 344 and 343, nothing here matched
     and both sat on the 23 November report as "not matched to a unit" for
     weeks. When a lease names a unit we do not hold, and its property has
     exactly ONE unit here with no Rent Manager id, that unit is the one:
     link it, once, and place the tenant. Two or more unlinked units is a
     park, and a guess there puts somebody in the wrong home -- left alone. */
  const { data: loose } = await db.from("units")
    .select("id, rm_property_id").is("rm_unit_id", null).not("rm_property_id", "is", null);
  const looseByProp = new Map<number, string[]>();
  for (const u of loose ?? []) {
    const k = Number(u.rm_property_id);
    looseByProp.set(k, [...(looseByProp.get(k) ?? []), String(u.id)]);
  }
  const linkLoose = async (rmUnitId: number, rmPropertyId: number | null): Promise<string | null> => {
    if (rmPropertyId === null || rmUnitId <= 0) return null;
    const only = looseByProp.get(rmPropertyId);
    if (!only || only.length !== 1) return null;
    const { error } = await db.from("units").update({ rm_unit_id: rmUnitId })
      .eq("id", only[0]).is("rm_unit_id", null);
    if (error) return null;
    looseByProp.delete(rmPropertyId);
    unitByRm.set(rmUnitId, only[0]);
    return only[0];
  };

  for (const p of people) {
    if (Date.now() > until) { out.more = true; break; }
    const unitId = p.rmUnitId === null ? null
      : unitByRm.get(p.rmUnitId) ?? await linkLoose(p.rmUnitId, p.rmPropertyId);
    const e164 = p.phone ? toE164(p.phone) : null;
    /* A number that is not a number is worse than none: `toE164` never
       returns null, so "n/a" comes back as "+", which every tenant
       without a number would then collide on. */
    const realPhone = e164 && isValidPhone(e164) ? e164 : null;

    const patch: Record<string, unknown> = {
      full_name: p.name ?? undefined,
      email: p.email ?? undefined,
      unit_id: unitId ?? undefined,
      party: "current_tenant",
      rm_tenant_id: p.rmTenantId,
    };

    let taken = false;
    try {
      // Already imported once: update in place, never a second record.
      const { data: mine } = await db.from("contacts")
        .select("id, phone").eq("rm_tenant_id", p.rmTenantId).maybeSingle();

      if (mine) {
        /* THE NUMBER THEY TEXT FROM IS NOT REPLACED. Rent Manager's number
           fills in a stand-in and nothing else: a tenant who texts us from
           another phone is found by it, and writing over it would send their
           next message to a new, unknown person. */
        if (realPhone && isStandIn(mine.phone)) {
          const { data: holder } = await db.from("contacts")
            .select("id, full_name, party, rm_tenant_id").eq("phone", realPhone).maybeSingle();
          if (!holder) patch.phone = realPhone;
          else if (joinable(holder, p.name)) {
            /* The same person twice: the record they text from, and the one
               the import made. The tenancy moves to the one they text from.
               The other stays, unlinked. Nothing is deleted. */
            const { error: off } = await db.from("contacts")
              .update({ rm_tenant_id: null, unit_id: null }).eq("id", mine.id);
            if (off) throw new Error(off.message);
            const { error } = await db.from("contacts").update(patch).eq("id", holder.id);
            if (error) {
              await db.from("contacts").update({ rm_tenant_id: p.rmTenantId, unit_id: unitId }).eq("id", mine.id);
              throw new Error(error.message);
            }
            out.merged += 1;
            continue;
          } else out.numberTaken += 1;
        }
        const { error } = await db.from("contacts").update(patch).eq("id", mine.id);
        if (error) throw new Error(error.message);
        out.updated += 1;
        continue;
      }

      /* ALREADY HERE UNDER THEIR OWN NUMBER. A tenant who has texted the
         mainline is a contact already, and `contacts.phone` is unique --
         inserting would be refused and the roster would silently skip
         the people we talk to most. Joined to them instead, which is the
         right answer anyway: one person, one record, their texts and
         their lease together. */
      if (realPhone) {
        const { data: known } = await db.from("contacts")
          .select("id, full_name, party, rm_tenant_id").eq("phone", realPhone).maybeSingle();
        if (known && joinable(known, p.name)) {
          const { error } = await db.from("contacts").update(patch).eq("id", known.id);
          if (error) throw new Error(error.message);
          out.merged += 1;
          continue;
        }
        if (known) { taken = true; out.numberTaken += 1; }
      }

      const { error } = await db.from("contacts").insert({
        ...patch,
        phone: (taken ? null : realPhone) ?? tenantPlaceholder(p.rmTenantId),
      });
      if (error) throw new Error(error.message);
      out.added += 1;
    } catch {
      out.failed += 1;
    }
  }

  return out;
}

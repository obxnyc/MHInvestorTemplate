/**
 * Payments that came back, as pure functions.
 *
 * Zego takes the payment and tells Rent Manager. When the bank sends one back
 * days later Zego says so in an emailed report, and somebody has to reverse it
 * in Rent Manager and add the NSF fee by hand. Until they do, Rent Manager
 * goes on saying the tenant paid.
 *
 * No imports, so `returns-check.mjs` runs every rule without a mailbox, a
 * database or Rent Manager. The fetching is `returns-sync.ts`.
 *
 * WHAT ZEGO CANNOT TELL US is who the tenant is in Rent Manager: its account
 * number is its own. So a return is matched by name, only when exactly one
 * tenant has that name, and a person picks when not.
 */

export type Return = {
  /** Zego's transaction number. One return, once, however often it is read. */
  txn: string;
  /** The day the tenant paid. */
  paidOn: string;
  resident: string;
  /** Zego's own account number for them. */
  account: string;
  property: string | null;
  reason: string;
  code: string | null;
  cents: number;
  /** Last four of the bank account it was paid into. */
  bank: string | null;
};

/* ------------------------------------------------------------------ the report */

const decode = (s: string) => s
  .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
  .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, "\"").replace(/&apos;/g, "'").replace(/&amp;/g, "&");

/** A worksheet's cells as rows of text, keyed by column letter. */
export function sheetRows(xml: string, shared: string[] = []): Record<string, string>[] {
  return [...xml.matchAll(/<row\b[^>]*?(?:\/>|>([\s\S]*?)<\/row>)/g)].map((row) => {
    const out: Record<string, string> = {};
    for (const c of (row[1] ?? "").matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const at = /\br="([A-Z]+)\d+"/.exec(c[1])?.[1];
      if (!at || !c[2]) continue;
      const inline = [...c[2].matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map((t) => t[1]).join("");
      const v = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(c[2])?.[1] ?? "";
      out[at] = decode(/\bt="s"/.test(c[1]) ? shared[Number(v)] ?? "" : inline || v).trim();
    }
    return out;
  });
}

const isoOf = (s: string) => {
  const m = /^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/.exec(s.trim());
  return m ? `${m[3]}-${m[1].padStart(2, "0")}-${m[2].padStart(2, "0")}` : null;
};
const centsOf = (s: string) => {
  const n = Number(s.replace(/[$,\s()]/g, "").replace(/^-/, ""));
  return s.trim() && Number.isFinite(n) ? Math.round(n * 100) : null;
};

const COLUMNS: [keyof Return, RegExp][] = [
  ["txn", /^transaction/i], ["paidOn", /^initiat/i], ["account", /^resident account/i],
  ["resident", /^resident$/i], ["property", /^property/i], ["reason", /^reason/i],
  ["code", /^return code/i], ["cents", /^amount/i],
];

/**
 * Every returned payment in a Zego summary, and what could not be read.
 *
 * Columns are found by their headings, so a column added in the middle does
 * not move an amount under a name. A row that has a transaction number and
 * cannot be read is REPORTED: skipping it quietly is a returned payment nobody
 * hears about. The total under each block is checked against its rows for the
 * same reason.
 */
export function readReport(rows: Record<string, string>[]): { returns: Return[]; problems: string[] } {
  const returns: Return[] = [], problems: string[] = [];
  let bank: string | null = null, sum = 0;
  let cols: Partial<Record<keyof Return, string>> | null = null;
  for (const row of rows) {
    const cells = Object.values(row).filter(Boolean);
    const acct = cells.map((v) => /account ending\D*(\d{2,})/i.exec(v)?.[1]).find(Boolean);
    if (acct) { bank = acct; cols = null; sum = 0; continue; }
    if (cells.some((v) => /^transaction\s*(#|no|number)/i.test(v))) {
      cols = {};
      for (const [key, re] of COLUMNS) {
        const at = Object.keys(row).find((k) => re.test(row[k]));
        if (at) cols[key] = at;
      }
      const lost = (["txn", "paidOn", "resident", "cents"] as const).filter((k) => !cols![k]);
      if (lost.length) { problems.push(`The report has no column for ${lost.join(", ")}.`); cols = null; }
      continue;
    }
    if (!cols || !cells.length) continue;
    const get = (k: keyof Return) => (cols![k] ? row[cols![k]!] ?? "" : "");
    const cents = centsOf(get("cents"));
    if (!get("txn")) {
      if (cents !== null && cents !== sum) {
        problems.push(`The total for account ${bank ?? "?"} is ${cents / 100}, but the payments read add up to ${sum / 100}.`);
      }
      sum = 0;
      continue;
    }
    const paidOn = isoOf(get("paidOn"));
    if (!cents || !paidOn || !get("resident")) { problems.push(`Transaction ${get("txn")} could not be read.`); continue; }
    sum += cents;
    returns.push({
      txn: get("txn").replace(/\.0+$/, ""), paidOn, resident: get("resident"), account: get("account"),
      property: get("property") || null, reason: get("reason") || "Returned", code: get("code") || null, cents, bank,
    });
  }
  if (!returns.length && !problems.length) problems.push("No returned payments were found in that file.");
  return { returns, problems };
}

/** Only Zego's own report. The sender decides, and the subject says which. */
export const isReturnsEmail = (from: string, subject: string) =>
  /@(?:[\w-]+\.)*gozego\.com>?\s*$/i.test(from) && /return|revers|void/i.test(subject);

/** What the bank's code means, in words. */
export const reasonWords = (code: string | null, reason: string) => ({
  R01: "Insufficient funds", R02: "Bank account closed", R03: "No such bank account",
  R04: "Invalid account number", R07: "Tenant withdrew authorization", R08: "Tenant stopped the payment",
  R09: "Funds not yet cleared", R10: "Tenant said it was not authorized", R16: "Bank account frozen",
  R20: "Account does not allow this payment", R29: "Not authorized by the account holder",
}[code ?? ""] ?? reason);

/* ------------------------------------------------------------------ whose it is */

const nameKey = (s: string) => {
  const [last, given] = s.includes(",") ? s.split(",", 2) : ["", s];
  return `${given} ${last}`.normalize("NFKD").toLowerCase().replace(/[^a-z\s]/g, "").trim().replace(/\s+/g, " ");
};

/**
 * The Rent Manager tenant a return belongs to, or null for a person to pick.
 *
 * An account somebody has already matched stays matched. Otherwise the name
 * has to be exactly one tenant's: two people called the same is two people,
 * and putting a debt on the wrong one is worse than asking.
 */
export function whoseIs(
  r: { resident: string; account: string }, tenants: { id: number; name: string }[], known: Map<string, number>,
): number | null {
  const had = r.account ? known.get(r.account) : undefined;
  if (had) return had;
  const key = nameKey(r.resident);
  const same = key ? tenants.filter((t) => nameKey(t.name) === key) : [];
  return same.length === 1 ? same[0].id : null;
}

/* ------------------------------------------------------------------ what Rent Manager says */

export type RmPayment = { id: number; cents: number; on: string; reversedOn: string | null };
export type RmCharge = { id: number; cents: number; on: string };

export type InBooks =
  /** Rent Manager still counts it as paid. */
  | { state: "standing"; paymentId: number }
  | { state: "reversed"; paymentId: number; reversedOn: string; feeCents: number | null }
  /** Not there, or more than one that could be it. */
  | { state: "unsure"; why: string };

const apart = (a: string, b: string) => Math.abs(Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86_400_000;

/** Zego and Rent Manager write the same payment within a day or so. */
export const NEAR_DAYS = 3;

/**
 * Find the returned payment in the tenant's ledger, and whether it has been
 * reversed there.
 *
 * `taken` is the payments other returns already belong to. Two payments of the
 * same amount in the same week are common after a bounce -- the tenant pays
 * again -- and reversing the good one is the mistake this must never make: so
 * the exact day wins, one already reversed wins over one still standing, and
 * anything still in doubt is left to a person.
 */
export function inBooks(
  r: { cents: number; paidOn: string }, payments: RmPayment[], charges: RmCharge[], taken: Set<number>, feeCents: number,
): InBooks {
  const near = payments.filter((p) => p.cents === r.cents && apart(p.on, r.paidOn) <= NEAR_DAYS && !taken.has(p.id));
  if (!near.length) return { state: "unsure", why: "Rent Manager has no payment of this amount on that day." };
  const exact = near.filter((p) => p.on === r.paidOn);
  const pool = exact.length ? exact : near;
  const undone = pool.filter((p) => p.reversedOn);
  if (undone.length) {
    const p = undone[0];
    const fee = charges.find((c) => c.cents === feeCents && c.on >= p.reversedOn! && apart(c.on, p.reversedOn!) <= NEAR_DAYS);
    return { state: "reversed", paymentId: p.id, reversedOn: p.reversedOn!, feeCents: fee?.cents ?? null };
  }
  if (pool.length > 1) return { state: "unsure", why: "Rent Manager has more than one payment it could be." };
  return { state: "standing", paymentId: pool[0].id };
}

/* ------------------------------------------------------------------ the entry */

/** N.C.G.S. 25-3-506: no more than $35 for a returned check. */
export const NSF_CAP_CENTS = 3500;

/**
 * The fee for this return, or none.
 *
 * That law allows it when the bank refused for insufficient funds or because
 * there was no account, and says nothing of a stopped or disputed payment. The
 * leases allow "the maximum applicable by law", so those are reversed with no
 * fee and a person decides.
 */
export function feeFor(r: { code: string | null; reason: string }, cents: number): number {
  const covered = r.code ? ["R01", "R02", "R03"].includes(r.code) : /insufficient|\bnsf\b/i.test(r.reason);
  return covered ? cents : 0;
}

export type Entry = { txn: string; tenantId: number; paymentId: number; cents: number; feeCents: number; on: string };

/**
 * What would be entered in Rent Manager for one return, or why nothing may be.
 * The caller has read the ledger a moment ago, and claims the transaction
 * number before it writes.
 */
export function entryFor(
  r: { txn: string; cents: number; tenantId: number | null; enteredAt: string | null }, books: InBooks, feeCents: number, today: string,
): Entry | { no: string } {
  if (r.enteredAt) return { no: "Already entered." };
  if (!r.tenantId) return { no: "Choose the tenant first." };
  if (books.state === "reversed") return { no: "Rent Manager already shows it reversed." };
  if (books.state === "unsure") return { no: books.why };
  if (!(feeCents >= 0) || feeCents > NSF_CAP_CENTS) return { no: "The NSF fee cannot be more than $35 in North Carolina." };
  return { txn: r.txn, tenantId: r.tenantId, paymentId: books.paymentId, cents: r.cents, feeCents, on: today };
}

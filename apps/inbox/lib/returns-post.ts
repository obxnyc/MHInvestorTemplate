/**
 * Entering a returned payment in Rent Manager: the reversal, then the fee.
 *
 * THESE ARE SOMEBODY'S REAL BOOKS. What keeps one return to one entry:
 *
 *   - the ledger is read again a moment before, and nothing is sent unless
 *     Rent Manager still counts that exact payment as paid;
 *   - the transaction is claimed first, in the database, and a second press or
 *     a second schedule loses the claim and sends nothing;
 *   - after the reversal the ledger is read AGAIN. Entered by hand, the fee
 *     appears in the same second as the reversal, so it is added only when it
 *     is not already there;
 *   - an answer that never came (a timeout, a server error) keeps the claim.
 *     The entry may have gone in, and trying again is how it goes in twice.
 *
 * The three things that touch the world are passed in, so `returns-post-check`
 * runs all of this against a stand-in and no account is ever involved.
 */
import { entryFor, inBooks, type RmCharge, type RmPayment } from "./returns";

export type Ledger = { payments: RmPayment[]; charges: RmCharge[] };
export type Answer = { ok: boolean; status: number; body: string };
export type Books = {
  /** Null when it could not be read. */
  read: (tenantId: number) => Promise<Ledger | null>;
  post: (path: string, payload: unknown) => Promise<Answer>;
};
export type Claims = {
  /** False when somebody else already has it. */
  take: (txn: string) => Promise<boolean>;
  /** Only after a clear refusal: nothing was entered. */
  release: (txn: string, why: string) => Promise<void>;
};

export type Outcome = {
  state: "entered" | "refused" | "in_doubt" | "nothing";
  say: string;
  reversedOn?: string;
  paymentId?: number;
  feeCents?: number | null;
};

const mdy = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}/${d.slice(0, 4)}`;

/** Rent Manager's own "Non-Sufficient Funds Fee". */
export const NSF_CHARGE_TYPE = 7;

export const reversalBody = (paymentId: number, on: string, why: string) => [{
  PaymentID: paymentId, ReversalDate: `${on}T00:00:00`, ReversalType: "NSF", ReversalReason: why,
}];
/** Worded as the office's own are: the day of the payment that came back. */
export const feeBody = (tenantId: number, cents: number, on: string, paidOn: string) => [{
  AccountID: tenantId, ChargeTypeID: NSF_CHARGE_TYPE, Amount: cents / 100,
  TransactionDate: `${on}T00:00:00`, Comment: `(${mdy(paidOn)})`,
}];

/** A 4xx is a clear no. Anything else that is not a yes may have gone in. */
const refused = (a: Answer) => a.status >= 400 && a.status < 500 && a.status !== 408 && a.status !== 429;

export async function enterReturn(
  r: { txn: string; cents: number; paidOn: string; tenantId: number | null; enteredAt: string | null; why: string },
  taken: Set<number>, feeCents: number, today: string, books: Books, claims: Claims,
): Promise<Outcome> {
  if (!r.tenantId) return { state: "nothing", say: "Choose the tenant first." };
  const before = await books.read(r.tenantId);
  if (!before) return { state: "nothing", say: "Rent Manager could not be read, so nothing was entered." };
  const entry = entryFor(r, inBooks(r, before.payments, before.charges, taken, feeCents), feeCents, today);
  if ("no" in entry) return { state: "nothing", say: entry.no };
  if (!(await claims.take(r.txn))) return { state: "nothing", say: "Somebody is already entering this one." };

  const doubt = (what: string): Outcome => ({
    state: "in_doubt", paymentId: entry.paymentId, say: `${what} Check this tenant in Rent Manager before doing anything else.`,
  });
  const undo = await books.post(`/Tenants/${entry.tenantId}/PaymentReversals`, reversalBody(entry.paymentId, today, r.why));
  if (!undo.ok && refused(undo)) {
    await claims.release(r.txn, `Rent Manager refused the reversal (${undo.status}): ${undo.body.slice(0, 200)}`);
    return { state: "refused", say: "Rent Manager refused the reversal, so nothing was entered." };
  }

  /* What it says now, not what it answered: a yes that changed nothing and a
     timeout that went through are both only visible in the ledger. */
  const after = await books.read(entry.tenantId);
  const now = after?.payments.find((p) => p.id === entry.paymentId);
  if (!after || !now?.reversedOn) return doubt("The reversal was sent, but Rent Manager does not show it yet.");
  const done = { paymentId: entry.paymentId, reversedOn: now.reversedOn };
  const had = new Set(before.charges.map((c) => c.id));
  if (!feeCents) {
    // Rent Manager may add its own fee to any reversal, wanted or not.
    const extra = after.charges.find((c) => !had.has(c.id));
    return extra
      ? { ...doubt(`The payment is reversed, but Rent Manager added a $${(extra.cents / 100).toFixed(2)} charge that was not asked for.`), ...done, feeCents: extra.cents }
      : { state: "entered", say: "Reversed in Rent Manager, with no fee.", feeCents: null, ...done };
  }

  const fee = (l: Ledger | null) => l?.charges.find((c) => !had.has(c.id) && c.cents === feeCents);
  if (!fee(after)) {
    const add = await books.post(`/Tenants/${entry.tenantId}/Charges`, feeBody(entry.tenantId, feeCents, today, r.paidOn));
    if (!fee(await books.read(entry.tenantId))) {
      return add.ok || !refused(add)
        ? { ...doubt("The payment is reversed, but the NSF fee does not show yet."), ...done }
        : { state: "in_doubt", say: "The payment is reversed. Rent Manager refused the NSF fee, so add it there.", feeCents: null, ...done };
    }
  }
  return { state: "entered", say: `Reversed in Rent Manager, with a $${feeCents / 100} NSF fee.`, feeCents, ...done };
}

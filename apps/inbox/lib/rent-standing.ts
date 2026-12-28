import type { SupabaseClient } from "@supabase/supabase-js";
import { isOpen, readSettings, tenants } from "./collections-sync";
import { fileFrom, type Demand } from "./collections";

export type RentStanding = {
  rmTenantId: number;
  balanceCents: number;
  /** Open charges, oldest first, as Rent Manager has them. */
  unpaid: { due: string | null; cents: number }[];
  readAt: string | null;
  /** Read in the last two hours. */
  fresh: boolean;
  lastPayment: { on: string; cents: number } | null;
  /** The demand given for this debt, not one for a debt since paid. */
  demand: Demand | null;
  fileFrom: string | null;
  /** Came back from the bank and Rent Manager still counts it as paid, so the
   *  balance above is too low by this much. */
  returnedCents: number;
};

/** What the evictions screen needs to know about somebody's rent. */
export async function rentStanding(db: SupabaseClient, rmTenantId: number): Promise<RentStanding | null> {
  const [t] = await tenants(db, [rmTenantId]);
  if (!t) return null;
  const { policy } = await readSettings(db);
  const { data, error } = await db.from("collection_readings").select("at, cents").eq("rm_tenant_id", rmTenantId)
    .order("at", { ascending: false }).limit(200);
  if (error) throw new Error(error.message);
  const list = (data ?? []) as { at: string; cents: number }[];
  const i = list.findIndex((r, n) => list[n + 1] && r.cents < list[n + 1].cents);
  return {
    rmTenantId, balanceCents: t.balanceCents, readAt: t.readAt, fresh: t.fresh, demand: t.demand,
    unpaid: [...t.charges].sort((a, b) => (a.due ?? "").localeCompare(b.due ?? "")),
    lastPayment: i < 0 ? null : { on: list[i].at.slice(0, 10), cents: list[i + 1].cents - list[i].cents },
    fileFrom: t.demand ? fileFrom(t.demand.servedOn, policy) : null,
    returnedCents: t.returned.filter((r) => isOpen(r) && r.books === "standing").reduce((s, r) => s + r.cents, 0),
  };
}

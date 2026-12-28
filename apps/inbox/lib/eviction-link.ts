import { supabaseAdmin } from "./supabase-admin";

/**
 * Whether a tenant has an eviction case open. The cases are the evictions
 * screen's; this only asks, so that nobody in court is texted about rent.
 *
 * Asked with the server's own key: cases are readable by admins only, and an
 * office login seeing "no case" would be told something untrue.
 */
export async function openCases(ids: number[]): Promise<Map<number, { id: string; status: string }>> {
  const out = new Map<number, { id: string; status: string }>();
  if (!ids.length) return out;
  const { data, error } = await supabaseAdmin().from("eviction_cases")
    .select("id, rm_tenant_id, status").neq("status", "closed").limit(1000);
  if (error) {
    // No such table: the evictions screen has not been built here yet, so there are none.
    if (error.code === "42P01" || error.code === "PGRST205") return out;
    throw new Error(`reading eviction cases: ${error.message}`);
  }
  for (const c of (data ?? []) as { id: string; rm_tenant_id: number | null; status: string }[]) {
    if (c.rm_tenant_id) out.set(Number(c.rm_tenant_id), { id: c.id, status: c.status });
  }
  return out;
}

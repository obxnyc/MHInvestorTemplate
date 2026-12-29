import type { SupabaseClient } from "@supabase/supabase-js";

/** The work orders a vendor is on without being the main person. */
export async function helperJobs(db: SupabaseClient, contactId: string): Promise<string[]> {
  const { data, error } = await db.from("work_order_helpers")
    .select("work_order_id").eq("contact_id", contactId);
  if (error) console.error("helper work orders not read", error.message);
  return (data ?? []).map((r) => r.work_order_id as string);
}

/**
 * Is this vendor on this work order, as the main person or alongside them?
 *
 * The link is the only credential its holder has, so every route it opens
 * asks this first. Anything that cannot be read is a no.
 */
export async function onJob(db: SupabaseClient, jobId: string, contactId: string): Promise<boolean> {
  if (!jobId) return false;
  const { data: main } = await db.from("work_orders").select("id")
    .eq("id", jobId).eq("assigned_vendor", contactId).maybeSingle();
  if (main) return true;
  const { data: also } = await db.from("work_order_helpers").select("work_order_id")
    .eq("work_order_id", jobId).eq("contact_id", contactId).maybeSingle();
  return Boolean(also);
}

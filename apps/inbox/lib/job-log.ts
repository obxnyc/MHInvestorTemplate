import type { SupabaseClient } from "@supabase/supabase-js";

export type JobEventKind =
  | "assigned" | "unassigned" | "vendor_texted" | "vendor_told" | "scheduled"
  | "started" | "parts" | "tenant_told" | "place" | "urgency" | "trade"
  | "note" | "done" | "cancelled" | "reopened" | "wrapped";

/**
 * One line in a job's history.
 *
 * Returns whether it was kept. The thing it describes has already happened by
 * the time this runs -- a text has gone, a visit is booked -- so a failure
 * here must not be reported as that thing failing. It is said in the logs.
 */
export async function logJob(
  db: SupabaseClient, jobId: string, kind: JobEventKind, body: string,
  by: { staffId?: string | null; name?: string | null },
): Promise<boolean> {
  const { error } = await db.from("work_order_events").insert({
    work_order_id: jobId, kind, body: body.slice(0, 2000),
    by_staff: by.staffId ?? null, who_name: by.name ?? null,
  });
  if (error) console.error("job history not written", { jobId, kind, error: error.message });
  return !error;
}

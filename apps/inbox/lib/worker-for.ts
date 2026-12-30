import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * The Employee entry of somebody who also signs in.
 *
 * One person, two rows: the sign-in, and the Employee who is texted work.
 * Work goes to the Employee, because that is the one with reminders and a
 * link, so picking one up has to land there too. By name, the way the people
 * list joins them; two of the same name is nobody.
 */
export async function workerFor(
  db: SupabaseClient, name: string | null,
): Promise<{ id: string; name: string; phone: string | null } | null> {
  const want = (name ?? "").trim().toLowerCase();
  if (!want) return null;
  const { data } = await db.from("contacts").select("id, full_name, phone").eq("party", "tech");
  const hits = (data ?? []).filter((c) => (c.full_name ?? "").trim().toLowerCase() === want);
  return hits.length === 1 ? { id: hits[0]!.id, name: hits[0]!.full_name, phone: hits[0]!.phone } : null;
}

/** The sign-ins of everybody on the open work orders of a conversation. */
export async function staffOnThread(db: SupabaseClient, conversationId: string): Promise<{ jobId: string; staff: string[] } | null> {
  const { data: jobs } = await db.from("work_orders")
    .select("id, assigned_tech, vendor:assigned_vendor(full_name, party)").eq("conversation_id", conversationId)
    .not("status", "in", "(done,cancelled)").order("created_at", { ascending: false }).limit(5);
  if (!jobs?.length) return null;
  const names = new Set(jobs.map((j) => j.vendor as unknown as { full_name: string | null; party: string } | null)
    .filter((v) => v?.party === "tech").map((v) => (v!.full_name ?? "").trim().toLowerCase()).filter(Boolean));
  const ids = new Set(jobs.map((j) => j.assigned_tech).filter(Boolean));
  const { data: people } = await db.from("staff").select("id, full_name, role").eq("active", true).eq("role", "tech");
  const staff = (people ?? []).filter((p) => ids.has(p.id) || names.has(p.full_name.trim().toLowerCase())).map((p) => p.id as string);
  return staff.length ? { jobId: jobs[0]!.id, staff } : null;
}

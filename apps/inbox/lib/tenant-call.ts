import type { SupabaseClient } from "@supabase/supabase-js";
import { twilioClient } from "./twilio";
import { prettyPhone, realPhone } from "./format";
import { logJob } from "./job-log";
import { firstName } from "./visit-talk";

/** The company's own number, as the last call to it was dialled. */
export async function companyLine(db: SupabaseClient): Promise<string | null> {
  const { data } = await db.from("calls").select("line").not("line", "is", null)
    .order("created_at", { ascending: false }).limit(1).maybeSingle();
  return (data?.line as string | null) ?? null;
}

/**
 * Call the tenant from the company number.
 *
 * "Tenant communication should stay in our platform from our number" (the
 * owner, 30 December 2026). The person's own phone rings first; when they
 * press 1 it is joined to the tenant, who sees the company number. Neither is
 * given the other's, and who called and whether it was answered go in the
 * work order's history.
 */
export async function callTenant(
  db: SupabaseClient, jobId: string,
  by: { phone: string | null; name: string | null; staffId?: string }, base: string,
): Promise<{ said: string } | { error: string }> {
  const { data: job, error } = await db.from("work_orders")
    .select("id, conversation_id, conversations(contact_id, contacts(full_name, phone))").eq("id", jobId).maybeSingle();
  if (error) return { error: error.message };
  const convo = job?.conversations as unknown as
    { contact_id: string; contacts: { full_name: string | null; phone: string | null } | null } | null;
  const tenant = realPhone(convo?.contacts?.phone ?? null);
  if (!job || !convo || !tenant) return { error: "There is no phone number on file for the tenant." };
  const mine = realPhone(by.phone);
  if (!mine) return { error: "Your mobile number is not on file, so your phone cannot be called. Ask the office to add it." };
  const line = await companyLine(db);
  if (!line) return { error: "The company number could not be found. Please call the office." };

  const who = firstName(convo.contacts?.full_name) || "the tenant", me = by.name ?? "Someone";
  const { data: call, error: callError } = await db.from("calls").insert({
    direction: "outbound", contact_id: convo.contact_id, conversation_id: job.conversation_id,
    initiated_by: by.staffId ?? null, line,
  }).select("id").single();
  if (callError || !call) return { error: "The call did not start. Please try again." };
  try {
    const q = new URLSearchParams({ c: call.id, j: jobId, w: me });
    const leg = await twilioClient().calls.create({
      to: mine, from: line, url: `${base}/api/twilio/voice/out?${q}`, method: "POST", timeout: 25,
    });
    await db.from("calls").update({ twilio_call_sid: leg.sid }).eq("id", call.id);
  } catch (e) {
    console.error("tenant call did not start", e instanceof Error ? e.message : e);
    await db.from("calls").update({ ended_at: new Date().toISOString() }).eq("id", call.id);
    return { error: `The call did not start. Please call the office at ${prettyPhone(line)}.` };
  }
  await logJob(db, jobId, "note", `${me} started a call to ${who} from the company number`,
    { staffId: by.staffId, name: by.name });
  return { said: `Your phone is ringing. Answer it and press 1 to reach ${who}.` };
}

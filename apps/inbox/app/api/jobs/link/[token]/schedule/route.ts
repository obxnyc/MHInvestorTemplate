import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { pushToTeam } from "@/lib/push";
import { logJob } from "@/lib/job-log";
import { onJob } from "@/lib/on-job";
import { jobTitle } from "@/lib/desk";
import { OFF } from "@/lib/visit-talk";

export const runtime = "nodejs";

/**
 * A vendor saying when they are going, from their own link.
 *
 * The office's next question after sending somebody is always "when", and it
 * was always a phone call. The token names the vendor and the job must be
 * theirs, the same two checks as finishing one.
 */
export async function POST(req: Request, ctx: { params: Promise<{ token: string }> }) {
  const { token } = await ctx.params;
  const missing = NextResponse.json({ error: "not found" }, { status: 404 });
  if (!token || token.length < 32) return missing;

  const db = supabaseAdmin();
  const { data: vendor } = await db.from("contacts")
    .select("id, full_name").eq("jobs_token", token).maybeSingle();
  if (!vendor) return missing;

  const { jobId, when } = await req.json().catch(() => ({}));
  const at = Date.parse(String(when ?? ""));
  const now = Date.now();
  if (Number.isNaN(at) || at < now - 3600e3 || at > now + 180 * 864e5) {
    return NextResponse.json({ error: "Pick a day and time that is still to come." }, { status: 400 });
  }

  if (!(await onJob(db, String(jobId ?? ""), vendor.id))) return missing;

  /* The tenant cancelled. "Dana or we need to confirm that window or nothing
     gets scheduled" -- so not with a time of our own either. */
  const { data: ask } = await db.from("visit_requests").select("step")
    .eq("work_order_id", String(jobId)).in("step", OFF).maybeSingle();
  if (ask) {
    return NextResponse.json({ error: "The tenant cancelled this visit. Please call the office before going." }, { status: 409 });
  }

  const iso = new Date(at).toISOString();
  const { data: job, error } = await db.from("work_orders")
    .update({ scheduled_for: iso, follow_up_at: null, status: "scheduled" })
    .eq("id", String(jobId ?? ""))
    .in("status", ["new", "assigned", "accepted", "scheduled", "in_progress", "needs_parts"])
    .select("id, summary, detail, conversation_id").maybeSingle();
  if (error) {
    console.error("vendor schedule failed", error);
    return NextResponse.json({ error: "That did not save. Try again." }, { status: 500 });
  }
  if (!job) return missing;

  const name = vendor.full_name || "The vendor";
  const said = new Date(at).toLocaleString("en-US", {
    timeZone: "America/New_York", weekday: "short", month: "short", day: "numeric",
    hour: "numeric", minute: "2-digit",
  });
  await logJob(db, job.id, "scheduled", `${name} says they are going ${said}`, { name });

  const { data: convo } = job.conversation_id
    ? await db.from("conversations").select("team_id").eq("id", job.conversation_id).maybeSingle()
    : { data: null };
  await pushToTeam(convo?.team_id ?? null, {
    title: `${name} is going ${said}`,
    body: jobTitle(job.summary, job.detail),
    url: `/jobs?job=${job.id}`, tag: `visit-${job.id}`,
    ...(job.conversation_id ? { conversationId: job.conversation_id } : {}),
  });
  return NextResponse.json({ ok: true, said });
}

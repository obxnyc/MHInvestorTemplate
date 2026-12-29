import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { keepPhotos } from "@/lib/job-photos";
import { onJob } from "@/lib/on-job";
import { pushToTeam } from "@/lib/push";
import { logJob } from "@/lib/job-log";

export const runtime = "nodejs";

/**
 * A contractor marking a job finished.
 *
 * Authenticated by the token in the URL and nothing else, so every step treats
 * it as a bearer credential: the token identifies a vendor, and the job is then
 * required to belong to THAT vendor. Without that second check, anyone holding
 * any vendor link could close anyone's job by guessing an id.
 */
export async function POST(req: Request, ctx: { params: Promise<{ token: string }> }) {
  const { token } = await ctx.params;
  if (!token || token.length < 32) {
    return NextResponse.json({ error: "not found" }, { status: 404 });
  }

  const db = supabaseAdmin();
  const { data: vendor } = await db
    .from("contacts").select("id, full_name").eq("jobs_token", token).maybeSingle();
  if (!vendor) return NextResponse.json({ error: "not found" }, { status: 404 });

  const form = await req.formData();
  const jobId = String(form.get("jobId") ?? "");
  const waiver = String(form.get("waiver") ?? "").trim();

  // Real, theirs or shared with them, and open.
  const { data: job } = await db
    .from("work_orders")
    .select("id, conversation_id, summary, completion_photos, status")
    .eq("id", jobId).maybeSingle();
  if (!job || !(await onJob(db, jobId, vendor.id))) return NextResponse.json({ error: "not found" }, { status: 404 });
  if (job.status === "done") {
    return NextResponse.json({ error: "That job is already closed." }, { status: 409 });
  }

  const photos = form.getAll("photos").filter((f): f is File => f instanceof File && f.size > 0);
  if (!photos.length && waiver.length < 10) {
    return NextResponse.json(
      { error: "Add a photo of the finished work, or say why there isn't one." },
      { status: 400 },
    );
  }

  const kept = await keepPhotos(db, job.id, photos);
  if ("error" in kept) return NextResponse.json({ error: kept.error }, { status: kept.status });
  const paths = kept.paths;

  const { error } = await db.from("work_orders").update({
    completion_photos: [...(job.completion_photos ?? []), ...paths],
    completion_waiver: paths.length ? null : waiver,
    status: "done",
    completed_at: new Date().toISOString(),
  }).eq("id", job.id);
  if (error) {
    // The database refuses `done` with no photo and no reason. If that fires,
    // it means this route let something through that it should not have.
    console.error("closing work order failed", error);
    return NextResponse.json({ error: "Couldn't close the job. Call the office." }, { status: 500 });
  }

  await logJob(db, job.id, "done",
    `${vendor.full_name || "The vendor"} marked it finished`
      + (paths.length ? ` with ${paths.length} photo${paths.length === 1 ? "" : "s"}` : `: ${waiver}`),
    { name: vendor.full_name });

  // The office finds out because the job closed, not because someone happened
  // to check. A repair nobody knows is finished is still an open repair.
  if (job.conversation_id) {
    const { data: convo } = await db
      .from("conversations").select("team_id").eq("id", job.conversation_id).maybeSingle();
    await pushToTeam(convo?.team_id ?? null, {
      title: `${vendor.full_name || "A vendor"} finished a job`,
      body: job.summary,
      url: `/jobs?job=${job.id}`,
      tag: `done-${job.id}`,
      conversationId: job.conversation_id,
    });
  }

  return NextResponse.json({ ok: true });
}

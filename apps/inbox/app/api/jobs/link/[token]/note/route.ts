import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { pushToTeam } from "@/lib/push";
import { logJob } from "@/lib/job-log";
import { jobTitle } from "@/lib/desk";
import { keepPhotos } from "@/lib/job-photos";
import { onJob } from "@/lib/on-job";

export const runtime = "nodejs";

/** A note or photos from the person working on it, without finishing it.
 *  Kept under their own name, which is why two people have two links. */
export async function POST(req: Request, ctx: { params: Promise<{ token: string }> }) {
  const { token } = await ctx.params;
  const no = (error: string, status = 400) => NextResponse.json({ error }, { status });
  if (!token || token.length < 32) return no("not found", 404);

  const db = supabaseAdmin();
  const { data: vendor } = await db.from("contacts")
    .select("id, full_name").eq("jobs_token", token).maybeSingle();
  if (!vendor) return no("not found", 404);

  const form = await req.formData().catch(() => null);
  if (!form) return no("Try again.");
  const jobId = String(form.get("jobId") ?? "");
  const note = String(form.get("note") ?? "").trim().slice(0, 1500);
  const photos = form.getAll("photos").filter((f): f is File => f instanceof File && f.size > 0);
  if (!note && !photos.length) return no("Write a note or add a photo.");
  if (!(await onJob(db, jobId, vendor.id))) return no("not found", 404);

  const { data: job } = await db.from("work_orders")
    .select("id, summary, detail, status, conversation_id, completion_photos").eq("id", jobId).maybeSingle();
  if (!job) return no("not found", 404);
  if (["done", "cancelled"].includes(job.status)) return no("That work order is already closed.", 409);

  const kept = await keepPhotos(db, job.id, photos);
  if ("error" in kept) return no(kept.error, kept.status);
  if (kept.paths.length) {
    const { error } = await db.from("work_orders")
      .update({ completion_photos: [...(job.completion_photos ?? []), ...kept.paths] }).eq("id", job.id);
    if (error) return no("That did not save. Try again.", 500);
  }

  const n = kept.paths.length;
  const said = [note, n ? `${n} photo${n === 1 ? "" : "s"} added` : ""].filter(Boolean).join(" · ");
  if (!(await logJob(db, job.id, "note", said, { name: vendor.full_name }))) {
    return no("That did not save. Try again.", 500);
  }

  const { data: convo } = job.conversation_id
    ? await db.from("conversations").select("team_id").eq("id", job.conversation_id).maybeSingle()
    : { data: null };
  await pushToTeam(convo?.team_id ?? null, {
    title: `${vendor.full_name || "A vendor"}: ${jobTitle(job.summary, job.detail)}`,
    body: said.slice(0, 160), url: `/jobs?job=${job.id}`, tag: `note-${job.id}`,
    ...(job.conversation_id ? { conversationId: job.conversation_id } : {}),
  });
  return NextResponse.json({ ok: true });
}

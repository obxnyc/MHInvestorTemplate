import { NextResponse } from "next/server";
import { requireStaff, supabaseServer } from "@/lib/supabase-server";
import { belongsToProject, readNote } from "@/lib/projects";

export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * A voice note (or a typed one) from somebody on the job.
 *
 * The words come from the phone: its own speech recognition writes them down
 * while the person talks, in English or Spanish. The recording is kept
 * either way, so a note the phone could not write down is still one the
 * office can listen to -- and it says so rather than showing nothing.
 *
 * The app then reads the words for anything the scope needs. That is a
 * SUGGESTION. Nothing reaches the scope until somebody at the desk presses
 * Add to scope.
 */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const me = await requireStaff();
  if (!me) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const { id } = await ctx.params;
  const body = await req.json().catch(() => ({}));

  const audio = body.audioPath ? String(body.audioPath) : null;
  if (audio && !belongsToProject(audio, id)) {
    return NextResponse.json({ error: "That recording is not this project's." }, { status: 400 });
  }
  const transcript = String(body.transcript ?? "").trim().slice(0, 8000) || null;
  if (!audio && !transcript) return NextResponse.json({ error: "Say or type something first." }, { status: 400 });

  const db = await supabaseServer();
  const { data: project } = await db.from("projects")
    .select("id, title, properties(name)").eq("id", id).maybeSingle();
  if (!project) return NextResponse.json({ error: "That project is not on file." }, { status: 404 });

  const room = String(body.room ?? "").trim().slice(0, 60) || null;
  const reading = transcript
    ? await readNote(transcript, `Project: ${project.title}.${room ? ` Room: ${room}.` : ""}`)
    : null;

  const { data, error } = await db.from("project_notes").insert({
    project_id: id,
    item_id: body.itemId ? String(body.itemId) : null,
    room,
    kind: audio ? "voice" : "text",
    audio_path: audio,
    transcript,
    lang: reading?.language ?? (body.lang === "es" ? "es" : body.lang === "en" ? "en" : null),
    english: reading && reading.language !== "en" ? reading.english || null : null,
    suggestion: reading ? { summary: reading.summary, lines: reading.lines } : null,
    author: me.id,
  }).select("id").single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ id: data.id, read: Boolean(reading) });
}

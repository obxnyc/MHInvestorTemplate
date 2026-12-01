import { NextResponse } from "next/server";
import { randomBytes } from "node:crypto";
import { requireStaff, supabaseServer } from "@/lib/supabase-server";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { BUCKET } from "@/lib/media";
import { UPLOAD_TYPES, baseType, projectPrefix } from "@/lib/projects";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Permission to put one file in this project's folder.
 *
 * The file itself goes straight from the phone to storage. A server function
 * here refuses a body of more than about four megabytes, and a minute of
 * phone video is a hundred -- so the server hands out a one-time upload
 * address and never touches the bytes.
 *
 * The time in the name is the server's, taken when permission was given.
 */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const me = await requireStaff();
  if (!me) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const { id } = await ctx.params;
  const body = await req.json().catch(() => ({}));

  const type = baseType(body.type);
  const rule = UPLOAD_TYPES[type];
  if (!rule) return NextResponse.json({ error: "That kind of file cannot be added here." }, { status: 400 });
  const bytes = Number(body.bytes ?? 0);
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return NextResponse.json({ error: "Nothing came through. Try again." }, { status: 400 });
  }
  if (bytes > rule.max) {
    const mb = Math.round(rule.max / 1e6);
    return NextResponse.json({
      error: rule.kind === "video"
        ? `That video is too long. Keep videos under ${mb} MB, about two minutes.`
        : `That file is too big. The limit is ${mb} MB.`,
    }, { status: 400 });
  }

  // The person must be able to read the project, or it does not exist for them.
  const db = await supabaseServer();
  const { data: project } = await db.from("projects").select("id").eq("id", id).maybeSingle();
  if (!project) return NextResponse.json({ error: "That project is not on file." }, { status: 404 });

  const path = `${projectPrefix(id)}${Date.now()}-${randomBytes(4).toString("hex")}.${rule.ext}`;
  const { data, error } = await supabaseAdmin().storage.from(BUCKET).createSignedUploadUrl(path);
  if (error || !data) {
    console.error("project upload url failed", error);
    return NextResponse.json({ error: "Could not get ready to upload. Try again." }, { status: 500 });
  }
  return NextResponse.json({ path: data.path, token: data.token, kind: rule.kind });
}

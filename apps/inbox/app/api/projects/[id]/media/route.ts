import { NextResponse } from "next/server";
import { requireStaff, supabaseServer } from "@/lib/supabase-server";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { BUCKET } from "@/lib/media";
import { belongsToProject } from "@/lib/projects";

export const runtime = "nodejs";

/** File a photo or video that has finished uploading. Refused unless the file
 *  is really there, under this project's own folder: a row pointing at
 *  nothing is a photo the office goes looking for and never finds. */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const me = await requireStaff();
  if (!me) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const { id } = await ctx.params;
  const body = await req.json().catch(() => ({}));

  const path = String(body.path ?? "");
  if (!belongsToProject(path, id)) {
    return NextResponse.json({ error: "That file is not this project's." }, { status: 400 });
  }
  const kind = body.kind === "video" ? "video" : body.kind === "photo" ? "photo" : null;
  if (!kind) return NextResponse.json({ error: "Is this a photo or a video?" }, { status: 400 });
  const stage = ["before", "during", "after"].includes(body.stage) ? body.stage : "during";

  const folder = path.slice(0, path.lastIndexOf("/"));
  const name = path.slice(path.lastIndexOf("/") + 1);
  const { data: found } = await supabaseAdmin().storage.from(BUCKET).list(folder, { search: name, limit: 1 });
  if (!found?.some((f) => f.name === name)) {
    return NextResponse.json({ error: "The upload did not finish. Try again." }, { status: 400 });
  }

  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
  const db = await supabaseServer();
  const { data, error } = await db.from("project_media").insert({
    project_id: id,
    item_id: body.itemId ? String(body.itemId) : null,
    room: String(body.room ?? "").trim().slice(0, 60) || null,
    stage, kind, path,
    bytes: num(body.bytes),
    lat: num(body.lat), lng: num(body.lng),
    taken_by: me.id,
  }).select("id").single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ id: data.id });
}

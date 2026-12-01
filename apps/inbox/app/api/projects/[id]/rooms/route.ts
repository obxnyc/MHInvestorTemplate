import { NextResponse } from "next/server";
import { requireStaff, supabaseServer } from "@/lib/supabase-server";

export const runtime = "nodejs";

/** Save one room's measurements, in inches. Saved by name, so measuring the
 *  kitchen twice corrects it rather than making a second kitchen. */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const me = await requireStaff();
  if (!me) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const { id } = await ctx.params;
  const body = await req.json().catch(() => ({}));

  const name = String(body.name ?? "").trim().slice(0, 60);
  if (!name) return NextResponse.json({ error: "Which room is this?" }, { status: 400 });
  const inches = (v: unknown) => {
    if (v === null || v === undefined || v === "") return null;
    const n = Number(v);
    return Number.isFinite(n) && n > 0 && n < 12 * 200 ? Math.round(n * 4) / 4 : NaN;
  };
  const length = inches(body.lengthIn), width = inches(body.widthIn), height = inches(body.heightIn);
  if ([length, width, height].some((v) => Number.isNaN(v))) {
    return NextResponse.json({ error: "One of those measurements is not a size." }, { status: 400 });
  }

  const db = await supabaseServer();
  const { error } = await db.from("project_rooms").upsert({
    project_id: id, name,
    length_in: length, width_in: width, height_in: height,
    notes: String(body.notes ?? "").trim().slice(0, 500) || null,
    sort: Number.isInteger(body.sort) ? body.sort : 0,
    updated_by: me.id, updated_at: new Date().toISOString(),
  }, { onConflict: "project_id,name" });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}

import { NextResponse } from "next/server";
import { requireStaff, supabaseServer } from "@/lib/supabase-server";

export const runtime = "nodejs";

/** Tick a checklist item, untick it, or say it cannot be done and why.
 *
 *  "I can't do this step" is a reason sent to the office, never a silent
 *  skip: an item left undone with nothing said is how a close-out goes out
 *  with no after photos. */
export async function PATCH(req: Request, ctx: { params: Promise<{ id: string; itemId: string }> }) {
  const me = await requireStaff();
  if (!me) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const { id, itemId } = await ctx.params;
  const body = await req.json().catch(() => ({}));
  const db = await supabaseServer();

  const patch: Record<string, unknown> = {};
  if (body.done === true) {
    patch.done_at = new Date().toISOString(); patch.done_by = me.id; patch.skipped_reason = null;
  } else if (body.done === false) {
    patch.done_at = null; patch.done_by = null;
  }
  if (body.skippedReason !== undefined) {
    const why = String(body.skippedReason ?? "").trim();
    if (why && why.length < 3) return NextResponse.json({ error: "Say a little more about why." }, { status: 400 });
    patch.skipped_reason = why || null;
    if (why) { patch.done_at = null; patch.done_by = me.id; }
  }
  if (body.note !== undefined) patch.note = String(body.note).trim().slice(0, 500) || null;
  if (!Object.keys(patch).length) return NextResponse.json({ error: "Nothing to change." }, { status: 400 });

  const { data, error } = await db.from("project_items").update(patch)
    .eq("id", itemId).eq("project_id", id).select("id").maybeSingle();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  if (!data) return NextResponse.json({ error: "That item is not on this project." }, { status: 404 });
  return NextResponse.json({ ok: true });
}

import { NextResponse } from "next/server";
import { requireStaff, supabaseServer } from "@/lib/supabase-server";
import { canScope } from "@/lib/roles";

export const runtime = "nodejs";

type Line = { trade?: string; description?: string; qty?: number | null; unit?: string | null };

/**
 * The office picks a note up: Add to scope, or Keep as note. Either one marks
 * it acknowledged, which is what clears the red "not picked up" on every
 * screen.
 *
 * Add to scope takes the lines the office sends -- which start as the app's
 * suggestion and may have been corrected -- never the stored suggestion
 * unseen.
 */
export async function PATCH(req: Request, ctx: { params: Promise<{ id: string; noteId: string }> }) {
  const me = await requireStaff();
  if (!me) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  if (!canScope(me.role)) {
    return NextResponse.json({ error: "The office or maintenance staff pick up voice notes." }, { status: 403 });
  }
  const { id, noteId } = await ctx.params;
  const body = await req.json().catch(() => ({}));
  const outcome = body.outcome === "scope" ? "scope" : body.outcome === "note" ? "note" : null;
  if (!outcome) return NextResponse.json({ error: "Add to scope, or keep as a note?" }, { status: 400 });

  const db = await supabaseServer();
  const { data: note } = await db.from("project_notes")
    .select("id, ack_at").eq("id", noteId).eq("project_id", id).maybeSingle();
  if (!note) return NextResponse.json({ error: "That note is not on this project." }, { status: 404 });
  if (note.ack_at) return NextResponse.json({ error: "Somebody has already picked this note up." }, { status: 409 });

  if (outcome === "scope") {
    const lines = (Array.isArray(body.lines) ? body.lines : []) as Line[];
    const rows = lines
      .map((l) => ({
        project_id: id,
        trade: String(l.trade ?? "").trim() || null,
        description: String(l.description ?? "").trim(),
        qty: typeof l.qty === "number" && Number.isFinite(l.qty) ? l.qty : null,
        unit: String(l.unit ?? "").trim() || null,
        from_note: noteId,
        created_by: me.id,
      }))
      .filter((r) => r.description);
    if (!rows.length) return NextResponse.json({ error: "There is nothing to add to the scope." }, { status: 400 });
    const { error } = await db.from("project_scope").insert(rows);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const { error } = await db.from("project_notes")
    .update({ ack_by: me.id, ack_at: new Date().toISOString(), outcome })
    .eq("id", noteId).is("ack_at", null);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}

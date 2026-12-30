import { NextResponse } from "next/server";
import { requireStaff, supabaseServer } from "@/lib/supabase-server";
import { canScope } from "@/lib/roles";

export const runtime = "nodejs";

/** One line of a project's scope of work, typed by the office or by
 *  maintenance staff. */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const me = await requireStaff();
  if (!me) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  if (!canScope(me.role)) {
    return NextResponse.json({ error: "Only the office and maintenance staff write the scope." }, { status: 403 });
  }
  const { id } = await ctx.params;
  const body = await req.json().catch(() => ({}));

  const description = String(body.description ?? "").trim().slice(0, 500);
  if (!description) return NextResponse.json({ error: "Say what work is needed." }, { status: 400 });
  const typed = String(body.qty ?? "").replace(/,/g, "").trim();
  const qty = typed ? Number(typed) : null;
  if (qty !== null && (!Number.isFinite(qty) || qty <= 0)) {
    return NextResponse.json({ error: "The quantity needs to be a number." }, { status: 400 });
  }

  const db = await supabaseServer();
  const { error } = await db.from("project_scope").insert({
    project_id: id, description, qty,
    trade: String(body.trade ?? "").trim().slice(0, 60) || null,
    unit: String(body.unit ?? "").trim().slice(0, 30) || null,
    created_by: me.id,
  });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}

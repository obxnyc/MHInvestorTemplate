import { NextResponse } from "next/server";
import { requireStaff, supabaseServer } from "@/lib/supabase-server";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { canScope, canSeeBudget, isDesk } from "@/lib/roles";
import { isStage, signPaths } from "@/lib/projects";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/** Everything one project screen needs, in one request: a phone on one bar of
 *  signal should not be making eight. */
export async function GET(_req: Request, ctx: Ctx) {
  const me = await requireStaff();
  if (!me) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const { id } = await ctx.params;
  const db = await supabaseServer();

  const { data: project, error } = await db.from("projects")
    .select("*, properties(name, address), units(label)")
    .eq("id", id).maybeSingle();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  if (!project) return NextResponse.json({ error: "That project is not on file." }, { status: 404 });

  const [items, media, notes, scope, rooms, settings, people, mine] = await Promise.all([
    db.from("project_items").select("*").eq("project_id", id).order("phase").order("sort"),
    db.from("project_media").select("*").eq("project_id", id).order("taken_at", { ascending: false }),
    db.from("project_notes").select("*").eq("project_id", id).order("created_at", { ascending: false }),
    db.from("project_scope").select("*").eq("project_id", id).order("created_at"),
    db.from("project_rooms").select("*").eq("project_id", id).order("sort").order("name"),
    db.from("project_settings").select("office_phone").maybeSingle(),
    db.from("staff").select("id, full_name"),
    db.from("staff").select("approves_projects").eq("id", me.id).maybeSingle(),
  ]);

  // Signed with the service role: the bucket is private and the person has
  // already been established as staff who may read this project.
  const paths = [
    ...(media.data ?? []).map((m) => m.path as string),
    ...(notes.data ?? []).map((n) => n.audio_path as string).filter(Boolean),
  ];
  const urls = await signPaths(supabaseAdmin(), paths);
  const names = Object.fromEntries((people.data ?? []).map((p) => [p.id, p.full_name]));

  return NextResponse.json({
    project: canSeeBudget(me.role) ? project : { ...project, budget_cents: null },
    items: items.data ?? [],
    media: (media.data ?? []).map((m) => ({ ...m, url: urls[m.path] ?? null })),
    notes: (notes.data ?? []).map((n) => ({ ...n, url: n.audio_path ? urls[n.audio_path] ?? null : null })),
    scope: scope.data ?? [],
    rooms: rooms.data ?? [],
    officePhone: settings.data?.office_phone ?? null,
    names,
    me: {
      id: me.id,
      role: me.role,
      desk: isDesk(me.role),
      scopes: canScope(me.role),
      approves: Boolean(mine.data?.approves_projects),
    },
  });
}

/** Change one thing about a project. Which thing is the `action`. */
export async function PATCH(req: Request, ctx: Ctx) {
  const me = await requireStaff();
  if (!me) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const { id } = await ctx.params;
  const body = await req.json().catch(() => ({}));
  const admin = supabaseAdmin();

  const { data: project } = await admin.from("projects").select("id, stage").eq("id", id).maybeSingle();
  if (!project) return NextResponse.json({ error: "That project is not on file." }, { status: 404 });

  /* WHERE THE KEY IS. Anybody working on the job may say -- the man standing
     at the mailbox is the one who knows. Only these three columns move, and
     the service role writes them because the row policy keeps the rest of
     the project to the desk. */
  if (body.action === "key") {
    const where = String(body.keyLocation ?? "").trim();
    if (!where) return NextResponse.json({ error: "Say where the key is." }, { status: 400 });
    const { error } = await admin.from("projects").update({
      key_location: where.slice(0, 200), key_confirmed_by: me.id, key_confirmed_at: new Date().toISOString(),
    }).eq("id", id);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ ok: true });
  }

  if (!isDesk(me.role)) {
    return NextResponse.json({ error: "Only the office can change that." }, { status: 403 });
  }
  const db = await supabaseServer();

  if (body.action === "stage") {
    if (!isStage(body.stage)) return NextResponse.json({ error: "That is not a stage." }, { status: 400 });
    // Approval is a person's decision, and only some people's.
    if (body.stage === "approved" || (project.stage === "pre" && body.stage === "in_progress")) {
      const { data: mine } = await db.from("staff").select("approves_projects").eq("id", me.id).maybeSingle();
      if (!mine?.approves_projects) {
        return NextResponse.json({ error: "Only Cade or Sam can approve a project." }, { status: 403 });
      }
    }
    const patch: Record<string, unknown> = { stage: body.stage };
    if (body.stage === "approved") { patch.approved_by = me.id; patch.approved_at = new Date().toISOString(); }
    if (body.stage === "closed") patch.closed_at = new Date().toISOString();
    const { error } = await db.from("projects").update(patch).eq("id", id);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ ok: true });
  }

  if (body.action === "details") {
    const patch: Record<string, unknown> = {};
    if (body.title !== undefined) {
      const t = String(body.title).trim();
      if (!t) return NextResponse.json({ error: "A project needs a name." }, { status: 400 });
      patch.title = t.slice(0, 200);
    }
    if (body.crew !== undefined) patch.crew = String(body.crew).trim() || null;
    if (body.budgetDollars !== undefined) {
      const c = body.budgetDollars === "" || body.budgetDollars === null ? null : Math.round(Number(body.budgetDollars) * 100);
      if (c !== null && (!Number.isFinite(c) || c < 0)) {
        return NextResponse.json({ error: "That budget is not an amount." }, { status: 400 });
      }
      patch.budget_cents = c;
    }
    const { error } = await db.from("projects").update(patch).eq("id", id);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ ok: true });
  }

  if (body.action === "officePhone") {
    const digits = String(body.officePhone ?? "").replace(/[^\d+]/g, "");
    const { error } = await db.from("project_settings")
      .update({ office_phone: digits || null }).eq("id", true);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ ok: true });
  }

  return NextResponse.json({ error: "Nothing to change." }, { status: 400 });
}

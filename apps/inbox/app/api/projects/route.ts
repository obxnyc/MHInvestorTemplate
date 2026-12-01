import { NextResponse } from "next/server";
import { requireStaff, supabaseServer } from "@/lib/supabase-server";
import { isDesk } from "@/lib/roles";
import { itemsFor, templateById } from "@/lib/project-templates";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Every project that is not closed, newest first, with how far along its
 *  checklist is and whether anything on it is waiting for the office. */
export async function GET(req: Request) {
  const me = await requireStaff();
  if (!me) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const db = await supabaseServer();
  const closed = new URL(req.url).searchParams.get("closed") === "1";

  let q = db.from("projects")
    .select("id, code, title, type, template, stage, crew, budget_cents, key_location, created_at, property_id, unit_id, properties(name, address), units(label)")
    .order("created_at", { ascending: false }).limit(200);
  q = closed ? q.eq("stage", "closed") : q.neq("stage", "closed");
  const { data: projects, error } = await q;
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const ids = (projects ?? []).map((p) => p.id);
  const [items, notes] = ids.length
    ? await Promise.all([
        db.from("project_items").select("project_id, phase, done_at, skipped_reason").in("project_id", ids),
        db.from("project_notes").select("project_id, created_at").in("project_id", ids).is("ack_at", null),
      ])
    : [{ data: [] }, { data: [] }];

  const out = (projects ?? []).map((p) => {
    const mine = (items.data ?? []).filter((i) => i.project_id === p.id);
    const waiting = (notes.data ?? []).filter((n) => n.project_id === p.id);
    return {
      ...p,
      done: mine.filter((i) => i.done_at).length,
      total: mine.length,
      skipped: mine.filter((i) => i.skipped_reason && !i.done_at).length,
      notesWaiting: waiting.length,
      oldestNoteAt: waiting.map((n) => n.created_at).sort()[0] ?? null,
    };
  });
  return NextResponse.json({ projects: out });
}

/** Start a project from a template. The desk's job. */
export async function POST(req: Request) {
  const me = await requireStaff();
  if (!me) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  if (!isDesk(me.role)) {
    return NextResponse.json({ error: "Only the office can start a project." }, { status: 403 });
  }
  const body = await req.json().catch(() => ({}));
  const template = templateById(String(body.template ?? ""));
  if (!template) return NextResponse.json({ error: "Choose what kind of project this is." }, { status: 400 });
  const propertyId = String(body.propertyId ?? "");
  if (!propertyId) return NextResponse.json({ error: "Choose the property." }, { status: 400 });

  const db = await supabaseServer();
  const { data: place } = await db.from("properties").select("id, name").eq("id", propertyId).maybeSingle();
  if (!place) return NextResponse.json({ error: "That property is not on file." }, { status: 400 });

  let unitLabel: string | null = null;
  const unitId = body.unitId ? String(body.unitId) : null;
  if (unitId) {
    const { data: unit } = await db.from("units").select("id, label, property_id").eq("id", unitId).maybeSingle();
    if (!unit || unit.property_id !== propertyId) {
      return NextResponse.json({ error: "That home is not on this property." }, { status: 400 });
    }
    unitLabel = unit.label;
  }

  const budget = body.budgetDollars === undefined || body.budgetDollars === "" || body.budgetDollars === null
    ? null : Math.round(Number(body.budgetDollars) * 100);
  if (budget !== null && (!Number.isFinite(budget) || budget < 0)) {
    return NextResponse.json({ error: "That budget is not an amount." }, { status: 400 });
  }

  const title = String(body.title ?? "").trim()
    || [place.name, unitLabel, template.en].filter(Boolean).join(" · ");

  const { data: project, error } = await db.from("projects").insert({
    property_id: propertyId,
    unit_id: unitId,
    type: template.type,
    template: template.id,
    title,
    crew: String(body.crew ?? "").trim() || null,
    budget_cents: budget,
    key_location: String(body.keyLocation ?? "").trim() || "In the mailbox",
    created_by: me.id,
  }).select("id, code").single();
  if (error || !project) {
    return NextResponse.json({ error: error?.message ?? "The project was not saved." }, { status: 500 });
  }

  const { error: itemsError } = await db.from("project_items").insert(itemsFor(template, project.id));
  if (itemsError) {
    return NextResponse.json({
      error: `The project ${project.code} was made, but its checklist was not: ${itemsError.message}`,
      id: project.id,
    }, { status: 500 });
  }
  return NextResponse.json({ id: project.id, code: project.code });
}

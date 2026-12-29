import { NextResponse } from "next/server";
import { supabaseServer, requireStaff } from "@/lib/supabase-server";
import { signMedia } from "@/lib/media";
import { reachFor } from "@/lib/reachable";
import { helperJobs } from "@/lib/on-job";
import { askOf, jobTitle, nextStep, tradeFromText, type DeskJob } from "@/lib/desk";
import { ASKED } from "@/lib/visit-talk";
import { settleConversation } from "@/lib/receipts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** A conversation, as data.
 *
 *  Exists so that opening a thread does not mean loading a page. Everything
 *  here is read through the signed-in user's client, so row-level security
 *  decides what comes back exactly as it does when the same thread is rendered
 *  on the server -- one set of rules, not two that drift. */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const staff = await requireStaff();
  if (!staff) return NextResponse.json({ error: "not signed in" }, { status: 401 });

  const { id } = await ctx.params;
  const supabase = await supabaseServer();

  /* ASKED FOR TOLERANTLY, and the reason is written out below for the
     column that taught it the first time.
   *
   * `place_hint` arrives with migration 045. PostgREST refuses the WHOLE
   * select when one column in it is not there, so naming it here without
   * a way back meant every conversation in the application answered 404
   * and the screen said "Couldn't open that conversation" -- the same
   * fault as migration 015, in the same query, with the warning about it
   * twenty lines further down.
   *
   * One string literal each, not a base plus concatenation: the client
   * infers the row type from the text of the select, and a joined string
   * turns every field on the result into an error instead of a column. */
  const BASE = "id, category, source, status, subject, category_confidence,"
    + " closure_prompts, assigned_to, unit_id,"
    + " units(label, properties(name, color)),"
    + " contacts(id, phone, email, full_name, party, unit_id, language,"
    + " units(label, properties(name, color))), staff:assigned_to(full_name)";
  const ask = (cols: string) => supabase
    .from("conversations").select(cols).eq("id", id).maybeSingle();

  let got = await ask(`${BASE}, place_hint`);
  if (got.error) got = await ask(BASE);
  const convo = got.data as (Record<string, unknown> & {
    unit_id?: string | null; place_hint?: string | null;
  }) | null;
  if (!convo) return NextResponse.json({ error: "not found" }, { status: 404 });

  // Before reading the messages, settle anything still claiming to be
  // "Sending". The delivery receipt is a webhook and a webhook can be missed;
  // this asks Twilio directly about the ones we never heard back on. Awaited
  // on purpose -- the point is that the thread shows the truth NOW, at the
  // moment somebody is looking at the wrong answer. It costs nothing when
  // nothing is stuck, which is nearly always.
  await settleConversation(id).catch((e) =>
    console.error("could not settle delivery receipts", e));

  // Asked separately, and allowed to fail.
  //
  // This column arrives with migration 015, and putting it in the select above
  // meant that until 015 was run EVERY conversation failed to open -- one
  // unknown column takes the whole row with it. A feature waiting on a
  // migration must degrade to being absent, never to breaking the screen it
  // sits on.
  let asked: string[] = [];
  const probe = await supabase
    .from("conversations").select("asked").eq("id", id).maybeSingle();
  if (!probe.error && probe.data) asked = (probe.data as { asked?: string[] }).asked ?? [];

  // What this person already has outstanding. Whoever picks up the thread
  // should see "three open jobs, one of them late" before they type a word --
  // the alternative is answering a tenant as though nothing else is going on,
  // which is how the same repair gets reported three times.
  const unitId = (convo as { unit_id?: string | null }).unit_id
    ?? (convo.contacts as unknown as { unit_id?: string | null } | null)?.unit_id
    ?? null;
  const contactId = (convo.contacts as unknown as { id?: string } | null)?.id ?? null;

  /** Jobs they are on alongside somebody else. */
  const helping = contactId ? await helperJobs(supabase, contactId) : [];

  const jobsQuery = supabase
    .from("work_orders")
    .select("id, summary, detail, status, urgency, due_at, follow_up_at, scheduled_for, visit_ends_at, created_at, completed_at, unit_id, trade_id, assigned_vendor, assigned_tech, conversation_id, vendor:assigned_vendor(id, full_name), tech:assigned_tech(full_name), units(label, properties(name))")
    .not("status", "in", "(done,cancelled)")
    .order("urgency").order("created_at");

  const [{ data: messages }, { data: notes }, { data: reads }, { data: jobs }, { data: doing }, { data: trades }] =
    await Promise.all([
    supabase.from("messages")
      .select("id, direction, body, body_en, lang, status, channel, created_at, media_paths, staff:sent_by(full_name)")
      .eq("conversation_id", id).order("created_at"),
    // `kind` arrives with migration 022 and `media_paths` with 026, and both
    // are asked for tolerantly: a column that is not there yet must not take
    // the whole thread down with it. Each fallback drops one column and asks
    // again, so a half-migrated database shows a thread missing a feature
    // rather than a thread missing entirely.
    notesQuery(supabase, id),
    // Who has seen this thread, and how far down. A message is "read by" every
    // person whose last read is at or after it -- one timestamp each, rather
    // than a row per person per message for a distinction nobody uses.
    supabase.from("conversation_reads")
      .select("staff_id, last_read_at, staff:staff_id(full_name)")
      .eq("conversation_id", id),
    // By unit where we know it, so a tenant's open work follows them across
    // every thread they ever open. By conversation otherwise, which is the
    // best that can be done for a number not yet tied to an address.
    unitId ? jobsQuery.eq("unit_id", unitId) : jobsQuery.eq("conversation_id", id),
    // Separately: the jobs this person is doing, as opposed to the jobs at
    // their address. A plumber's thread had neither -- he has no unit and the
    // job belongs to the tenant's conversation -- so his own thread showed
    // nothing about the work he was standing in front of.
    contactId
      ? supabase.from("work_orders")
          .select("id, summary, detail, status, due_at, scheduled_for, conversation_id, units(label, properties(name)), contacts:conversation_id(id)")
          .or([`assigned_vendor.eq.${contactId}`,
            ...(helping.length ? [`id.in.(${helping.join(",")})`] : [])].join(",")).not("status", "in", "(done,cancelled)")
          .order("due_at", { ascending: true, nullsFirst: false })
      : Promise.resolve({ data: [] as unknown[] }),
    supabase.from("trades").select("id, label"),
  ]);
  const { data: cancels } = jobs?.length
    ? await supabase.from("visit_requests").select("work_order_id, step, asked_at, want_from, want_to, visit_at, confirmed")
        .in("work_order_id", jobs.map((j) => j.id)).in("step", ASKED)
    : { data: [] };
  const asks = new Map((cancels ?? []).map((a) => [a.work_order_id as string, askOf(a)]));
  const kind = new Map((trades ?? []).map((t) => [t.id as string, t.label as string]));

  // One signing call for the whole thread rather than one per picture: each is
  // a round trip, and a thread with a dozen photos would otherwise spend a
  // second doing nothing else.
  /* HOW A REPLY WOULD GO OUT, worked out here so the screen can say it
     before somebody types. A request from Rent Manager has no number and
     used to fail only after the send. */
  const reach = reachFor(convo.contacts as unknown as
    { phone?: string | null; email?: string | null } | null);

  const signed = await signMedia(supabase, [
    ...(messages ?? []).flatMap((m) => (m.media_paths ?? []) as string[]),
    ...(notes ?? []).flatMap((n) => ((n as { media_paths?: string[] }).media_paths ?? [])),
  ]);

  return NextResponse.json({
    reach,
    convo: { ...convo, asked },
    messages: messages ?? [],
    notes: notes ?? [],
    media: Object.fromEntries(signed),
    reads: (reads ?? []).map((r) => ({
      staffId: r.staff_id,
      at: r.last_read_at,
      name: (r.staff as unknown as { full_name: string } | null)?.full_name ?? "Someone",
    })),
    jobs: (jobs ?? []).map((j) => ({
      id: j.id, summary: j.summary, status: j.status, dueAt: j.due_at,
      title: jobTitle(j.summary, j.detail), here: j.conversation_id === id,
      trade: kind.get(j.trade_id ?? tradeFromText(j.summary, j.detail) ?? "") ?? null,
      where: placed(j.units),
      ...stepOf(j, asks.get(j.id)),
      // Who is actually doing it, and where to go to read what they said.
      // Without this the plumber's half of the job lived in a thread with no
      // way to reach it from the job.
      who: (j.vendor as unknown as { full_name: string } | null)?.full_name
        ?? (j.tech as unknown as { full_name: string } | null)?.full_name ?? null,
      whoId: (j.vendor as unknown as { id: string } | null)?.id ?? null,
    })),
    // The jobs this person is carrying out, for a vendor's own thread.
    doing: ((doing ?? []) as Record<string, unknown>[]).map((j) => {
      const unit = j.units as unknown as
        { label: string; properties: { name: string } | null } | null;
      return {
        id: j.id as string,
        summary: jobTitle(j.summary as string, j.detail as string | null),
        scheduledFor: (j.scheduled_for ?? null) as string | null,
        status: j.status as string,
        dueAt: (j.due_at ?? null) as string | null,
        conversationId: (j.conversation_id ?? null) as string | null,
        where: placed(unit),
      };
    }),
    me: staff.id,
    meName: staff.full_name,
  });
}

/** The home a job is at. A single house is a property and a unit of one name. */
function placed(units: unknown): string | null {
  const u = units as { label: string | null; properties: { name: string } | null } | null;
  return u ? [...new Set([u.properties?.name, u.label].filter(Boolean))].join(" · ") || null : null;
}

/** Where a job has got to, in the Maintenance screen's own words, so a thread
 *  and that screen cannot describe one repair two ways. */
function stepOf(j: {
  id: string; summary: string; detail: string | null; status: string; urgency: number | null;
  unit_id: string | null; due_at: string | null; follow_up_at: string | null; scheduled_for: string | null; visit_ends_at: string | null;
  created_at: string; completed_at: string | null; conversation_id: string | null;
  assigned_vendor: string | null; assigned_tech: string | null; vendor: unknown; tech: unknown;
}, ask?: DeskJob["ask"]) {
  const step = nextStep({
    id: j.id, summary: j.summary, detail: j.detail, status: j.status, urgency: j.urgency ?? 3,
    tradeId: null, unitId: j.unit_id, propertyId: null, marketId: null, where: null,
    vendorId: j.assigned_vendor, staffId: j.assigned_tech,
    who: (j.vendor as { full_name: string } | null)?.full_name
      ?? (j.tech as { full_name: string } | null)?.full_name ?? null,
    scheduledFor: j.scheduled_for, dueAt: j.due_at, createdAt: j.created_at,
    completedAt: j.completed_at, assignedAt: null, partsAt: null, followUpAt: j.follow_up_at, finding: null, tenantToldAt: null,
    conversationId: j.conversation_id, threadOpen: true, visitEndsAt: j.visit_ends_at, ask,
  });
  return { say: step.say, yours: step.tab === "you" };
}

/** The notes on a conversation, asked for as richly as the database allows.
 *
 *  Written as a cascade rather than one query with a shrug because there are
 *  two independent migrations in play and a deployment can be sitting on
 *  either side of each. Dropping straight from "everything" to "the bare
 *  minimum" would lose `kind` on a database that has had it since 022 merely
 *  because 026 has not been run -- and `kind` is what keeps forty logged
 *  actions from burying three real notes. */
async function notesQuery(
  supabase: Awaited<ReturnType<typeof supabaseServer>>, id: string,
) {
  const ask = (cols: string) => supabase.from("notes")
    .select(cols).eq("conversation_id", id).order("created_at");

  for (const cols of [
    "id, body, created_at, kind, media_paths, staff:author_id(full_name)",
    "id, body, created_at, kind, staff:author_id(full_name)",
    "id, body, created_at, staff:author_id(full_name)",
  ]) {
    const r = await ask(cols);
    if (!r.error) return r;
  }
  return ask("id, body, created_at, staff:author_id(full_name)");
}

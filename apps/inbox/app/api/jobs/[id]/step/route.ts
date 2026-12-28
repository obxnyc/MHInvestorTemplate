import { NextResponse } from "next/server";
import { requireStaff, supabaseServer } from "@/lib/supabase-server";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { publicBase } from "@/lib/twilio";
import { isDesk } from "@/lib/roles";
import { pushToStaff } from "@/lib/push";
import { jobsLink } from "@/lib/dispatch";
import { textVendor } from "@/lib/text-vendor";
import { logJob } from "@/lib/job-log";
import { jobTitle, jobWords } from "@/lib/desk";
import { urgencyFromText } from "@/lib/jobs";
import { KEPT_WHOLE } from "@/lib/split";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const no = (error: string, status = 400) => NextResponse.json({ error }, { status });
const day = (iso: string) => new Date(iso).toLocaleString("en-US", {
  timeZone: "America/New_York", weekday: "short", month: "short", day: "numeric",
  hour: "numeric", minute: "2-digit",
});
const LEVEL: Record<number, string> = {
  1: "Emergency", 2: "Urgent", 3: "Normal", 4: "When convenient", 5: "Whenever",
};
const CLOSED = ["done", "cancelled"];

/** A real instant, or null. Anything else is refused rather than guessed. */
function instant(v: unknown): string | null | undefined {
  if (v === null || v === undefined || v === "") return null;
  const t = Date.parse(String(v));
  return Number.isNaN(t) ? undefined : new Date(t).toISOString();
}

/**
 * Move a job along by one step, and write down that it happened.
 *
 * One route and not eight, so every step is allowed, checked and recorded the
 * same way. Nothing here texts anybody unless the request carries the words
 * the office approved: `assign` with `tell: "text"`.
 */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const me = await requireStaff();
  if (!me) return no("not signed in", 401);
  if (!isDesk(me.role)) return no("not allowed", 403);

  const { id } = await ctx.params;
  const b = await req.json().catch(() => ({})) as Record<string, unknown>;
  const db = supabaseAdmin();

  const { data: job, error: readError } = await (await supabaseServer()).from("work_orders")
    .select("id, summary, detail, status, unit_id, conversation_id, source_message, created_at, assigned_vendor, assigned_tech, scheduled_for, due_at, trade_id, reported_photos, completion_photos")
    .eq("id", id).maybeSingle();
  if (readError) return no(readError.message, 500);
  if (!job) return no("That job is not there any more.", 404);

  const by = { staffId: me.id, name: me.full_name as string };
  const save = async (patch: Record<string, unknown>) => {
    const { error } = await db.from("work_orders").update(patch).eq("id", id);
    return error?.message ?? null;
  };
  const text = (k: string) => String(b[k] ?? "").trim();
  const ok = (extra: Record<string, unknown> = {}) => NextResponse.json({ ok: true, ...extra });
  const shut = CLOSED.includes(job.status);
  const action = String(b.action ?? "");

  if (shut && !["reopen", "note", "wrap"].includes(action)) {
    return no("This job is already closed. Reopen it first.", 409);
  }

  switch (action) {
    case "assign": {
      const kind = b.toKind, toId = text("toId");
      if ((kind !== "staff" && kind !== "contact") || !toId) return no("Pick who is going.");
      const when = instant(b.when);
      if (when === undefined) return no("That is not a date.");
      const tradeId = text("tradeId") || job.trade_id;
      const wantsText = b.tell === "text";
      const words = text("text");
      if (wantsText && kind !== "contact") return no("Staff are notified in the app, not by text.");
      if (wantsText && words.length < 10) return no("Write what the text should say.");

      const { data: person } = kind === "contact"
        ? await db.from("contacts").select("id, full_name, company, phone")
            .eq("id", toId).eq("party", "vendor").maybeSingle()
        : await db.from("staff").select("id, full_name").eq("id", toId)
            .eq("active", true).maybeSingle();
      if (!person) return no("They are not on file any more. Refresh and pick again.", 404);
      const name = person.full_name || (person as { company?: string | null }).company || "them";

      /* TAKEN BEFORE IT IS TEXTED, and only from the state it was read in.
         Two presses, or two people, would otherwise send two vendors to one
         house. If the text then fails the job goes back to how it was, so
         "assigned" never means "nobody told them". */
      const before = {
        assigned_vendor: job.assigned_vendor, assigned_tech: job.assigned_tech,
        status: job.status, scheduled_for: job.scheduled_for, trade_id: job.trade_id,
      };
      let claim = db.from("work_orders").update({
        assigned_vendor: kind === "contact" ? toId : null,
        assigned_tech: kind === "staff" ? toId : null,
        trade_id: tradeId || null,
        scheduled_for: when, status: when ? "scheduled" : "assigned",
      }).eq("id", id).eq("status", job.status);
      claim = job.assigned_vendor ? claim.eq("assigned_vendor", job.assigned_vendor)
        : claim.is("assigned_vendor", null);
      claim = job.assigned_tech ? claim.eq("assigned_tech", job.assigned_tech)
        : claim.is("assigned_tech", null);
      const { data: took, error } = await claim.select("id");
      if (error) return no(error.message, 500);
      if (!took?.length) return no("Somebody just changed this job. Take another look.", 409);

      if (wantsText) {
        const base = publicBase(req);
        const link = await jobsLink(db, toId, base);
        const sent = await textVendor(db, {
          contactId: toId, phone: (person as { phone?: string | null }).phone ?? null,
          text: link ? `${words}\n\nYour jobs, photos and invoices: ${link}` : words,
          staffId: me.id, base,
        });
        if (!sent.ok) {
          const { error: backError } = await db.from("work_orders").update(before).eq("id", id);
          return no(backError
            ? `${sent.error} ${name} is still shown on the job and has not been told.`
            : `${sent.error} The job has not been given to ${name}.`, 502);
        }
        await logJob(db, id, "vendor_texted", `Texted ${name}`, by);
      } else {
        await logJob(db, id, kind === "staff" ? "assigned" : "vendor_told",
          kind === "staff" ? `Given to ${name}` : `${name} has it, told directly`, by);
      }
      if (when) await logJob(db, id, "scheduled", `${name} is going ${day(when)}`, by);
      if (kind === "staff" && toId !== me.id) {
        await pushToStaff([toId], {
          title: `${me.full_name} gave you a job`,
          body: jobTitle(job.summary, job.detail).slice(0, 140),
          url: `/jobs?job=${id}`, tag: `job-${id}`,
        });
      }
      return ok({ said: wantsText ? `${name} has been texted.` : `${name} has the job.` });
    }

    case "unassign": {
      const err = await save({ assigned_vendor: null, assigned_tech: null,
        scheduled_for: null, status: "new" });
      if (err) return no(err, 500);
      await logJob(db, id, "unassigned", "Taken off whoever had it", by);
      return ok({ said: "Nobody has it now." });
    }

    case "schedule": {
      const when = instant(b.when);
      if (!when) return no("Pick a day and time.");
      if (!job.assigned_vendor && !job.assigned_tech) return no("Choose who goes first.");
      const err = await save({ scheduled_for: when, status: "scheduled" });
      if (err) return no(err, 500);
      await logJob(db, id, "scheduled", `Visit set for ${day(when)}`, by);
      return ok({ said: `Set for ${day(when)}.` });
    }

    case "parts": {
      const what = text("note");
      /* The visit is over; a new one is set when the part arrives. */
      const err = await save({ status: "needs_parts", scheduled_for: null, due_at: null });
      if (err) return no(err, 500);
      await logJob(db, id, "parts", what ? `Waiting on parts: ${what}` : "Waiting on parts", by);
      return ok({ said: "Marked as waiting on parts." });
    }

    case "done": {
      const how = text("note");
      const photos = (job.completion_photos ?? []).length > 0;
      if (!photos && how.length < 10) {
        return no("Add a photo of the finished work, or write a sentence on how you know it is done.");
      }
      /* WHO DID IT AND WHEN, in the same press. A repair arranged by phone is
         often over before anybody opens this screen, and making the office
         assign, book and then finish it is three steps to say one thing. */
      const when = instant(b.when);
      if (when === undefined) return no("That is not a date.");
      if (when && Date.parse(when) > Date.now() + 6e4) {
        return no("That day has not happened yet. Set it as the visit instead.");
      }
      const kind = b.toKind, toId = text("toId");
      let who: Record<string, unknown> = {}, name = "";
      if (toId && (kind === "staff" || kind === "contact")) {
        const { data: person } = kind === "contact"
          ? await db.from("contacts").select("full_name, company")
              .eq("id", toId).eq("party", "vendor").maybeSingle()
          : await db.from("staff").select("full_name").eq("id", toId).maybeSingle();
        if (!person) return no("They are not on file any more. Refresh and pick again.", 404);
        name = person.full_name || (person as { company?: string | null }).company || "";
        who = { assigned_vendor: kind === "contact" ? toId : null,
                assigned_tech: kind === "staff" ? toId : null,
                ...(text("tradeId") ? { trade_id: text("tradeId") } : {}) };
      }
      const err = await save({ ...who, status: "done",
        completed_at: when ?? new Date().toISOString(),
        ...(photos ? {} : { completion_waiver: how }) });
      if (err) return no(err, 500);
      await logJob(db, id, "done", [name && `${name} did it`, when && `on ${day(when).replace(/, [^,]*$/, "")}`,
        how || "Finished, with photos"].filter(Boolean).join(". ").replace(". on ", " on "), by);
      return ok({ said: "Finished." });
    }

    case "cancel": {
      const why = text("note");
      if (why.length < 3) return no("Say why it is not needed.");
      const err = await save({ status: "cancelled", completed_at: new Date().toISOString() });
      if (err) return no(err, 500);
      await logJob(db, id, "cancelled", why, by);
      return ok({ said: "Cancelled. You can reopen it from Finished." });
    }

    case "combine": {
      /* ONE REPAIR WRITTEN DOWN TWICE. This one is kept. The other is closed
         as cancelled, never deleted, so Reopen puts it back. */
      const otherId = text("otherId");
      if (!otherId || otherId === id) return no("Pick the other ticket.");
      const { data: other } = await db.from("work_orders")
        .select("id, summary, detail, status, unit_id, conversation_id, assigned_vendor, assigned_tech, scheduled_for, due_at, trade_id, reported_photos, completion_photos")
        .eq("id", otherId).maybeSingle();
      if (!other || CLOSED.includes(other.status)) return no("That ticket is already closed.", 409);
      if (!job.unit_id || other.unit_id !== job.unit_id) return no("Those are at two different homes.");

      const free = !job.assigned_vendor && !job.assigned_tech
        && Boolean(other.assigned_vendor || other.assigned_tech);
      const union = (a: string[] | null, c: string[] | null) => [...new Set([...(a ?? []), ...(c ?? [])])];
      const err = await save({
        ...(free ? { assigned_vendor: other.assigned_vendor, assigned_tech: other.assigned_tech,
                     status: other.status } : {}),
        scheduled_for: job.scheduled_for ?? other.scheduled_for,
        due_at: job.due_at ?? other.due_at,
        trade_id: job.trade_id ?? other.trade_id,
        reported_photos: union(job.reported_photos, other.reported_photos),
        completion_photos: union(job.completion_photos, other.completion_photos),
      });
      if (err) return no(err, 500);
      const { error: shutError } = await db.from("work_orders")
        .update({ status: "cancelled", completed_at: new Date().toISOString() }).eq("id", otherId);
      if (shutError) return no(`The second ticket could not be closed: ${shutError.message}`, 500);

      /* What somebody typed on it is the part worth keeping. */
      const typed = other.detail && !/Issue(?: Title)?:/i.test(other.detail) ? other.detail.trim() : "";
      await logJob(db, id, "note",
        `Combined with a second ticket for the same repair${typed ? `, which said: ${typed}` : "."}`, by);
      await logJob(db, otherId, "cancelled", "Same repair as another ticket. Combined with it.", by);
      return ok({ said: "Combined into one ticket." });
    }

    case "split": {
      /* ONE REQUEST, SEVERAL REPAIRS. This ticket keeps the first problem and
         whoever is already on it; each of the others gets a ticket of its own
         at the same home, on the same conversation, reported the same day. */
      const parts = (Array.isArray(b.parts) ? b.parts as Record<string, unknown>[] : [])
        .map((p) => ({
          // A long dash is how a Rent Manager subject marks off the address.
          title: String(p?.title ?? "").replace(/\s*—\s*/g, ", ").replace(/\s+/g, " ").trim().slice(0, 120),
          words: String(p?.words ?? "").trim().slice(0, 2000) || null,
          tradeId: String(p?.tradeId ?? "") || null,
        })).filter((p) => p.title);
      if (parts.length < 2) return no("Name at least two problems to split it.");
      if (parts.length > 5) return no("Split it into five or fewer.");
      if (parts.some((p) => p.title.length < 3)) return no("Say what each problem is.");
      if (new Set(parts.map((p) => p.title.toLowerCase())).size < parts.length) {
        return no("Two of those say the same thing. Give each its own name.");
      }
      const [first, ...rest] = parts;
      const level = (p: { title: string; words: string | null }) =>
        urgencyFromText(`${p.title}\n${p.words ?? ""}`);

      /* Only from the words it was read with, so a second press finds nothing
         left to split rather than making the tickets twice. */
      const { data: took, error } = await db.from("work_orders")
        .update({ summary: first!.title, detail: first!.words, trade_id: first!.tradeId ?? job.trade_id })
        .eq("id", id).eq("summary", job.summary).select("id");
      if (error) return no(error.message, 500);
      if (!took?.length) return no("Somebody just changed this job. Take another look.", 409);

      const { data: made, error: madeError } = await db.from("work_orders").insert(rest.map((p) => ({
        summary: p.title, detail: p.words, trade_id: p.tradeId, urgency: level(p), status: "new",
        unit_id: job.unit_id, conversation_id: job.conversation_id,
        source_message: job.source_message, created_at: job.created_at, created_by: me.id,
        // Nobody can tell which problem a photo shows, so each keeps them all.
        reported_photos: job.reported_photos ?? [],
      }))).select("id");
      if (madeError || made?.length !== rest.length) {
        const { error: backError } = await db.from("work_orders")
          .update({ summary: job.summary, detail: job.detail, trade_id: job.trade_id }).eq("id", id);
        return no(`It was not split: ${madeError?.message ?? "not every ticket was made"}.${
          backError ? " The first ticket has the new wording." : ""}`, 500);
      }

      /* The tenant's own words, whole, on every ticket. */
      const whole = [jobTitle(job.summary, job.detail), jobWords(job.summary, job.detail)]
        .filter(Boolean).join(". ");
      const story = `Split into ${parts.length} jobs: ${parts.map((p) => p.title).join("; ")}. The request said: ${whole}`;
      await Promise.all([id, ...made.map((m) => m.id as string)]
        .map((jobId) => logJob(db, jobId, "note", story, by)));
      return ok({ said: `Split into ${parts.length} jobs. Each has its own ticket.`, ids: made.map((m) => m.id) });
    }

    case "whole": {
      if (!(await logJob(db, id, "note", KEPT_WHOLE, by))) return no("That was not saved. Try again.", 500);
      return ok({ said: "Kept as one repair." });
    }

    case "reopen": {
      if (!shut) return no("It is already open.");
      const err = await save({ completed_at: null, scheduled_for: null, due_at: null,
        status: job.assigned_vendor || job.assigned_tech ? "assigned" : "new" });
      if (err) return no(err, 500);
      await logJob(db, id, "reopened", text("note") || "Reopened", by);
      return ok({ said: "Open again." });
    }

    case "wrap": {
      if (job.status !== "done") return no("It is not finished yet.");
      await logJob(db, id, "wrapped", "No message needed", by);
      return ok({ said: "Done." });
    }

    case "note": {
      const note = text("note");
      if (!note) return no("Write something first.");
      if (!(await logJob(db, id, "note", note, by))) return no("The note was not saved. Try again.", 500);
      return ok({ said: "Saved." });
    }

    case "place": {
      const unitId = text("unitId");
      const { data: unit } = await db.from("units").select("id, label, properties(name)")
        .eq("id", unitId).maybeSingle();
      if (!unit) return no("Pick a home from the list.");
      const err = await save({ unit_id: unitId });
      if (err) return no(err, 500);
      const property = (unit.properties as unknown as { name: string } | null)?.name;
      await logJob(db, id, "place",
        `Filed at ${[...new Set([property, unit.label].filter(Boolean))].join(" · ")}`, by);
      return ok({ said: "Filed." });
    }

    case "urgency": {
      const level = Number(b.urgency);
      if (!(level in LEVEL)) return no("Pick how urgent it is.");
      const err = await save({ urgency: level });
      if (err) return no(err, 500);
      await logJob(db, id, "urgency", `Set to ${LEVEL[level]}`, by);
      return ok();
    }

    case "trade": {
      const err = await save({ trade_id: text("tradeId") || null });
      if (err) return no(err, 500);
      return ok();
    }

    default:
      return no("Unknown step.");
  }
}

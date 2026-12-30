import { NextResponse } from "next/server";
import { requireStaff, supabaseServer } from "@/lib/supabase-server";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { publicBase } from "@/lib/twilio";
import { canWorkRepairs, isDesk, TECH_STEPS } from "@/lib/roles";
import { workerFor } from "@/lib/worker-for";
import { pushToStaff } from "@/lib/push";
import { jobsLink } from "@/lib/dispatch";
import { textVendor } from "@/lib/text-vendor";
import { logJob } from "@/lib/job-log";
import { COMBINED, jobTitle, jobWords, RETITLED, retitle } from "@/lib/desk";
import { urgencyFromText } from "@/lib/jobs";
import { linkLine, WORKERS } from "@/lib/workers";
import { KEPT_WHOLE } from "@/lib/split";
import { answerWindow, calledTenant, loadVisit, requestNewTime, tellEveryone } from "@/lib/visit-flow";
import { say } from "@/lib/visit-talk";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const no = (error: string, status = 400) => NextResponse.json({ error }, { status });
const day = (iso: string) => new Date(iso).toLocaleString("en-US", {
  timeZone: "America/New_York", weekday: "short", month: "short", day: "numeric",
  hour: "numeric", minute: "2-digit",
});
const dayOnly = (iso: string) => day(iso).replace(/, [^,]*$/, "");
const LEVEL: Record<number, string> = {
  1: "Emergency", 2: "Urgent", 3: "Normal", 4: "When convenient", 5: "Low priority",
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
 * same way. A text goes only when the office approved the words (`assign` with
 * `tell: "text"`), or where the owner asked for it to go by itself: a visit
 * that is off, and the window a tenant asked for.
 */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const me = await requireStaff();
  if (!me) return no("not signed in", 401);
  if (!canWorkRepairs(me.role)) return no("not allowed", 403);

  const { id } = await ctx.params;
  const b = await req.json().catch(() => ({})) as Record<string, unknown>;
  const db = supabaseAdmin();

  const desk = isDesk(me.role);
  if (!desk && !TECH_STEPS.includes(String(b.action))) return no("The office handles this step.", 403);
  if (!desk && b.costCents != null) return no("The office records costs.", 403);
  /* Maintenance staff work on every repair, and the row policy shows them only
     their own, so theirs is read with the server's key. */
  const { data: job, error: readError } = await (desk ? await supabaseServer() : db).from("work_orders")
    .select("id, summary, detail, status, unit_id, conversation_id, source_message, created_at, assigned_vendor, assigned_tech, scheduled_for, due_at, follow_up_at, trade_id, reported_photos, completion_photos")
    .eq("id", id).maybeSingle();
  if (readError) return no(readError.message, 500);
  if (!job) return no("That work order no longer exists.", 404);

  const by = { staffId: me.id, name: me.full_name as string };
  const save = async (patch: Record<string, unknown>) => {
    const { error } = await db.from("work_orders").update(patch).eq("id", id);
    return error?.message ?? null;
  };
  const text = (k: string) => String(b[k] ?? "").trim();
  const ok = (extra: Record<string, unknown> = {}) => NextResponse.json({ ok: true, ...extra });
  /** Whoever the request names as having gone. Null when it names nobody,
   *  and undefined when the person it names is not on file. */
  const named = async () => {
    const kind = b.toKind, toId = text("toId");
    if (!toId || (kind !== "staff" && kind !== "contact")) return null;
    const { data } = kind === "contact"
      ? await db.from("contacts").select("full_name, company")
          .eq("id", toId).in("party", WORKERS).maybeSingle()
      : await db.from("staff").select("full_name").eq("id", toId).maybeSingle();
    if (!data) return undefined;
    return {
      name: (data.full_name || (data as { company?: string | null }).company || "Someone") as string,
      patch: { assigned_vendor: kind === "contact" ? toId : null,
               assigned_tech: kind === "staff" ? toId : null,
               ...(text("tradeId") ? { trade_id: text("tradeId") } : {}) },
    };
  };
  const shut = CLOSED.includes(job.status);
  let action = String(b.action ?? "");
  /** This person as an Employee, who is the one work is assigned to. */
  const mine = desk ? null : await workerFor(db, me.full_name);
  const myId = mine?.id ?? me.id;

  if (shut && !["reopen", "note", "wrap"].includes(action)) {
    return no("This work order is already closed. Reopen it first.", 409);
  }

  const isMain = (kind: unknown, who: string) =>
    who === (kind === "contact" ? job.assigned_vendor : job.assigned_tech);
  const column = (kind: unknown) => (kind === "contact" ? "contact_id" : "staff_id");
  /** Whoever is the main person now is not also listed beside themselves. */
  const notBoth = (kind: unknown, who: string) =>
    db.from("work_order_helpers").delete().eq("work_order_id", id).eq(column(kind), who);

  const picking = action === "pickup";
  if (picking) {
    if (job.assigned_vendor || job.assigned_tech) return no("Somebody already has this work order. Use Reassign to change it.", 409);
    Object.assign(b, { toKind: mine ? "contact" : "staff", toId: myId, tell: "told",
      // A visit still to come is kept; a day that has gone by is not one.
      when: job.scheduled_for && Date.parse(job.scheduled_for) > Date.now() ? job.scheduled_for : null });
    action = "assign";
  }

  switch (action) {
    case "add": {
      /* A SECOND PERSON, with a link of their own. One link passed between two
         people shows everything the first one has, and puts the second one's
         photos and dates under the first one's name. */
      const kind = b.toKind, toId = text("toId");
      if ((kind !== "staff" && kind !== "contact") || !toId) return no("Select who to add.");
      if (!job.assigned_vendor && !job.assigned_tech) return no("Assign the main person first.");
      if (isMain(kind, toId)) return no("They are already assigned to this work order.");
      const wantsText = b.tell === "text";
      const words = text("text");
      if (wantsText && kind !== "contact") return no("Staff are notified in the app, not by text.");
      if (wantsText && words.length < 10) return no("Write what the text should say.");
      const person = kind === "contact"
        ? (await db.from("contacts").select("full_name, company, phone, party").eq("id", toId).in("party", WORKERS).maybeSingle()).data
        : (await db.from("staff").select("full_name").eq("id", toId).eq("active", true).maybeSingle()).data;
      if (!person) return no("They are no longer on file. Refresh and select again.", 404);
      const name = person.full_name || (person as { company?: string | null }).company || "them";

      /* On it before they are texted, so the link they open has it, and so a
         second press finds them there and does not text them again. */
      const { data: row, error } = await db.from("work_order_helpers")
        .insert({ work_order_id: id, [column(kind)]: toId, added_by: me.id }).select("id").single();
      if (error?.code === "23505") return no(`${name} is already on this work order.`, 409);
      if (error || !row) return no(error?.message ?? "That was not saved. Try again.", 500);

      if (wantsText) {
        const base = publicBase(req);
        const link = await jobsLink(db, toId, base);
        const sent = link ? await textVendor(db, {
          contactId: toId, phone: (person as { phone?: string | null }).phone ?? null,
          text: `${words}\n\n${linkLine((person as { party?: string }).party, link)}`, staffId: me.id, base,
        }) : { ok: false as const, error: "Their link could not be created." };
        if (!sent.ok) {
          const { error: backError } = await db.from("work_order_helpers").delete().eq("id", row.id);
          return no(backError ? `${sent.error} ${name} was added and has not been notified.`
            : `${sent.error} ${name} has not been added.`, 502);
        }
        await db.from("work_order_helpers").update({ texted_at: new Date().toISOString() }).eq("id", row.id);
      } else if (kind === "staff" && toId !== me.id) {
        await pushToStaff([toId], {
          title: `${me.full_name} added you to a work order`,
          body: jobTitle(job.summary, job.detail).slice(0, 140), url: `/jobs?job=${id}`, tag: `job-${id}`,
        });
      }
      /* "note", not "vendor_texted": that one restarts the main person's clock. */
      await logJob(db, id, "note", `${name} added${wantsText ? " and texted"
        : kind === "contact" ? ", notified directly" : ""}`, by);
      return ok({ said: wantsText ? `${name} has been added and texted.` : `${name} has been added.` });
    }

    case "remove": {
      const kind = b.toKind, toId = text("toId");
      if ((kind !== "staff" && kind !== "contact") || !toId) return no("Select who to remove.");
      const { data: gone, error } = await notBoth(kind, toId).select("id");
      if (error) return no(error.message, 500);
      if (!gone?.length) return no("They are no longer on this work order.", 409);
      const { data: person } = await db.from(kind === "contact" ? "contacts" : "staff")
        .select("full_name").eq("id", toId).maybeSingle();
      const name = person?.full_name || "They";
      await logJob(db, id, "note", `${name} removed`, by);
      return ok({ said: `${name} has been removed. No text was sent.` });
    }

    case "assign": {
      const kind = b.toKind, toId = text("toId");
      if ((kind !== "staff" && kind !== "contact") || !toId) return no("Select who to assign.");
      const when = instant(b.when);
      if (when === undefined) return no("That is not a date.");
      const tradeId = text("tradeId") || job.trade_id;
      const wantsText = b.tell === "text";
      const words = text("text");
      if (wantsText && kind !== "contact") return no("Staff are notified in the app, not by text.");
      if (wantsText && words.length < 10) return no("Write what the text should say.");

      const { data: person } = kind === "contact"
        ? await db.from("contacts").select("id, full_name, company, phone, party")
            .eq("id", toId).in("party", WORKERS).maybeSingle()
        : await db.from("staff").select("id, full_name").eq("id", toId)
            .eq("active", true).maybeSingle();
      if (!person) return no("They are no longer on file. Refresh and select again.", 404);
      const name = person.full_name || (person as { company?: string | null }).company || "them";

      /* TAKEN BEFORE IT IS TEXTED, and only from the state it was read in.
         Two presses, or two people, would otherwise send two vendors to one
         house. If the text then fails the job goes back to how it was, so
         "assigned" never means "nobody told them". */
      const before = {
        assigned_vendor: job.assigned_vendor, assigned_tech: job.assigned_tech,
        status: job.status, scheduled_for: job.scheduled_for, trade_id: job.trade_id,
        due_at: job.due_at, follow_up_at: job.follow_up_at,
      };
      let claim = db.from("work_orders").update({
        assigned_vendor: kind === "contact" ? toId : null,
        assigned_tech: kind === "staff" ? toId : null,
        trade_id: tradeId || null,
        scheduled_for: when, follow_up_at: null, status: when ? "scheduled" : "assigned",
        /* A day that has gone by is not a day they are going. */
        ...(job.due_at && Date.parse(job.due_at) < Date.now() ? { due_at: null } : {}),
      }).eq("id", id).eq("status", job.status);
      claim = job.assigned_vendor ? claim.eq("assigned_vendor", job.assigned_vendor)
        : claim.is("assigned_vendor", null);
      claim = job.assigned_tech ? claim.eq("assigned_tech", job.assigned_tech)
        : claim.is("assigned_tech", null);
      const { data: took, error } = await claim.select("id");
      if (error) return no(error.message, 500);
      if (!took?.length) return no("This work order was just updated by someone else. Please review it again.", 409);

      if (wantsText) {
        const base = publicBase(req);
        const link = await jobsLink(db, toId, base);
        const sent = await textVendor(db, {
          contactId: toId, phone: (person as { phone?: string | null }).phone ?? null,
          text: link ? `${words}\n\n${linkLine((person as { party?: string }).party, link)}` : words,
          staffId: me.id, base,
        });
        if (!sent.ok) {
          const { error: backError } = await db.from("work_orders").update(before).eq("id", id);
          return no(backError
            ? `${sent.error} ${name} is still assigned and has not been notified.`
            : `${sent.error} ${name} has not been assigned.`, 502);
        }
        await logJob(db, id, "vendor_texted", `Texted ${name}`, by);
      } else {
        await logJob(db, id, kind === "staff" ? "assigned" : "vendor_told",
          picking ? `Picked up by ${name}` : kind === "staff" ? `Assigned to ${name}` : `Assigned to ${name}, notified directly`, by);
      }
      /* Taking it off somebody is written down with their name. */
      if (before.assigned_vendor || before.assigned_tech) {
        const { data: old } = before.assigned_vendor
          ? await db.from("contacts").select("full_name, company").eq("id", before.assigned_vendor).maybeSingle()
          : await db.from("staff").select("full_name").eq("id", before.assigned_tech).maybeSingle();
        const from = old?.full_name || (old as { company?: string | null } | null)?.company;
        if (from && from !== name) await logJob(db, id, "note", `Reassigned from ${from} to ${name}`, by);
      }
      await notBoth(kind, toId);
      if (when) await logJob(db, id, "scheduled", `${name} scheduled for ${day(when)}`, by);
      if (kind === "staff" && toId !== me.id) {
        await pushToStaff([toId], {
          title: `${me.full_name} assigned you a work order`,
          body: jobTitle(job.summary, job.detail).slice(0, 140),
          url: `/jobs?job=${id}`, tag: `job-${id}`,
        });
      }
      return ok({ said: picking ? "This work order is yours." : wantsText ? `${name} has been assigned and texted.` : `${name} has been assigned.` });
    }

    case "unassign": {
      const err = await save({ assigned_vendor: null, assigned_tech: null,
        scheduled_for: null, follow_up_at: null, status: "new" });
      if (err) return no(err, 500);
      await logJob(db, id, "unassigned", "Unassigned", by);
      return ok({ said: "Unassigned." });
    }

    case "schedule": {
      const when = instant(b.when);
      if (!when) return no("Select a date and time.");
      if (!job.assigned_vendor && !job.assigned_tech) return no("Assign a vendor first.");
      const err = await save({ scheduled_for: when, follow_up_at: null, status: "scheduled" });
      if (err) return no(err, 500);
      await logJob(db, id, "scheduled", `Visit scheduled for ${day(when)}`, by);
      return ok({ said: `Visit scheduled for ${day(when)}.` });
    }

    case "parts": {
      const what = text("note");
      /* The visit is over; a new one is set when the part arrives. */
      const err = await save({ status: "needs_parts", scheduled_for: null, due_at: null, follow_up_at: null });
      if (err) return no(err, 500);
      await logJob(db, id, "parts", what ? `Awaiting parts: ${what}` : "Awaiting parts", by);
      return ok({ said: "Marked as awaiting parts." });
    }

    case "been": {
      /* ARRANGED BY PHONE, GONE ONCE, NOT FINISHED. Who went and what day are
         said in one press, whether or not the job was ever given to them
         here. Nobody is texted. */
      const back = instant(b.back);
      if (back === undefined) return no("That is not a date.");
      if (back && Date.parse(back) < Date.now()) return no("The return visit must be a future date.");
      const went = instant(b.went);
      if (went === undefined) return no("That is not a date.");
      if (went && Date.parse(went) > Date.now()) return no("That date is in the future. Schedule it as a visit instead.");

      /* Either they are going back, or somebody has to ask. A job with
         neither is one nobody hears about again. */
      const follow = back ? null : instant(b.followUp);
      if (follow === undefined) return no("That is not a date.");
      if (!back && (!follow || Date.parse(follow) < Date.now())) return no("Select a follow-up date.");

      const person = await named();
      if (person === undefined) return no("They are no longer on file. Refresh and select again.", 404);
      if (!person && !job.assigned_vendor && !job.assigned_tech) return no("Select who visited.");

      const { data: took, error } = await db.from("work_orders")
        .update({ ...person?.patch, status: "in_progress", scheduled_for: back, due_at: null, follow_up_at: follow })
        .eq("id", id).eq("status", job.status).select("id");
      if (error) return no(error.message, 500);
      if (!took?.length) return no("This work order was just updated by someone else. Please review it again.", 409);

      const note = text("note");
      const had = person ? null : job.assigned_vendor
        ? (await db.from("contacts").select("full_name, company").eq("id", job.assigned_vendor).maybeSingle()).data
        : (await db.from("staff").select("full_name").eq("id", job.assigned_tech).maybeSingle()).data;
      const name = person?.name ?? had?.full_name ?? (had as { company?: string | null } | null)?.company ?? "The vendor";
      if (person) await logJob(db, id, "vendor_told", `Assigned to ${person.name}, notified directly`, by);
      const story = [`${name} visited${went ? ` ${dayOnly(went)}` : ""}. Work incomplete.`, note,
        follow && `Follow-up set for ${dayOnly(follow)}.`].filter(Boolean).join(" ");
      if (!(await logJob(db, id, "started", story, by))) {
        return no("The work order is in progress, but its activity was not saved.", 500);
      }
      if (back) await logJob(db, id, "scheduled", `Return visit by ${name} scheduled for ${day(back)}`, by);
      return ok({ said: `Saved. ${name} visited${went ? ` ${dayOnly(went)}` : ""}${
        back ? `. Return visit ${day(back)}.` : `. Follow-up ${dayOnly(follow!)}.`}` });
    }

    case "follow": {
      /* A reminder to the office. It tells nobody outside it. */
      const on = instant(b.on);
      if (!on || Date.parse(on) < Date.now()) return no("Select a future date.");
      if (!job.assigned_vendor && !job.assigned_tech) return no("Assign a vendor first.");
      const err = await save({ follow_up_at: on });
      if (err) return no(err, 500);
      await logJob(db, id, "note",
        [text("note"), `Follow-up set for ${dayOnly(on)}.`].filter(Boolean).join(" "), by);
      return ok({ said: `This returns to Needs attention ${dayOnly(on)}.` });
    }

    case "done": {
      const how = text("note");
      const photos = (job.completion_photos ?? []).length > 0;
      if (!photos && how.length < 10) {
        return no("Add a photo of the completed work, or describe how completion was confirmed.");
      }
      /* WHO DID IT AND WHEN, in the same press. A repair arranged by phone is
         often over before anybody opens this screen, and making the office
         assign, book and then finish it is three steps to say one thing. */
      const when = instant(b.when);
      if (when === undefined) return no("That is not a date.");
      if (when && Date.parse(when) > Date.now() + 6e4) {
        return no("That date is in the future. Schedule it as a visit instead.");
      }
      const person = await named();
      if (person === undefined) return no("They are no longer on file. Refresh and select again.", 404);
      /* What was wrong and what it cost are asked here, where they are
         first known, and neither has to be. */
      const cost = b.costCents ?? null;
      if (cost !== null && (!Number.isInteger(cost) || (cost as number) < 0)) return no("That is not an amount.");
      const finding = text("finding").slice(0, 1000);
      const err = await save({ ...person?.patch, status: "done", follow_up_at: null,
        ...(finding ? { finding } : {}),
        ...(cost !== null ? { cost_cents: cost, costed_by: me.id,
          costed_on: new Date().toISOString().slice(0, 10) } : {}),
        completed_at: when ?? new Date().toISOString(),
        ...(photos ? {} : { completion_waiver: how }) });
      if (err) return no(err, 500);
      await logJob(db, id, "done", [person && `Completed by ${person.name}`, when && `on ${dayOnly(when)}`,
        how || "Completed, with photos", finding && `Cause: ${finding}`].filter(Boolean).map((x) => String(x).replace(/\.$/, "")).join(". ").replace(". on ", " on "), by);
      return ok({ said: "Completed." });
    }

    case "cancel": {
      const why = text("note");
      if (why.length < 3) return no("Enter a reason for cancelling.");
      const visit = await loadVisit(db, id);
      const { data: took, error } = await db.from("work_orders")
        .update({ status: "cancelled", completed_at: new Date().toISOString() })
        .eq("id", id).eq("status", job.status).select("id");
      if (error) return no(error.message, 500);
      if (!took?.length) return no("This work order was just updated by someone else. Please review it again.", 409);
      await logJob(db, id, "cancelled", why, by);
      /* Somebody is on their way to a repair that is off. */
      let told = "";
      if (visit?.from && Date.parse(visit.to ?? visit.from) > Date.now() && visit.people.length) {
        const missed = await tellEveryone(db, visit, publicBase(req), "the visit is off",
          () => say.offForGood(visit.place, visit.from!, visit.to));
        told = missed.length ? ` ${missed.join(" and ")} could not be notified, so please call them.`
          : " Everyone assigned was notified.";
      }
      return ok({ said: `Cancelled.${told} You can reopen it from Completed.` });
    }

    case "window": {
      if (typeof b.ok !== "boolean") return no("Confirm or decline the window.");
      const out = await answerWindow(db, id, b.ok, { id: myId, ...by }, publicBase(req), text("from") || null);
      return "error" in out ? no(out.error, 409) : ok(out);
    }

    case "called": {
      const out = await calledTenant(db, id, { result: text("result"), seen: text("seen") || null, when: text("when") || null },
        { id: myId, ...by }, publicBase(req));
      return "error" in out ? no(out.error, 409) : ok(out);
    }

    case "new-time": {
      const out = await requestNewTime(db, id, by, publicBase(req));
      return "error" in out ? no(out.error, 409) : ok(out);
    }

    case "reminders": {
      const on = b.on === true;
      const err = await save({ visit_reminders: on });
      if (err) return no(err, 500);
      await logJob(db, id, "note", `Visit reminders turned ${on ? "on" : "off"}`, by);
      return ok({ said: on ? "Reminders are on." : "Reminders are off. No reminder will be sent." });
    }

    case "combine": {
      /* ONE REPAIR WRITTEN DOWN TWICE. This one is kept. The other is closed
         as cancelled, never deleted, so Reopen puts it back. */
      const otherId = text("otherId");
      if (!otherId || otherId === id) return no("Select the other work order.");
      const { data: other } = await db.from("work_orders")
        .select("id, summary, detail, status, unit_id, conversation_id, assigned_vendor, assigned_tech, scheduled_for, visit_ends_at, due_at, follow_up_at, trade_id, reported_photos, completion_photos")
        .eq("id", otherId).maybeSingle();
      if (!other || CLOSED.includes(other.status)) return no("That work order is already closed.", 409);
      if (!job.unit_id || other.unit_id !== job.unit_id) return no("Those are at two different homes.");

      const free = !job.assigned_vendor && !job.assigned_tech
        && Boolean(other.assigned_vendor || other.assigned_tech);
      const union = (a: string[] | null, c: string[] | null) => [...new Set([...(a ?? []), ...(c ?? [])])];
      const err = await save({
        ...(free ? { assigned_vendor: other.assigned_vendor, assigned_tech: other.assigned_tech,
                     status: other.status } : {}),
        scheduled_for: job.scheduled_for ?? other.scheduled_for,
        ...(!job.scheduled_for && other.visit_ends_at ? { visit_ends_at: other.visit_ends_at } : {}),
        due_at: job.due_at ?? other.due_at,
        follow_up_at: job.follow_up_at ?? other.follow_up_at,
        trade_id: job.trade_id ?? other.trade_id,
        reported_photos: union(job.reported_photos, other.reported_photos),
        completion_photos: union(job.completion_photos, other.completion_photos),
      });
      if (err) return no(err, 500);
      /* Whoever was on the other one stays on the repair. */
      const { data: theirs, error: theirsError } = await db.from("work_order_helpers")
        .select("contact_id, staff_id, texted_at").eq("work_order_id", otherId);
      if (theirsError) return no(theirsError.message, 500);
      const mainV = free ? other.assigned_vendor : job.assigned_vendor;
      const mainS = free ? other.assigned_tech : job.assigned_tech;
      const also = [
        ...(free || (!other.assigned_vendor && !other.assigned_tech) ? []
          : [{ contact_id: other.assigned_vendor, staff_id: other.assigned_tech, texted_at: null }]),
        ...(theirs ?? []),
      ].filter((h) => (h.contact_id ? h.contact_id !== mainV : h.staff_id !== mainS));
      for (const h of also) {
        const { error } = await db.from("work_order_helpers").insert({ ...h, work_order_id: id, added_by: me.id });
        if (error && error.code !== "23505") return no(`Not everyone could be carried over: ${error.message}`, 500);
      }
      const { error: shutError } = await db.from("work_orders")
        .update({ status: "cancelled", completed_at: new Date().toISOString() }).eq("id", otherId);
      if (shutError) return no(`The second work order could not be closed: ${shutError.message}`, 500);

      /* What somebody typed on it is the part worth keeping. */
      const typed = other.detail && !/Issue(?: Title)?:/i.test(other.detail) ? other.detail.trim() : "";
      await logJob(db, id, "note",
        `Combined with a duplicate work order${typed ? `, which said: ${typed}` : "."}`, by);
      await logJob(db, otherId, "cancelled", COMBINED[0]!, by);
      return ok({ said: "Work orders combined." });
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
      if (parts.length < 2) return no("Enter at least two issues to split.");
      if (parts.length > 5) return no("Split it into five or fewer.");
      if (parts.some((p) => p.title.length < 3)) return no("Describe each issue.");
      if (new Set(parts.map((p) => p.title.toLowerCase())).size < parts.length) {
        return no("Two of those are the same. Give each its own description.");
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
      if (!took?.length) return no("This work order was just updated by someone else. Please review it again.", 409);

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
        return no(`It was not split: ${madeError?.message ?? "not every work order was created"}.${
          backError ? " The first work order has the new wording." : ""}`, 500);
      }

      /* The tenant's own words, whole, on every ticket. */
      const whole = [jobTitle(job.summary, job.detail), jobWords(job.summary, job.detail)]
        .filter(Boolean).join(". ");
      const story = `Split into ${parts.length} work orders: ${parts.map((p) => p.title).join("; ")}. The request said: ${whole}`;
      await Promise.all([id, ...made.map((m) => m.id as string)]
        .map((jobId) => logJob(db, jobId, "note", story, by)));
      return ok({ said: `Split into ${parts.length} work orders.`, ids: made.map((m) => m.id) });
    }

    case "whole": {
      if (!(await logJob(db, id, "note", KEPT_WHOLE, by))) return no("That was not saved. Try again.", 500);
      return ok({ said: "Kept as one work order." });
    }

    case "reopen": {
      if (!shut) return no("This work order is already open.");
      const err = await save({ completed_at: null, scheduled_for: null, due_at: null, follow_up_at: null,
        status: job.assigned_vendor || job.assigned_tech ? "assigned" : "new" });
      if (err) return no(err, 500);
      await logJob(db, id, "reopened", text("note") || "Reopened", by);
      return ok({ said: "Reopened." });
    }

    case "wrap": {
      if (job.status !== "done") return no("This work order is not completed yet.");
      await logJob(db, id, "wrapped", "No message needed", by);
      return ok({ said: "No message sent." });
    }

    case "note": {
      const note = text("note");
      if (!note) return no("Enter a note first.");
      if (!(await logJob(db, id, "note", note, by))) return no("The note was not saved. Try again.", 500);
      return ok({ said: "Saved." });
    }

    case "place": {
      const unitId = text("unitId");
      const { data: unit } = await db.from("units").select("id, label, properties(name)")
        .eq("id", unitId).maybeSingle();
      if (!unit) return no("Select a home from the list.");
      const err = await save({ unit_id: unitId });
      if (err) return no(err, 500);
      const property = (unit.properties as unknown as { name: string } | null)?.name;
      await logJob(db, id, "place",
        `Address set to ${[...new Set([property, unit.label].filter(Boolean))].join(" · ")}`, by);
      return ok({ said: "Address saved." });
    }

    case "title": {
      const typed = text("title");
      if (typed.length < 3) return no("Enter a title.");
      if (typed.length > 120) return no("Keep the title under 120 characters.");
      const was = jobTitle(job.summary, job.detail);
      const { data: before, error: beforeError } = await db.from("work_order_events").select("id")
        .eq("work_order_id", id).like("body", `${RETITLED}%`).limit(1);
      if (beforeError) return no(beforeError.message, 500);
      const next = retitle(job, typed, Boolean(before?.length));
      if (next.summary === was) return ok({ said: "Title unchanged." });
      if (jobTitle(next.summary, next.detail) !== next.summary) return no("Please word the title differently.");
      const { data: took, error } = await db.from("work_orders").update(next)
        .eq("id", id).eq("summary", job.summary).select("id");
      if (error) return no(error.message, 500);
      if (!took?.length) return no("This work order was just updated by someone else. Please review it again.", 409);
      await logJob(db, id, "note", `${RETITLED} from "${was}" to "${next.summary}"`, by);
      return ok({ said: "Title saved." });
    }

    case "urgency": {
      const level = Number(b.urgency);
      if (!(level in LEVEL)) return no("Select a priority.");
      const err = await save({ urgency: level });
      if (err) return no(err, 500);
      await logJob(db, id, "urgency", `Set to ${LEVEL[level]}`, by);
      return ok();
    }

    case "trade": {
      const err = await save({ trade_id: text("tradeId") || null });
      if (err) return no(err, 500);
      await logJob(db, id, "trade", "Trade changed", by);
      return ok();
    }

    default:
      return no("Unknown step.");
  }
}

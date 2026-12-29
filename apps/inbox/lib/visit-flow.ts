import { randomBytes } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { jobsLink } from "./dispatch";
import { prettyPhone, realPhone } from "./format";
import { logJob } from "./job-log";
import { pushToStaff, pushToTeam } from "./push";
import { textVendor } from "./text-vendor";
import { fromEnglish } from "./translate";
import {
  chaseDue, clock, firstName, offered, placeSaid, QUIET, readConfirm, readWhy, reminderAt, say, visitSaid, windowSaid, type TalkStep, type Window,
} from "./visit-talk";

/**
 * Everything the app texts by itself about a visit.
 *
 * The owner asked for these and only these: the reminder, the tenant's
 * answers, the word to everybody going that a visit is off or that the tenant
 * has not answered, and the window that has to be confirmed. Each one changes the work order first and texts
 * second, and a text that did not go is written on the work order, where the
 * office will see it.
 */
type Db = SupabaseClient;
export type Person = { kind: "contact" | "staff"; id: string; name: string | null; phone: string | null };
export type Visit = {
  id: string; status: string; place: string; summary: string;
  from: string | null; to: string | null; reminders: boolean;
  conversationId: string | null; teamId: string | null;
  tenant: { id: string; name: string | null; phone: string | null; language: string | null } | null;
  people: Person[];
};

const one = <T,>(x: unknown) => x as T | null;

/** Read whole and fresh: who is going and when may have changed since. */
export async function loadVisit(db: Db, id: string): Promise<Visit | null> {
  const [{ data: j, error }, { data: also, error: alsoError }] = await Promise.all([
    db.from("work_orders")
      .select("id, summary, status, scheduled_for, visit_ends_at, visit_reminders, conversation_id, assigned_vendor, assigned_tech, units(label, properties(name)), vendor:assigned_vendor(full_name, company, phone), tech:assigned_tech(full_name), conversations(team_id, contacts(id, full_name, phone, language))")
      .eq("id", id).maybeSingle(),
    db.from("work_order_helpers")
      .select("contact_id, staff_id, contacts(full_name, company, phone), staff(full_name)").eq("work_order_id", id).order("added_at"),
  ]);
  if (error || alsoError) throw new Error((error ?? alsoError)!.message);
  if (!j) return null;
  type C = { full_name: string | null; company: string | null; phone: string | null };
  const contact = (cid: string, c: C | null): Person =>
    ({ kind: "contact", id: cid, name: c?.full_name ?? c?.company ?? null, phone: realPhone(c?.phone ?? null) });
  const unit = one<{ label: string | null; properties: { name: string } | null }>(j.units);
  const convo = one<{ team_id: string | null; contacts: { id: string; full_name: string | null; phone: string | null; language: string | null } | null }>(j.conversations);
  return {
    id: j.id, status: j.status, summary: j.summary,
    place: placeSaid(unit?.properties?.name, unit?.label) ?? "your home",
    from: j.scheduled_for, to: j.visit_ends_at, reminders: j.visit_reminders !== false,
    conversationId: j.conversation_id, teamId: convo?.team_id ?? null,
    tenant: convo?.contacts ? { id: convo.contacts.id, name: convo.contacts.full_name,
      phone: realPhone(convo.contacts.phone), language: convo.contacts.language } : null,
    people: [
      ...(j.assigned_vendor ? [contact(j.assigned_vendor, one<C>(j.vendor))] : []),
      ...(j.assigned_tech ? [{ kind: "staff" as const, id: j.assigned_tech as string,
        name: one<{ full_name: string }>(j.tech)?.full_name ?? null, phone: null }] : []),
      ...(also ?? []).map((h): Person => h.contact_id ? contact(h.contact_id, one<C>(h.contacts))
        : { kind: "staff", id: h.staff_id as string, name: one<{ full_name: string }>(h.staff)?.full_name ?? null, phone: null }),
    ],
  };
}

/* ------------------------------------------------------------ sending it */

/** To the tenant, in their own conversation and their own language. */
export async function textTenant(db: Db, v: Visit, text: string, base: string): Promise<boolean> {
  if (!v.tenant?.phone || !v.conversationId) return false;
  const lang = v.tenant.language;
  const theirs = lang && lang !== "en" ? await fromEnglish(text, lang).catch(() => null) : null;
  const sent = await textVendor(db, {
    contactId: v.tenant.id, phone: v.tenant.phone, text: theirs ?? text, english: theirs ? text : null,
    threadId: v.conversationId, staffId: null, base,
  });
  return sent.ok;
}

/** To somebody going: a text, or for office staff a notification. */
export async function tellPerson(db: Db, v: Visit, p: Person, text: string, base: string): Promise<boolean> {
  if (p.kind === "staff") {
    const n = await pushToStaff([p.id], { title: v.place, body: text.replace(/^Larabee Homes( reminder)?: /, "").slice(0, 160),
      url: `/jobs?job=${v.id}`, tag: `visit-${v.id}` });
    return n > 0;
  }
  if (!p.phone) return false;
  return (await textVendor(db, { contactId: p.id, phone: p.phone, text, staffId: null, base })).ok;
}

const AUTO = { name: "Automatic" };

/** Tell everybody going, and write down who heard and who did not. */
export async function tellEveryone(
  db: Db, v: Visit, base: string, what: string, text: (p: Person) => string | Promise<string>, except?: string,
) {
  const heard: string[] = [], not: string[] = [];
  for (const p of v.people.filter((x) => x.id !== except)) {
    const ok = await tellPerson(db, v, p, await text(p), base).catch(() => false);
    (ok ? heard : not).push(p.name ?? "Someone");
  }
  if (heard.length) await logJob(db, v.id, "note", `${heard.join(" and ")} notified: ${what}`, AUTO);
  if (not.length) await logJob(db, v.id, "note", `${not.join(" and ")} could NOT be notified: ${what}. Please call them.`, AUTO);
  return not;
}

async function tellOffice(v: Visit, title: string, body: string) {
  await pushToTeam(v.teamId, { title, body, url: `/jobs?job=${v.id}`, tag: `visit-${v.id}`,
    ...(v.conversationId ? { conversationId: v.conversationId } : {}) }).catch(() => {});
}

/* ----------------------------------------------------- what was asked last */

/** Where the tenant has got to. The row is made if there is none; its link is
 *  never touched, so one link works for the life of the work order. */
async function putAsk(db: Db, v: Visit, patch: { step: TalkStep } & Record<string, unknown>): Promise<boolean> {
  if (!v.conversationId) return false;
  const { error } = await db.from("visit_requests").upsert({
    work_order_id: v.id, conversation_id: v.conversationId, asked_at: new Date().toISOString(), ...patch,
  }, { onConflict: "work_order_id" });
  if (error) console.error("visit question not recorded", error.message);
  return !error;
}

/** The tenant has been asked to confirm or cancel this visit. */
export async function askedAbout(db: Db, v: Visit, confirmed = false) {
  if (!v.from) return false;
  return putAsk(db, v, { step: "confirm", visit_at: v.from, confirmed, want_from: null, want_to: null, declined: [] });
}

const move = async (db: Db, id: string, from: TalkStep, patch: Record<string, unknown>) => {
  const { data, error } = await db.from("visit_requests")
    .update({ asked_at: new Date().toISOString(), ...patch }).eq("work_order_id", id).eq("step", from).select("work_order_id");
  if (error) console.error("visit request not moved", error.message);
  return Boolean(data?.length);
};

/** The tenant's own page: yes, cancel, or another time, without signing in. */
export async function visitLink(db: Db, v: Visit, base: string): Promise<string | null> {
  if (!v.conversationId) return null;
  const read = async () => (await db.from("visit_requests").select("token").eq("work_order_id", v.id).maybeSingle()).data;
  let row = await read();
  if (!row) await putAsk(db, v, { step: "settled" });
  if (!row?.token) {
    await db.from("visit_requests").update({ token: randomBytes(24).toString("base64url") })
      .eq("work_order_id", v.id).is("token", null);
    row = await read();
  }
  return row?.token ? `${base}/visit/${row.token}` : null;
}

/* ---------------------------------------------------------- their answer */

const same = (a: string | null | undefined, b: string | null | undefined) =>
  Boolean(a && b) && Date.parse(a!) === Date.parse(b!);
const over = (v: Visit) => ["done", "cancelled"].includes(v.status);
const ahead = (v: Visit) => Boolean(v.from) && Date.parse(v.to ?? v.from!) >= Date.now();
const tenantOf = (v: Visit) => firstName(v.tenant?.name) || "The tenant";

/** Off the schedule FIRST, and only the visit they were asked about, so a
 *  second answer finds nothing to cancel and nobody is told twice. */
async function takeOff(db: Db, v: Visit): Promise<boolean> {
  const { data, error } = await db.from("work_orders")
    .update({ scheduled_for: null, due_at: null, status: v.status === "in_progress" ? v.status : "assigned" })
    .eq("id", v.id).eq("scheduled_for", v.from).select("id");
  return !error && Boolean(data?.length);
}

type Why = "gone" | "window" | "other";
const WHY: Record<Why, string> = {
  gone: "The issue no longer exists", window: "They need another time", other: "They cancelled for another reason",
};
const WHY_OFFICE: Record<Why, string> = {
  gone: "Says the issue no longer exists. Review and close.",
  window: "Needs another time and is choosing one.", other: "Please contact them.",
};

/** What the tenant tapped on their page. Null is done; anything else is said
 *  to them. Opening the page answers nothing: only a press gets here. */
export async function tapAnswer(
  db: Db, token: string, answer: "yes" | Why, seen: string | null, base: string,
): Promise<string | null> {
  const { data: q } = await db.from("visit_requests").select("work_order_id, step, confirmed, visit_at").eq("token", token).maybeSingle();
  const v = q ? await loadVisit(db, q.work_order_id) : null;
  if (!q || !v || over(v)) return "This link is no longer active. Please text us.";
  const who = tenantOf(v), changed = "This visit has changed. Please check it again.";
  if (v.from) {
    if (!same(seen, v.from) || !ahead(v)) return changed;
    if (answer === "yes") {
      if (q.step === "confirm" && q.confirmed && same(q.visit_at, v.from)) return null;
      if (!(await askedAbout(db, v, true))) return "That did not save. Please try again.";
      await logJob(db, v.id, "note", `${who} confirmed the visit on ${visitSaid(v.from, v.to)}`, { name: v.tenant?.name });
      return null;
    }
    if (!(await takeOff(db, v))) return changed;
    await putAsk(db, v, { step: answer, confirmed: false });
    await logJob(db, v.id, "note", `${who} cancelled the visit on ${visitSaid(v.from, v.to)}. ${WHY[answer]}.`, { name: v.tenant?.name });
    await tellEveryone(db, v, base, "the visit is off", () => say.off(v.place, v.from!, v.to));
    await tellOffice(v, `${who} cancelled the visit at ${v.place}`, WHY_OFFICE[answer]);
    return null;
  }
  if (answer === "yes") return changed;
  if (q.step === answer) return null;
  if (!["why", "gone", "other", "window"].includes(q.step)) return changed;
  if (!(await move(db, v.id, q.step, { step: answer }))) return "Please try again.";
  await logJob(db, v.id, "note", `${who}: ${WHY[answer]}`, { name: v.tenant?.name });
  await tellOffice(v, `${who} at ${v.place}`, WHY_OFFICE[answer]);
  return null;
}

/**
 * A text from a tenant, read against the last question they were asked.
 *
 * THE LAST ONE. With two work orders open, "2" is about the visit they were
 * asked about most recently, never both. Returns whether it was an answer;
 * anything else is an ordinary message for a person.
 */
export async function readReply(
  db: Db, o: { contactId: string; body: string; blocked: boolean; base: string },
): Promise<boolean> {
  /* By the person and not the thread: a thread closed since the question was
     asked puts their answer in a new one. */
  const { data: threads } = await db.from("conversations").select("id").eq("contact_id", o.contactId);
  if (!threads?.length) return false;
  const { data: q } = await db.from("visit_requests").select("work_order_id, step, asked_at, visit_at")
    .in("conversation_id", threads.map((c) => c.id)).in("step", ["confirm", "why"])
    .order("asked_at", { ascending: false }).limit(1).maybeSingle();
  if (!q || Date.now() - Date.parse(q.asked_at) > 14 * 864e5) return false;
  const v = await loadVisit(db, q.work_order_id);
  if (!v || over(v)) return false;
  const who = tenantOf(v);

  if (q.step === "confirm") {
    // About a visit that has since moved or gone by, it is not an answer.
    if (!v.from || !same(q.visit_at, v.from) || !ahead(v)) return false;
    const said = readConfirm(o.body);
    if (!said) return false;
    if (said === "yes") {
      if (!(await move(db, v.id, "confirm", { confirmed: true, asked_at: q.asked_at }))) return false;
      await logJob(db, v.id, "note", `${who} confirmed the visit on ${visitSaid(v.from, v.to)}`, { name: v.tenant?.name });
      await textTenant(db, v, say.thanksYes({ from: v.from, to: v.to }), o.base);
      return true;
    }
    if (!(await takeOff(db, v))) return false;
    await move(db, v.id, "confirm", { step: o.blocked ? "other" : "why", confirmed: false });
    await logJob(db, v.id, "note", `${who} cancelled the visit on ${visitSaid(v.from, v.to)}${
      o.blocked ? ", and blocked texts from this number. Please call." : ""}`, { name: v.tenant?.name });
    await tellEveryone(db, v, o.base, "the visit is off", () => say.off(v.place, v.from!, v.to));
    await tellOffice(v, `${who} cancelled the visit at ${v.place}`, `${visitSaid(v.from, v.to)} is off the schedule.`);
    if (!o.blocked && !(await textTenant(db, v, say.why(await visitLink(db, v, o.base)), o.base))) {
      await move(db, v.id, "why", { step: "other" });
    }
    return true;
  }

  const why = readWhy(o.body);
  if (!why || v.from) return false;
  if (!(await move(db, v.id, "why", { step: why }))) return false;
  if (why === "window") {
    const link = await visitLink(db, v, o.base);
    if (!link || !(await textTenant(db, v, say.choose(link), o.base))) await move(db, v.id, "window", { step: "other" });
    await logJob(db, v.id, "note", `${who} needs another time and was asked to choose a window`, { name: v.tenant?.name });
    return true;
  }
  await logJob(db, v.id, "note", why === "gone" ? `${who} says the issue no longer exists`
    : `${who} cancelled for another reason`, { name: v.tenant?.name });
  await textTenant(db, v, why === "gone" ? say.thanksGone : say.thanksOther, o.base);
  await tellOffice(v, `${who} at ${v.place}`, WHY_OFFICE[why]);
  return true;
}

/* ------------------------------------------------- nobody has answered */

/**
 * Two hours and no answer: whoever is going is asked to call.
 *
 * Woken by the clock's five-minute timer, which runs all day. Claimed before
 * it is sent, once for each visit however often the question was asked, and
 * read again first, because the tenant may have answered since.
 */
export async function chaseQuiet(db: Db, base: string, now = Date.now()): Promise<number> {
  const { data: rows, error } = await db.from("visit_requests").select("work_order_id, step, asked_at, visit_at, confirmed")
    .in("step", ["confirm", "window"]).lte("asked_at", new Date(now - QUIET).toISOString())
    .gte("asked_at", new Date(now - 7 * 864e5).toISOString()).order("asked_at").limit(200);
  if (error) { console.error("unanswered visits not read", error.message); return 0; }
  let sent = 0;
  for (const { work_order_id: id } of rows ?? []) {
    if (Date.now() - now > 25_000) break; // the next wake carries on
    const v = await loadVisit(db, id);
    const { data: q } = await db.from("visit_requests").select("step, asked_at, visit_at, confirmed").eq("work_order_id", id).maybeSingle();
    if (!v || !q || over(v) || v.status === "needs_parts" || !v.people.length) continue;
    const asked = q.step === "confirm" ? !q.confirmed && same(q.visit_at, v.from) && ahead(v) : q.step === "window" && !v.from;
    if (!asked || !chaseDue(q.asked_at, v.from, now)) continue;
    const text = async (p: Person) => say.noAnswer({
      tenant: v.tenant?.name ?? null, phone: v.tenant?.phone ? prettyPhone(v.tenant.phone) : null,
      place: v.place, from: v.from, to: v.to,
      link: (p.kind === "contact" ? await jobsLink(db, p.id, base) : null) ?? `${base}/jobs?job=${id}`,
    });
    const { error: taken } = await db.from("visit_texts").insert({
      key: `quiet:${id}:${Date.parse(v.from ?? q.asked_at)}`, work_order_id: id, body: await text(v.people[0]!) });
    if (taken) continue;
    const missed = await tellEveryone(db, v, base, "the tenant has not answered, please call", text);
    if (missed.length === v.people.length) {
      await tellOffice(v, `${tenantOf(v)} has not answered`, `${v.place}: please call to confirm the visit.`);
    }
    sent++;
  }
  return sent;
}

/** What came of calling the tenant, from the person going or the office. */
export async function calledTenant(
  db: Db, id: string, o: { result: string; seen: string | null; when?: string | null },
  by: { id: string; staffId?: string; name: string | null }, base: string,
): Promise<{ said: string } | { error: string }> {
  const v = await loadVisit(db, id);
  if (!v || over(v)) return { error: "This work order is already closed." };
  if (v.from ? !same(o.seen, v.from) : o.seen) return { error: "The visit has changed. Please check it again." };
  const who = tenantOf(v), me = by.name ?? "The technician", log = { staffId: by.staffId, name: by.name };
  const office = async (title: string, body: string) => { if (!by.staffId) await tellOffice(v, title, body); };

  if (o.result === "none") {
    await logJob(db, id, "note", `${me} called ${who}. No answer.`, log);
    await office(`${who} did not answer ${firstName(me)}`, `${v.place}: the visit is not confirmed.`);
    return { said: by.staffId ? "Recorded. The visit is still not confirmed." : "Recorded. The office will see that there was no answer." };
  }

  if (o.result === "gone" || o.result === "other") {
    if (v.from && !(await takeOff(db, v))) return { error: "The visit has changed. Please check it again." };
    await putAsk(db, v, { step: o.result, confirmed: false });
    await logJob(db, id, "note", `${me} spoke to ${who}, who cancelled${
      v.from ? ` the visit on ${visitSaid(v.from, v.to)}` : ""}. ${WHY[o.result]}.`, log);
    const missed = v.from ? await tellEveryone(db, v, base, "the visit is off", () => say.off(v.place, v.from!, v.to), by.id) : [];
    await office(`${who} cancelled the visit at ${v.place}`, WHY_OFFICE[o.result]);
    return { said: `The visit is cancelled.${missed.length ? ` ${missed.join(" and ")} could not be notified, so please call them.` : ""}` };
  }

  /* CONFIRMED, at the time on file or at one agreed on the call. The visit is
     kept with its reminders on, whatever they were before. */
  const at = Date.parse(o.result === "time" ? String(o.when ?? "") : v.from ?? "");
  if (!["yes", "time"].includes(o.result) || Number.isNaN(at)) return { error: "Select the day and time you agreed." };
  if (o.result === "time" ? at < Date.now() || at > Date.now() + 180 * 864e5 : !ahead(v)) {
    return { error: "That time has passed. Select a time still to come." };
  }
  if (!v.people.length) return { error: "Assign a vendor first." };
  const moved = !same(new Date(at).toISOString(), v.from);
  let claim = db.from("work_orders").update({ visit_reminders: true,
    ...(moved ? { scheduled_for: new Date(at).toISOString(), visit_ends_at: null, follow_up_at: null, status: "scheduled" } : {}) }).eq("id", id);
  claim = v.from ? claim.eq("scheduled_for", v.from) : claim.is("scheduled_for", null);
  const { data: took, error } = await claim.select("id");
  if (error || !took?.length) return { error: "That did not save. Please try again." };
  const set: Visit = moved ? { ...v, from: new Date(at).toISOString(), to: null } : v;
  if (v.conversationId && !(await askedAbout(db, set, true))) return { error: "That did not save. Please try again." };
  const said = visitSaid(set.from!, set.to);
  await logJob(db, id, moved ? "scheduled" : "note", `${me} spoke to ${who}, who ${moved ? "agreed to" : "confirmed"} the visit on ${said}`, log);
  let extra = "";
  if (moved) {
    if (!(await textTenant(db, set, say.confirmed({ who: v.people.map((p) => p.name), place: v.place, from: set.from!, to: null,
      link: await visitLink(db, set, base) }), base))) extra = ` ${who} could not be texted the new time.`;
    const missed = await tellEveryone(db, set, base, "the new time is confirmed", () => say.crewConfirmed(v.place, { from: set.from!, to: null }), by.id);
    if (missed.length) extra += ` ${missed.join(" and ")} could not be notified, so please call them.`;
  }
  await office(`${me} spoke to ${who}`, `${v.place}: confirmed for ${said}.`);
  const remind = Date.parse(reminderAt(set.from!)) > Date.now() ? ` Reminders go out at ${clock(reminderAt(set.from!))}.` : "";
  return { said: `Confirmed for ${said}.${remind}${extra}` };
}

/* ------------------------------------------------------------- the window */

/** The office asking for a new time, whatever the tenant said in words. A visit
 *  still on the schedule comes off it first, and everybody going is told. */
export async function requestNewTime(
  db: Db, id: string, by: { staffId: string; name: string | null }, base: string,
): Promise<{ said: string } | { error: string }> {
  const v = await loadVisit(db, id);
  if (!v || !v.conversationId || !v.tenant?.phone) return { error: "There is no mobile number for the tenant, so please call them." };
  if (!v.people.length) return { error: "Assign a vendor first." };
  const { error } = await db.from("visit_requests").upsert({
    work_order_id: id, conversation_id: v.conversationId, step: "window", asked_at: new Date().toISOString(),
    visit_at: null, confirmed: false, want_from: null, want_to: null, declined: [],
  }, { onConflict: "work_order_id" });
  const link = error ? null : await visitLink(db, v, base);
  if (!link) return { error: "The link could not be created. Try again." };
  if (!(await textTenant(db, v, say.newTime(v.tenant.name, v.place, link), base))) {
    await move(db, id, "window", { step: v.from ? "settled" : "other" });
    return { error: "The text did not go through. Please call the tenant." };
  }
  let missed: string[] = [];
  if (v.from) {
    const { error: offError } = await db.from("work_orders")
      .update({ scheduled_for: null, due_at: null, status: v.status === "in_progress" ? v.status : "assigned" }).eq("id", id);
    if (offError) return { error: `The tenant was texted, but the visit is still on the schedule: ${offError.message}` };
    missed = await tellEveryone(db, v, base, "the visit is off", () => say.off(v.place, v.from!, v.to));
  }
  await logJob(db, id, "note", `Asked ${firstName(v.tenant.name) || "the tenant"} to choose a new time`, by);
  return { said: `${firstName(v.tenant.name) || "The tenant"} was asked to choose a new time.${
    missed.length ? ` ${missed.join(" and ")} could not be notified, so please call them.` : ""}` };
}

/** The tenant chose a window on their page. Nothing is scheduled by it. */
export async function proposeWindow(db: Db, token: string, from: string, base: string): Promise<string | null> {
  const { data: q } = await db.from("visit_requests").select("work_order_id, step, declined, want_from").eq("token", token).maybeSingle();
  if (!q || !["window", "proposed"].includes(q.step)) return "This link is no longer active. Please text us.";
  const w = offered(Date.now(), q.declined ?? []).find((x) => Date.parse(x.from) === Date.parse(from));
  if (!w) return "That window is no longer available. Please choose another.";
  if (q.step === "proposed" && q.want_from && Date.parse(q.want_from) === Date.parse(w.from)) return null;
  const v = await loadVisit(db, q.work_order_id);
  if (!v || ["done", "cancelled"].includes(v.status) || v.from) return "This link is no longer active. Please text us.";
  if (!(await move(db, v.id, q.step, { step: "proposed", want_from: w.from, want_to: w.to }))) return "Please try again.";
  const who = firstName(v.tenant?.name) || "The tenant";
  await logJob(db, v.id, "note", `${who} asked for ${windowSaid(w.from, w.to)}`, { name: v.tenant?.name });
  await tellEveryone(db, v, base, "a new window needs confirming", async (p) =>
    say.asked(v.tenant?.name ?? null, v.place, w,
      (p.kind === "contact" ? await jobsLink(db, p.id, base) : null) ?? `${base}/jobs?job=${v.id}`));
  await tellOffice(v, `${who} asked for a new time`, `${v.place}: ${windowSaid(w.from, w.to)}. Confirm or decline.`);
  return null;
}

/** Confirmed or turned down, by the person going or by the office. */
export async function answerWindow(
  db: Db, id: string, ok: boolean, by: { id: string; staffId?: string; name: string | null }, base: string,
  /** The window the button was pressed on. The tenant may have changed it. */
  seen: string | null,
): Promise<{ said: string } | { error: string }> {
  const { data: q } = await db.from("visit_requests").select("step, want_from, want_to, declined").eq("work_order_id", id).maybeSingle();
  const v = await loadVisit(db, id);
  if (!v || !q || q.step !== "proposed" || !q.want_from || !q.want_to) return { error: "That window has already been answered." };
  if (!seen || Date.parse(seen) !== Date.parse(q.want_from)) return { error: "The tenant has changed the window. Please check it again." };
  const w: Window = { from: q.want_from, to: q.want_to };
  const said = windowSaid(w.from, w.to), log = { staffId: by.staffId, name: by.name };

  if (!ok) {
    const { data } = await db.from("visit_requests")
      .update({ step: "window", want_from: null, want_to: null, asked_at: new Date().toISOString(), declined: [...(q.declined ?? []), w.from] })
      .eq("work_order_id", id).eq("step", "proposed").eq("want_from", w.from).select("work_order_id");
    if (!data?.length) return { error: "That window has already been answered." };
    await logJob(db, id, "note", `Declined ${said}`, log);
    const link = await visitLink(db, v, base);
    if (!link || !(await textTenant(db, v, say.declined(w, link), base))) {
      await move(db, id, "window", { step: "other" });
      return { said: "Declined. The tenant could not be texted, so please call them." };
    }
    return { said: "Declined. The tenant was asked to choose another window." };
  }

  if (Date.parse(w.to) < Date.now()) return { error: "That window has passed." };
  const { data: claimed } = await db.from("visit_requests").update({ step: "settled" })
    .eq("work_order_id", id).eq("step", "proposed").eq("want_from", w.from).select("work_order_id");
  if (!claimed?.length) return { error: "That window has already been answered." };
  const { data: took, error } = await db.from("work_orders")
    .update({ scheduled_for: w.from, visit_ends_at: w.to, follow_up_at: null, status: "scheduled" })
    .eq("id", id).is("scheduled_for", null).select("id");
  if (error || !took?.length) {
    await db.from("visit_requests").update({ step: "proposed" }).eq("work_order_id", id);
    return { error: "That did not save. Please try again." };
  }
  await logJob(db, id, "scheduled", `Visit confirmed for ${said}`, log);
  const set = { ...v, from: w.from, to: w.to };
  const told = await textTenant(db, set, say.confirmed({ who: v.people.map((p) => p.name), place: v.place, ...w,
    link: await visitLink(db, set, base) }), base);
  if (told) await askedAbout(db, set, true);
  else await logJob(db, id, "note", "The tenant could NOT be texted that the window is confirmed. Please call them.", AUTO);
  await tellEveryone(db, set, base, "the window is confirmed", () => say.crewConfirmed(v.place, w), by.id);
  if (!by.staffId) await tellOffice(set, `${by.name ?? "The technician"} confirmed ${v.place}`, said);
  return { said: `Confirmed for ${said}.${told ? " The tenant was texted." : " The tenant could not be texted, so please call them."}` };
}


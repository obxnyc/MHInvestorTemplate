import { NextResponse } from "next/server";
import { requireStaff, supabaseServer } from "@/lib/supabase-server";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { CASE_COLS, toCase } from "@/lib/evictions-data";
import { fileFrom, gaps, nyDay, readFacts, realDay, sayDay, stepBack, toCents } from "@/lib/evictions";
import { money } from "@/lib/court-forms";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export type CaseEvent = { id: string; at: string; who: string | null; body: string };
export type CourtNotice = { id: string; status: string | null; filing: string | null; at: string; url: string | null };

const no = (error: string, status = 400) => NextResponse.json({ error }, { status });
type Ctx = { params: Promise<{ id: string }> };
const ADMINS = "Evictions are open to admins only.";

/** A case's history, and what the court has emailed about it. */
export async function GET(_req: Request, ctx: Ctx) {
  const me = await requireStaff();
  if (!me) return no("not signed in", 401);
  if (me.role !== "admin") return no(ADMINS, 403);
  const { id } = await ctx.params;
  const db = await supabaseServer();
  const [events, one] = await Promise.all([
    db.from("eviction_events").select("id, at, who_name, body").eq("case_id", id).order("at", { ascending: false }),
    db.from("eviction_cases").select("envelope, case_number").eq("id", id).maybeSingle(),
  ]);
  if (events.error || one.error) return no(`The history could not be read: ${(events.error ?? one.error)!.message}`, 500);
  const env = one.data?.envelope as string | null, num = one.data?.case_number as string | null;
  const notices = () => db.from("court_filings").select("id, status, filing_type, created_at, document_url")
    .order("created_at", { ascending: false });
  const heard = num ? await notices().eq("case_number", num)
    : env ? await notices().eq("envelope_number", env) : null;
  return NextResponse.json({
    events: (events.data ?? []).map((e) => ({ id: e.id, at: e.at, who: e.who_name, body: e.body })) as CaseEvent[],
    notices: (heard?.data ?? []).map((n) => ({ id: n.id, status: n.status, filing: n.filing_type,
      at: n.created_at, url: n.document_url })) as CourtNotice[],
    noticesFailed: Boolean(heard?.error),
  });
}

/**
 * Move a case along by one step, and write down that it happened.
 *
 * NOTHING HERE REACHES A COURT, A SHERIFF OR A TENANT. Each step records
 * something a person has already done somewhere else, except the owner's
 * approval, which is given here.
 */
export async function POST(req: Request, ctx: Ctx) {
  const me = await requireStaff();
  if (!me) return no("not signed in", 401);
  if (me.role !== "admin") return no(ADMINS, 403);
  const { id } = await ctx.params;
  const b = await req.json().catch(() => ({})) as Record<string, unknown>;
  const db = supabaseAdmin();

  const { data: row, error: readError } = await db.from("eviction_cases").select(CASE_COLS).eq("id", id).maybeSingle();
  if (readError) return no(readError.message, 500);
  if (!row) return no("That case is no longer on file.", 404);
  const c = toCase(row as Record<string, unknown>);

  const today = nyDay(Date.now());
  const text = (k: string, max = 200) => String(b[k] ?? "").trim().slice(0, max);
  /** A day something already happened: real, and not in the future. */
  const past = (k: string) => { const d = realDay(b[k]); return d && d <= today ? d : ""; };

  /* The status it was read at is part of the write, so two people pressing at
     once cannot both move it. */
  const move = async (patch: Record<string, unknown>, said: string) => {
    const { data, error } = await db.from("eviction_cases")
      .update({ ...patch, updated_at: new Date().toISOString() })
      .eq("id", id).eq("status", c.status).select("id");
    if (error) return no(`That was not saved: ${error.message}`, 500);
    if (!data?.length) return no("This case changed while you were working. Reload and check it.", 409);
    const { error: logError } = await db.from("eviction_events").insert({
      case_id: id, by_staff: me.id, who_name: me.full_name, body: said.slice(0, 2000),
    });
    if (logError) console.error("eviction history not written", { id, error: logError.message });
    return NextResponse.json({ ok: true, said });
  };
  const only = (...s: string[]) => (s.includes(c.status) ? null
    : no("This case has moved on. Reload to see where it stands.", 409));

  switch (b.action) {
    case "facts": {
      const late = only("preparing");
      if (late) return late;
      const facts = readFacts(b.facts);
      const same = JSON.stringify(facts) === JSON.stringify(c.facts);
      /* What was approved is what gets filed. A changed answer needs a new yes. */
      return move({ facts, ...(same ? {} : { approved_at: null, approved_by: null }) },
        !same && c.approvedAt ? "Case details changed. Approval is needed again" : "Case details saved");
    }
    case "approve": {
      const late = only("preparing");
      if (late) return late;
      if (!me.reads_all_dms) return no("Only the owner can approve a filing.", 403);
      const from = fileFrom(c.facts);
      const on = from && from.safe > today && c.facts.ground !== "ended" ? from.safe : today;
      const stop = gaps(c.facts, on).find((g) => g.level === "stop");
      if (stop) return no(stop.say);
      /* The screen the owner read must be the case as it is now. */
      if (text("seen", 60) !== c.updatedAt) return no("The details changed since you opened this. Read them again before approving.", 409);
      return move({ approved_at: new Date().toISOString(), approved_by: me.id }, "Approved for filing");
    }
    case "unapprove": {
      const late = only("preparing");
      if (late) return late;
      return move({ approved_at: null, approved_by: null }, "Approval withdrawn");
    }
    case "filed": {
      const late = only("preparing");
      if (late) return late;
      if (!c.approvedAt) return no("The owner has to approve this case before it is filed.");
      const on = past("on");
      if (!on) return no("Enter the day it was filed.");
      const envelope = text("envelope", 40);
      if (envelope && !/^\d{4,}$/.test(envelope)) return no("The envelope number is digits only. It is on the eFile receipt.");
      const from = fileFrom(c.facts);
      const early = from && c.facts.ground !== "ended" && on < from.earliest;
      return move({ status: "filed", filed_on: on, envelope: envelope || null, returned_why: null },
        `Filed with the court on ${sayDay(on)}${envelope ? `, envelope ${envelope}` : ""}`
        + (early ? ". This was before the waiting period ended" : ""));
    }
    case "number": {
      const late = only("filed");
      if (late) return late;
      const n = text("number", 40).toUpperCase().replace(/\s+/g, "");
      if (!/^\d\dCV[A-Z]*\d+(-\d{3})?$/.test(n)) return no("A case number looks like 26CV001234-690.");
      return move({ case_number: n }, `Case number ${n}`);
    }
    case "returned": {
      const late = only("filed");
      if (late) return late;
      if (c.caseNumber) return no("The clerk already accepted this one. It has a case number.");
      const why = text("why", 500);
      if (why.length < 3) return no("Enter the reason the clerk gave.");
      return move({ status: "preparing", filed_on: null, envelope: null, returned_why: why },
        `Rejected by the clerk: ${why}`);
    }
    case "court": {
      const late = only("filed");
      if (late) return late;
      const t = Date.parse(text("at", 40));
      if (Number.isNaN(t)) return no("Enter the court date and time.");
      const at = new Date(t).toISOString();
      if (nyDay(at) < (c.filedOn ?? today)) return no("The court date is before the case was filed.");
      const place = text("place");
      return move({ court_at: at, court_place: place || null },
        `${c.courtAt ? "Court date moved to" : "Court date"} ${new Date(at).toLocaleString("en-US", {
          timeZone: "America/New_York", weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}`
        + (place ? `, ${place}` : ""));
    }
    case "served": {
      const late = only("filed");
      if (late) return late;
      const on = past("on");
      if (!on) return no("Enter the day the papers went to the sheriff.");
      return move({ service_on: on }, `Papers given to the sheriff on ${sayDay(on)}`);
    }
    case "delivered": {
      const late = only("filed");
      if (late) return late;
      const on = past("on");
      if (!on) return no("Enter the day the tenant was served.");
      if (b.how !== "person" && b.how !== "posted") return no("Choose how the tenant was served.");
      if (on < (c.filedOn ?? "")) return no("That day is before the case was filed.");
      return move({ served_on: on, served_how: b.how },
        `Served on ${sayDay(on)}, ${b.how === "person" ? "in person" : "posted on the door and mailed"}`);
    }
    case "judgment": {
      const late = only("filed");
      if (late) return late;
      const on = past("on");
      if (!on) return no("Enter the day of the judgment.");
      if (on < (c.filedOn ?? "")) return no("The judgment is dated before the case was filed.");
      const cents = toCents(text("money", 20));
      if (cents === undefined) return no("Enter the amount as dollars, or leave it empty.");
      return move({ status: "judgment", judgment_on: on, money_cents: cents },
        `Judgment for the landlord on ${sayDay(on)}${cents ? `, $${money(cents)}` : ", possession only"}`);
    }
    case "appeal": {
      const late = only("judgment");
      if (late) return late;
      const on = past("on");
      if (!on) return no("Enter the day the tenant appealed.");
      return move({ status: "appeal", appeal_on: on }, `Tenant appealed on ${sayDay(on)}`);
    }
    case "writ": {
      const late = only("judgment", "appeal");
      if (late) return late;
      const on = past("on");
      if (!on) return no("Enter the day the writ was requested.");
      if (on < (c.judgmentOn ?? "")) return no("The writ is dated before the judgment.");
      return move({ status: "writ", writ_on: on }, `Writ of possession requested on ${sayDay(on)}`);
    }
    case "lockout": {
      const late = only("writ");
      if (late) return late;
      const t = Date.parse(text("at", 40));
      if (Number.isNaN(t)) return no("Enter the day and time the sheriff gave.");
      const at = new Date(t).toISOString();
      return move({ lockout_at: at }, `Sheriff's lockout set for ${new Date(at).toLocaleString("en-US", {
        timeZone: "America/New_York", weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}`);
    }
    case "possession": {
      const late = only("writ");
      if (late) return late;
      const on = past("on");
      if (!on) return no("Enter the day the home was returned.");
      return move({ status: "possession", possession_on: on }, `Home returned on ${sayDay(on)}`);
    }
    case "close": {
      if (c.status === "closed") return no("This case is already closed.", 409);
      const why = text("why", 300);
      if (why.length < 3) return no("Say why the case is closing.");
      return move({ status: "closed", closed_on: today, closed_why: why }, `Case closed: ${why}`);
    }
    case "back": {
      const patch = stepBack(c);
      if (!patch) return no("There is no step to undo.");
      const { data: twin, error } = c.status === "closed" && c.contactId
        ? await db.from("eviction_cases").select("id").eq("contact_id", c.contactId).neq("status", "closed").limit(1)
        : { data: [], error: null };
      if (error) return no(error.message, 500);
      if (twin?.length) return no("This tenant already has another open case.");
      return move(patch, c.status === "closed" ? "Case reopened" : "Last step undone");
    }
    case "note": {
      const note = text("note", 1500);
      if (!note) return no("Write the note first.");
      return move({}, note);
    }
    default: return no("Unknown step.");
  }
}

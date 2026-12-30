import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { cronKeyOk } from "@/lib/cron-key";
import { jobsLink } from "@/lib/dispatch";
import { logJob } from "@/lib/job-log";
import { publicBase } from "@/lib/twilio";
import { askedAbout, loadVisit, tellPerson, textTenant, visitLink, type Visit } from "@/lib/visit-flow";
import { firstName, reminderDue, say } from "@/lib/visit-talk";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Forty-five minutes before a visit: the tenant, and everybody going.
 *
 * Woken by the database every five minutes, and only while a visit is close
 * (083). EACH TEXT IS CLAIMED BEFORE IT IS SENT, keyed on the visit's own time:
 * two wakes send it once, and a visit that moves is a new visit with a new
 * reminder. The work order is read again before every text, because somebody
 * may cancel between the first and the second.
 */
export async function GET(req: Request) {
  if (!(await cronKeyOk(req, "clock_cron_ok"))) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const db = supabaseAdmin(), base = publicBase(req), started = Date.now();
  const { data: soon, error } = await db.from("work_orders").select("id, scheduled_for")
    .gte("scheduled_for", new Date(started).toISOString())
    .lte("scheduled_for", new Date(started + 45 * 60e3).toISOString())
    .not("status", "in", "(done,cancelled,needs_parts)").limit(50);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const on = (v: Visit | null) => v && v.reminders && v.from && reminderDue(v.from, Date.now())
    && !["done", "cancelled", "needs_parts"].includes(v.status) ? v : null;
  const once = async (v: Visit, who: string, body: string, send: () => Promise<boolean>) => {
    const key = `remind:${v.id}:${Date.parse(v.from!)}:${who}`;
    const { error: taken } = await db.from("visit_texts").insert({ key, work_order_id: v.id, body });
    if (taken) return null;
    const ok = await send().catch(() => false);
    await db.from("visit_texts").update({ ok }).eq("key", key);
    return ok;
  };

  let sent = 0, failed = 0;
  for (const { id } of soon ?? []) {
    if (Date.now() - started > 40_000) break; // the next wake carries on
    const v = on(await loadVisit(db, id));
    if (!v || !v.people.length) continue;
    const note = async (ok: boolean | null, name: string) => {
      if (ok === null) return;
      if (ok) sent++; else failed++;
      await logJob(db, id, "note", ok ? `Reminder sent to ${name}`
        : `The reminder to ${name} did NOT go through. Please call them.`, { name: "Automatic" });
    };

    const { data: q } = await db.from("visit_requests").select("confirmed, visit_at").eq("work_order_id", id).maybeSingle();
    const confirmed = Boolean(q?.confirmed && q.visit_at && Date.parse(q.visit_at) === Date.parse(v.from!));

    for (const p of v.people) {
      const now = on(await loadVisit(db, id));
      if (!now || now.from !== v.from) break;
      if (p.kind === "contact" && !p.phone) continue;
      const text = say.remindCrew({ who: [], place: v.place, from: v.from!, to: v.to, confirmed, tenant: v.tenant?.name ?? null,
        link: v.tenant?.phone ? (p.kind === "contact" ? await jobsLink(db, p.id, base) : null) ?? `${base}/jobs?job=${id}` : null });
      await note(await once(v, p.id, text, () => tellPerson(db, v, p, text, base)), p.name ?? "the technician");
    }

    const now = on(await loadVisit(db, id));
    if (!now || now.from !== v.from || !now.tenant?.phone) continue;
    const text = say.remindTenant({ who: now.people.map((p) => p.name), place: now.place, from: now.from!, to: now.to,
      tenant: now.tenant.name, confirmed, link: await visitLink(db, now, base) });
    await note(await once(now, "tenant", text, async () => {
      const ok = await textTenant(db, now, text, base);
      if (ok) await askedAbout(db, now, confirmed);
      return ok;
    }), firstName(now.tenant.name) || "the tenant");
  }
  return NextResponse.json({ ok: true, visits: soon?.length ?? 0, sent, failed });
}

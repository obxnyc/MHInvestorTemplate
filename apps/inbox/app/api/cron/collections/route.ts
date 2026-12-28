import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { cronKeyOk } from "@/lib/cron-key";
import { newYork } from "@/lib/delinquency";
import { draftsToday, readSettings, sendDrafts, syncCollections, textable } from "@/lib/collections-sync";
import { checkReturns, enterAll } from "@/lib/returns-sync";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * The hourly read, woken by pg_cron (069).
 *
 * Reads every balance and every returned payment. What it may DO is two
 * switches, both off until the owner turns them on: entering returned payments
 * in Rent Manager, and texting.
 *
 *   ?dry=1  read, but enter nothing, send nothing, and say what would go.
 */
async function handle(req: Request) {
  if (!(await cronKeyOk(req, "report_key_ok"))) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const started = Date.now(), dry = new URL(req.url).searchParams.get("dry") === "1";
  const db = supabaseAdmin();
  try {
    const sync = await syncCollections(db, 32);
    const s = await readSettings(db);
    const returns = await checkReturns(db, s.nsfFeeCents, 8);
    const entered = !dry && s.returnsMode === "auto" ? await enterAll(db, s.nsfFeeCents, started + 50_000) : null;

    /* From the send hour on, not only during it: a wake that was missed or
       slow is made up by the next, and the ledger stops a second text. */
    const hour = newYork(new Date()).hour, open = hour >= s.sendHour && textable(hour);
    let texts: unknown = null;
    if (dry) {
      const { drafts, skipped } = await draftsToday(db, s);
      texts = { would: drafts.map((d) => ({ id: d.rmTenantId, kind: d.kind })), skipped: skipped.map((x) => ({ id: x.rmTenantId, why: x.why })) };
    } else if (s.sending && s.autoSend && open && sync.ok && !sync.partial) {
      texts = await sendDrafts(db, (await draftsToday(db, s)).drafts, null);
    }
    console.log("cron/collections", { sync, returns, entered, texts });
    return NextResponse.json({ sync, returns, entered, texts }, { status: sync.ok ? 200 : 502 });
  } catch (e) {
    console.error("cron/collections failed", e);
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}

export const GET = handle;
export const POST = handle;

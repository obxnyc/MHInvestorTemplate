import { NextResponse } from "next/server";
import { requireStaff } from "@/lib/supabase-server";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { isDesk } from "@/lib/roles";
import { readSettings } from "@/lib/collections-sync";
import { checkReturns, fileReport } from "@/lib/returns-sync";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** A Zego returns report put in by hand: one from before the emails were
 *  forwarded, or the day the forward did not arrive. */
export async function POST(req: Request) {
  const me = await requireStaff();
  if (!me || !isDesk(me.role)) return NextResponse.json({ error: "not allowed" }, { status: 403 });
  const files = (await req.formData().catch(() => null))?.getAll("file").filter((f): f is File => f instanceof File) ?? [];
  if (!files.length) return NextResponse.json({ error: "Choose the report from Zego." }, { status: 400 });
  if (files.length > 40 || files.some((f) => f.size > 5_000_000)) return NextResponse.json({ error: "That is too large to be a Zego report." }, { status: 400 });
  const db = supabaseAdmin();
  try {
    let added = 0, found = 0;
    const problems: string[] = [];
    for (const f of files) {
      const r = await fileReport(db, new Uint8Array(await f.arrayBuffer()), { source: "upload", by: me.id, trusted: true });
      added += r.added; found += r.found;
      problems.push(...r.problems.map((p) => `${f.name}: ${p}`));
    }
    if (!found) return NextResponse.json({ error: problems.join(" ") }, { status: 400 });
    const c = await checkReturns(db, (await readSettings(db)).nsfFeeCents, 30);
    return NextResponse.json({ ok: true, said: [
      `${found} returned ${found === 1 ? "payment" : "payments"} read, ${added} new.`,
      c.standing ? `${c.standing} still ${c.standing === 1 ? "shows" : "show"} as paid in Rent Manager.` : "", c.error ?? "", ...problems,
    ].filter(Boolean).join(" ") });
  } catch (e) {
    return NextResponse.json({ error: `The report could not be saved: ${(e as Error).message}` }, { status: 500 });
  }
}

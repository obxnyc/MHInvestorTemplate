import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { onJob } from "@/lib/on-job";
import { publicBase } from "@/lib/twilio";
import { calledTenant } from "@/lib/visit-flow";

export const runtime = "nodejs";
export const maxDuration = 60;

/** The person going, saying what came of calling the tenant. */
export async function POST(req: Request, ctx: { params: Promise<{ token: string }> }) {
  const { token } = await ctx.params;
  const missing = NextResponse.json({ error: "not found" }, { status: 404 });
  if (!token || token.length < 32) return missing;
  const db = supabaseAdmin();
  const { data: vendor } = await db.from("contacts").select("id, full_name").eq("jobs_token", token).maybeSingle();
  if (!vendor) return missing;
  const b = await req.json().catch(() => ({}));
  if (!(await onJob(db, String(b.jobId ?? ""), vendor.id))) return missing;
  const out = await calledTenant(db, String(b.jobId), { result: String(b.result ?? ""), seen: b.seen ? String(b.seen) : null,
    when: b.when ? String(b.when) : null }, { id: vendor.id, name: vendor.full_name }, publicBase(req));
  return "error" in out ? NextResponse.json(out, { status: 409 }) : NextResponse.json({ ok: true, ...out });
}

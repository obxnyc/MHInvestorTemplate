import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { onJob } from "@/lib/on-job";
import { publicBase } from "@/lib/twilio";
import { callTenant } from "@/lib/tenant-call";

export const runtime = "nodejs";

/** The person going, calling the tenant from the company number. */
export async function POST(req: Request, ctx: { params: Promise<{ token: string }> }) {
  const { token } = await ctx.params;
  const missing = NextResponse.json({ error: "not found" }, { status: 404 });
  if (!token || token.length < 32) return missing;
  const db = supabaseAdmin();
  const { data: vendor } = await db.from("contacts").select("id, full_name, phone").eq("jobs_token", token).maybeSingle();
  if (!vendor) return missing;
  const { jobId } = await req.json().catch(() => ({}));
  if (!(await onJob(db, String(jobId ?? ""), vendor.id))) return missing;
  const { data: open } = await db.from("work_orders").select("id").eq("id", String(jobId))
    .not("status", "in", "(done,cancelled)").maybeSingle();
  if (!open) return NextResponse.json({ error: "This work order is already closed." }, { status: 409 });
  const out = await callTenant(db, open.id, { phone: vendor.phone, name: vendor.full_name }, publicBase(req));
  return "error" in out ? NextResponse.json(out, { status: 409 }) : NextResponse.json({ ok: true, ...out });
}

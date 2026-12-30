import { NextResponse } from "next/server";
import { requireStaff } from "@/lib/supabase-server";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { canWorkRepairs } from "@/lib/roles";
import { publicBase } from "@/lib/twilio";
import { callTenant } from "@/lib/tenant-call";
import { workerFor } from "@/lib/worker-for";

export const runtime = "nodejs";

/** Ring my phone, then the tenant, from the company number. */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const me = await requireStaff();
  if (!me) return NextResponse.json({ error: "not signed in" }, { status: 401 });
  if (!canWorkRepairs(me.role)) return NextResponse.json({ error: "not allowed" }, { status: 403 });
  const { id } = await ctx.params;
  const db = supabaseAdmin();
  const { data: own } = await db.from("staff").select("forward_to").eq("id", me.id).maybeSingle();
  const phone = (own?.forward_to as string | null) || (await workerFor(db, me.full_name))?.phone || null;
  const out = await callTenant(db, id, { phone, name: me.full_name, staffId: me.id }, publicBase(req));
  return "error" in out ? NextResponse.json(out, { status: 409 }) : NextResponse.json({ ok: true, ...out });
}

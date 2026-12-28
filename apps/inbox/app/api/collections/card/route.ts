import { NextResponse } from "next/server";
import { requireStaff } from "@/lib/supabase-server";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { canSeeOffice } from "@/lib/roles";
import { livesThere, OWES } from "@/lib/collections";
import { tenants } from "@/lib/collections-sync";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * What a conversation needs to know about the person's rent: what they owe and
 * the one next step. Null when there is nothing to say, because a conversation
 * about a dripping tap does not need a rent line on it.
 */
export async function GET(req: Request) {
  const me = await requireStaff();
  if (!me || !canSeeOffice(me.role)) return NextResponse.json({ card: null });
  const contactId = new URL(req.url).searchParams.get("contact");
  if (!contactId) return NextResponse.json({ card: null });
  const db = supabaseAdmin();
  const { data: c } = await db.from("contacts").select("rm_tenant_id").eq("id", contactId).maybeSingle();
  if (!c?.rm_tenant_id) return NextResponse.json({ card: null });
  const [t] = await tenants(db, [Number(c.rm_tenant_id)]).catch(() => []);
  if (!t || !(t.returnedCents || t.evictionOpen || (livesThere(t.status) && t.balanceCents >= OWES))) return NextResponse.json({ card: null });
  return NextResponse.json({ card: {
    id: t.rmTenantId, balanceCents: t.balanceCents, say: t.step.say, yours: t.step.tab === "you", fresh: t.fresh,
  } });
}

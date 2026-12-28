import { NextResponse } from "next/server";
import { requireStaff, supabaseServer } from "@/lib/supabase-server";
import { find } from "@/lib/find";
import { homeAddress } from "@/lib/evictions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export type Tenant = { id: string; name: string; where: string };

/** Tenants to start a case for, by name or home, or the one Rent Manager id
 *  the rent screen sends. */
export async function GET(req: Request) {
  const me = await requireStaff();
  if (!me) return NextResponse.json({ error: "not signed in" }, { status: 401 });
  if (me.role !== "admin") return NextResponse.json({ error: "Evictions are open to admins only." }, { status: 403 });
  const at = new URL(req.url).searchParams;
  const q = (at.get("q") ?? "").trim(), rm = Number(at.get("tenant") ?? NaN);
  const db = await supabaseServer();
  let ask = db.from("contacts")
    .select("id, full_name, rm_tenant_id, units(label, properties(name, address))")
    .not("rm_tenant_id", "is", null);
  if (Number.isInteger(rm)) ask = ask.eq("rm_tenant_id", rm);
  else if (q.length < 2) return NextResponse.json({ people: [] });
  const { data, error } = await ask.limit(5000);
  if (error) return NextResponse.json({ error: `Tenants could not be read: ${error.message}` }, { status: 500 });
  const all: Tenant[] = (data ?? []).map((c) => {
    const u = c.units as unknown as { label: string | null; properties: { address: string | null } | null } | null;
    const h = homeAddress(u?.label ?? "", u?.properties?.address ?? "");
    return { id: c.id as string, name: (c.full_name as string | null) ?? "No name on file",
      where: [h.street, h.city].filter(Boolean).join(", ") };
  });
  if (Number.isInteger(rm)) return NextResponse.json({ people: all.slice(0, 1) });
  const { hits, close } = find(q, all, (p) => ({ place: [p.where], words: [p.name] }));
  return NextResponse.json({ people: [...hits, ...close].slice(0, 8) });
}

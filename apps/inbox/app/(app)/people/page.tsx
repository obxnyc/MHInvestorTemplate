import { WORKERS } from "@/lib/workers";
import { requireStaff, supabaseServer } from "@/lib/supabase-server";
import { redirect } from "next/navigation";
import { prettyPhone } from "@/lib/format";
import PeopleAdmin from "@/components/PeopleAdmin";
import { isField } from "@/lib/roles";

export const dynamic = "force-dynamic";

/** Everyone the shared line knows: the people who work here, and the trades. */
export default async function People(
  { searchParams }: { searchParams: Promise<{ tab?: string }> },
) {
  const me = await requireStaff();
  if (me?.role !== "admin" && me?.role !== "office") redirect("/");
  const { tab = "office" } = await searchParams;

  const supabase = await supabaseServer();
  const [{ data: staff }, { data: vendors }, { count: requests }] = await Promise.all([
    supabase.from("staff").select("id, full_name, role, forward_to, active, created_at, hidden_areas")
      .order("full_name"),
    supabase.from("contacts").select("id, full_name, phone")
      .in("party", WORKERS).order("full_name"),
    // Only an admin can read these at all, so for anyone else the count comes
    // back null and the tab is not offered.
    supabase.from("access_requests").select("id", { count: "exact", head: true })
      .eq("status", "pending"),
  ]);

  const office = (staff ?? []).filter((s) => s.role === "admin" || s.role === "office");
  const field = (staff ?? []).filter((s) => isField(s.role));

  return (
    <PeopleAdmin
      tab={tab}
      isAdmin={me.role === "admin"}
      office={office}
      field={field}
      requests={requests ?? 0}
      vendors={(vendors ?? []).map((v) => ({
        id: v.id,
        full_name: v.full_name ?? prettyPhone(v.phone),
        phone: prettyPhone(v.phone),
      }))}
    />
  );
}

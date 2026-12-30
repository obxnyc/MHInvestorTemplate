import { redirect } from "next/navigation";
import { requireStaff } from "@/lib/supabase-server";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { deviceName } from "@/lib/device-name";
import { isDesk } from "@/lib/roles";
import PhoneAlerts from "@/components/PhoneAlerts";

export const dynamic = "force-dynamic";

export default async function Alerts() {
  const staff = await requireStaff();
  if (!staff) redirect("/login");
  const { data, error } = await supabaseAdmin().from("push_subscriptions")
    .select("id, user_agent, created_at").eq("staff_id", staff.id)
    .order("created_at", { ascending: false });
  return (
    <PhoneAlerts desk={isDesk(staff.role)}
      devices={error ? null : (data ?? []).map((d) => ({
        id: d.id as string, name: deviceName(d.user_agent),
        since: new Date(d.created_at).toLocaleDateString("en-US",
          { month: "short", day: "numeric", year: "numeric", timeZone: "America/New_York" }),
      }))} />
  );
}

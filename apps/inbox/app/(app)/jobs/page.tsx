import { canSeeRepairs } from "@/lib/roles";
import { requireStaff } from "@/lib/supabase-server";
import { redirect } from "next/navigation";
import MaintenanceDesk from "@/components/MaintenanceDesk";

export const dynamic = "force-dynamic";

export default async function Jobs(
  { searchParams }: { searchParams: Promise<{ job?: string }> },
) {
  const staff = await requireStaff();
  if (!staff || !canSeeRepairs(staff.role)) redirect("/");
  return <MaintenanceDesk initialJob={(await searchParams).job ?? null} />;
}

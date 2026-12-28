import { canSeeOffice } from "@/lib/roles";
import { requireStaff } from "@/lib/supabase-server";
import { redirect } from "next/navigation";
import CollectionsDesk from "@/components/CollectionsDesk";

export const dynamic = "force-dynamic";
export const metadata = { title: "Collections — Larabee Homes" };

export default async function Collections({ searchParams }: { searchParams: Promise<{ tenant?: string }> }) {
  const staff = await requireStaff();
  if (!staff || !canSeeOffice(staff.role)) redirect("/");
  const id = Number((await searchParams).tenant);
  return <CollectionsDesk initial={Number.isInteger(id) && id > 0 ? id : null} />;
}

import { redirect } from "next/navigation";
import { requireStaff } from "@/lib/supabase-server";
import EvictionsDesk from "@/components/EvictionsDesk";

export const dynamic = "force-dynamic";

/** Admins only, like Court filings, and enforced again by row-level security:
 *  who is being evicted is nobody else's business. */
export default async function Evictions(
  { searchParams }: { searchParams: Promise<{ case?: string; tenant?: string }> },
) {
  const staff = await requireStaff();
  if (staff?.role !== "admin") redirect("/");
  const at = await searchParams;
  return <EvictionsDesk initialCase={at.case ?? null} tenant={at.tenant ?? null} />;
}

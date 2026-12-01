import { requireStaff } from "@/lib/supabase-server";
import { redirect } from "next/navigation";
import ProjectScreen from "@/components/ProjectScreen";

export const dynamic = "force-dynamic";
export const metadata = { title: "Project — Larabee Homes" };

export default async function Project({ params }: { params: Promise<{ id: string }> }) {
  const me = await requireStaff();
  if (!me) redirect("/login");
  const { id } = await params;
  return <ProjectScreen id={id} />;
}

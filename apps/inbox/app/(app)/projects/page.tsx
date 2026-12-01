import { requireStaff } from "@/lib/supabase-server";
import { redirect } from "next/navigation";
import { isDesk } from "@/lib/roles";
import ProjectsBoard from "@/components/ProjectsBoard";

export const dynamic = "force-dynamic";
export const metadata = { title: "Projects — Larabee Homes" };

export default async function Projects() {
  const me = await requireStaff();
  if (!me) redirect("/login");
  return <ProjectsBoard desk={isDesk(me.role)} />;
}

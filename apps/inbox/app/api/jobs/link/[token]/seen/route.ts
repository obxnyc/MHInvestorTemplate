import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase-admin";

export const runtime = "nodejs";

/** The link was opened. Asked by the page once it is on a screen, because a
 *  phone fetches a link to draw its preview before anybody has touched it. */
export async function POST(_req: Request, ctx: { params: Promise<{ token: string }> }) {
  const { token } = await ctx.params;
  if (!token || token.length < 32) return NextResponse.json({ error: "not found" }, { status: 404 });
  const { error } = await supabaseAdmin().from("contacts")
    .update({ jobs_seen_at: new Date().toISOString() }).eq("jobs_token", token);
  if (error) console.error("link opening not recorded", error.message);
  return NextResponse.json({ ok: !error });
}

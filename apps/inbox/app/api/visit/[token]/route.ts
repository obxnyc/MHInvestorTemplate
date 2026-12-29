import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { publicBase } from "@/lib/twilio";
import { proposeWindow } from "@/lib/visit-flow";

export const runtime = "nodejs";
export const maxDuration = 60;

/** A tenant choosing a window. The token is the credential and buys one thing:
 *  asking for one of the windows on offer. It schedules nothing. */
export async function POST(req: Request, ctx: { params: Promise<{ token: string }> }) {
  const { token } = await ctx.params;
  if (!token || token.length < 32) return NextResponse.json({ error: "not found" }, { status: 404 });
  const { from } = await req.json().catch(() => ({}));
  const error = await proposeWindow(supabaseAdmin(), token, String(from ?? ""), publicBase(req));
  return error ? NextResponse.json({ error }, { status: 409 }) : NextResponse.json({ ok: true });
}

import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { publicBase } from "@/lib/twilio";
import { proposeWindow, tapAnswer } from "@/lib/visit-flow";

export const runtime = "nodejs";
export const maxDuration = 60;

/** A tenant answering about their visit. The token is the credential, and buys
 *  answers about this one visit: yes, cancel, or a window that somebody still
 *  has to confirm. */
export async function POST(req: Request, ctx: { params: Promise<{ token: string }> }) {
  const { token } = await ctx.params;
  if (!token || token.length < 32) return NextResponse.json({ error: "not found" }, { status: 404 });
  const { from, answer, visit } = await req.json().catch(() => ({}));
  const error = ["yes", "gone", "window", "other"].includes(answer)
    ? await tapAnswer(supabaseAdmin(), token, answer, visit ? String(visit) : null, publicBase(req))
    : await proposeWindow(supabaseAdmin(), token, String(from ?? ""), publicBase(req));
  return error ? NextResponse.json({ error }, { status: 409 }) : NextResponse.json({ ok: true });
}

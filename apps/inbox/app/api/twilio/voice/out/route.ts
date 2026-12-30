import { NextResponse } from "next/server";
import { formToObject, checkTwilioSignature, publicBase } from "@/lib/twilio";
import { escapeXml, say, twiml } from "@/lib/voice";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { realPhone } from "@/lib/format";
import { firstName } from "@/lib/visit-talk";
import { logJob } from "@/lib/job-log";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * A call to a tenant, on the phone of whoever pressed the button.
 *
 *   c  the call   j  the work order   w  who is calling   s  the step
 *
 * They press 1 first: a phone that is off answers with its owner's voicemail,
 * and a mailbox must never be put through to a tenant.
 */
export async function POST(req: Request) {
  const url = new URL(req.url);
  const params = formToObject(await req.text());
  const sig = checkTwilioSignature(req, `/api/twilio/voice/out${url.search}`, params);
  if (!sig.ok) return new NextResponse(sig.reason, { status: sig.status });

  const db = supabaseAdmin();
  const at = (k: string) => url.searchParams.get(k) ?? "";
  const { data: call } = await db.from("calls")
    .select("id, line, initiated_by, contacts(full_name, phone)").eq("id", at("c")).maybeSingle();
  const tenant = call?.contacts as unknown as { full_name: string | null; phone: string | null } | null;
  const phone = realPhone(tenant?.phone ?? null);
  if (!call?.line || !phone) return twiml(say("Sorry, the call could not be connected.") + "<Hangup/>");
  const who = firstName(tenant?.full_name) || "the tenant";
  const next = (s: string) => `${publicBase(req)}/api/twilio/voice/out?${
    escapeXml(new URLSearchParams({ c: call.id, j: at("j"), w: at("w"), s }).toString())}`;

  if (at("s") === "end") {
    const talked = params.DialCallStatus === "completed", secs = Number(params.DialCallDuration) || 0;
    /* Only the first time: the carrier repeats a webhook it is unsure of. */
    const { data: first } = await db.from("calls").update({ ended_at: new Date().toISOString(),
      duration_seconds: talked ? secs : 0 }).eq("id", call.id).is("ended_at", null).select("id");
    if (first?.length && at("j")) {
      await logJob(db, at("j"), "note", talked
        ? `Call from ${at("w")} to ${who} ended after ${secs < 60 ? `${secs} seconds` : `${Math.round(secs / 60)} min`}`
        : `${who} did not answer the call from ${at("w")}`, { staffId: call.initiated_by, name: at("w") });
    }
    return twiml((talked ? "" : say(`${who} did not answer.`)) + "<Hangup/>");
  }
  if (at("s") === "go") {
    if (params.Digits !== "1") return twiml("<Hangup/>");
    return twiml(`<Dial callerId="${escapeXml(call.line)}" timeout="30" action="${next("end")}" method="POST">`
      + `<Number>${escapeXml(phone)}</Number></Dial>`);
  }
  return twiml(`<Gather numDigits="1" timeout="8" action="${next("go")}" method="POST">`
    + say(`Larabee Homes. Press 1 to call ${who}.`) + "</Gather><Hangup/>");
}

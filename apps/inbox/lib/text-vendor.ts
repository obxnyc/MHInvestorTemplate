import type { SupabaseClient } from "@supabase/supabase-js";
import { twilioClient, toMsgStatus, canSmsFromLine } from "./twilio";
import { realPhone } from "./format";

/**
 * Text somebody we send work to, into their own thread.
 *
 * In the thread, because that is where the answer comes back. A job used to
 * be texted straight to the carrier with nothing written down, so the plumber
 * replying "Thursday" opened a conversation that did not show what he was
 * replying to.
 *
 * Says whether it went. The message is recorded either way: one that failed
 * is exactly what the next person needs to see.
 */
export async function textVendor(
  db: SupabaseClient,
  o: { contactId: string; phone: string | null; text: string;
       /** Null for a text the app sent by itself. */
       staffId: string | null; base: string;
       /** Their conversation, where it is already known. */
       threadId?: string;
       /** What it said before it was put into their language. */
       english?: string | null },
): Promise<{ ok: true; threadId: string } | { ok: false; error: string }> {
  const to = realPhone(o.phone);
  if (!to) return { ok: false, error: "There is no mobile number on file for them." };
  if (!canSmsFromLine(to)) return { ok: false, error: "That number can't be texted from our line." };

  const { data: open, error: findError } = o.threadId ? { data: { id: o.threadId }, error: null } : await db.from("conversations").select("id")
    .eq("contact_id", o.contactId).neq("status", "closed")
    .order("last_message_at", { ascending: false }).limit(1).maybeSingle();
  if (findError) return { ok: false, error: findError.message };

  let threadId = open?.id as string | undefined;
  if (!threadId) {
    const { data: made, error } = await db.from("conversations").insert({
      contact_id: o.contactId, category: "vendor", category_confidence: 1,
      subject: o.text.split("\n")[0]!.slice(0, 80),
    }).select("id").single();
    if (error || !made) return { ok: false, error: error?.message ?? "Could not open their thread." };
    threadId = made.id as string;
  }

  let sid: string | null = null;
  let status = "failed";
  try {
    const sent = await twilioClient().messages.create({
      to, body: o.text,
      messagingServiceSid: process.env.TWILIO_MESSAGING_SERVICE_SID,
      statusCallback: `${o.base}/api/twilio/status`,
    });
    sid = sent.sid;
    status = toMsgStatus(sent.status);
  } catch (e) {
    console.error("vendor text failed", e);
  }

  const { error: writeError } = await db.from("messages").insert({
    conversation_id: threadId, direction: "outbound", body: o.text,
    twilio_sid: sid, status, sent_by: o.staffId,
    ...(o.english ? { body_en: o.english } : {}),
  });
  if (writeError) console.error("vendor text not written to the thread", writeError);
  await db.from("conversations").update({
    last_message_at: new Date().toISOString(), ...(o.threadId ? {} : { status: "open" }),
    last_message_preview: (o.english ?? o.text).slice(0, 160),
  }).eq("id", threadId);

  return status === "failed"
    ? { ok: false, error: "The text did not go through." }
    : { ok: true, threadId };
}

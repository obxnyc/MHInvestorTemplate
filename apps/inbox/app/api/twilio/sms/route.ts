import { after, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { checkTwilioSignature, formToObject, publicBase, toE164 } from "@/lib/twilio";
import { pushToStaff, pushToTeam, CLAIM_ACTIONS } from "@/lib/push";
import { staffOnThread } from "@/lib/worker-for";
import { classify, needsReview, shouldRecategorise } from "@/lib/classify";
import { openInquiry, knownPlaces } from "@/lib/inquiry";
import { prettyPhone } from "@/lib/format";
import { storeInboundMedia } from "@/lib/media";
import { toEnglish } from "@/lib/translate";
import { escapeXml } from "@/lib/voice";
import { parseTransfer, resolveTarget } from "@/lib/transfer-words";
import { transferCall } from "@/lib/transfer";
import { readReply } from "@/lib/visit-flow";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: Request) {
  // Read the body as TEXT first. Calling req.formData() consumes the stream and
  // leaves nothing to hash, which is the usual reason signature checks fail.
  const raw = await req.text();
  const params = formToObject(raw);

  const sig = checkTwilioSignature(req, "/api/twilio/sms", params);
  if (!sig.ok) return new NextResponse(sig.reason, { status: sig.status });

  const sid = params.MessageSid;
  const from = toE164(params.From ?? "");
  const body = params.Body ?? "";
  const db = supabaseAdmin();

  // Twilio retries on any non-2xx. A duplicated tenant message is worse than a
  // dropped one, so the unique index on twilio_sid is the real guard and this
  // is just the fast path.
  const { data: seen } = await db
    .from("messages").select("id").eq("twilio_sid", sid).maybeSingle();
  if (seen) return xml();

  // "transfer Samantha", texted by somebody who is on a call from the office
  // line. Handled before anything else: it is an instruction to the phone
  // system, not a message to file, and it must not open a thread.
  const wanted = parseTransfer(body);
  if (wanted !== null) {
    const handled = await transferByText(from, wanted, new URL(req.url).origin);
    if (handled) return xml(handled);
  }

  // Contacts are keyed on E.164 so an inbound text always finds its person.
  let { data: contact } = await db
    .from("contacts").select("id, party, unit_id, language").eq("phone", from).maybeSingle();
  if (!contact) {
    const { data } = await db
      .from("contacts").insert({ phone: from, party: "other" })
      .select("id, party, unit_id, language").single();
    contact = data!;
  }

  // Translated before anything else looks at it, because everything else --
  // the classifier, the summary, the person reading the list -- is reading
  // English. A Spanish repair request that reaches the classifier untranslated
  // is a repair request nobody routes.
  const translation = await toEnglish(body);
  const english = translation?.english ?? null;
  const readable = english ?? body;

  // Remembered on the contact so replies go out in the language they read,
  // without anyone having to notice and set it.
  if (translation && translation.language !== "en"
      && contact.language !== translation.language) {
    await db.from("contacts").update({ language: translation.language }).eq("id", contact.id);
  }

  // At most one open conversation per contact, enforced by a partial unique
  // index, so inbound messages have an unambiguous home.
  let { data: convo } = await db
    .from("conversations").select("id, team_id, category")
    .eq("contact_id", contact.id).neq("status", "closed").maybeSingle();

  if (!convo) {
    // Who is texting matters more than what they said. A sitting tenant asking
    // "is it still available" is not a new prospect.
    const { count: priorConversations } = await db
      .from("conversations").select("id", { count: "exact", head: true })
      .eq("contact_id", contact.id);

    const result = await classify(readable, "sms", {
      party: contact.party,
      hasUnit: !!contact.unit_id,
      priorConversations: priorConversations ?? 0,
    });

    // Below the confidence threshold the thread is left unrouted and
    // unassigned, so it surfaces in Needs review rather than being filed
    // confidently into the wrong team's queue.
    const uncertain = needsReview(result);
    const { data: team } = uncertain
      ? { data: null }
      : await db.from("teams").select("id").eq("category", result.category).maybeSingle();

    const { data } = await db.from("conversations").insert({
      contact_id: contact.id,
      category: result.category,
      category_confidence: result.confidence,
      team_id: team?.id ?? null,
      subject: (result.urgent ? "URGENT " : "") + (result.summary ?? readable.slice(0, 70)),
    }).select("id, team_id, category").single();
    convo = data!;
  } else {
    // The subject can change inside one thread. Every inbound message is
    // classified, not only the first -- see shouldRecategorise for what is
    // allowed to happen to the answer.
    const result = await classify(readable, "sms", {
      party: contact.party,
      hasUnit: !!contact.unit_id,
      priorConversations: 1,
    });

    const move = shouldRecategorise(convo.category, result);
    if (move) {
      const { data: team } = await db
        .from("teams").select("id").eq("category", move.category).maybeSingle();
      await db.from("conversations").update({
        category: move.category,
        category_confidence: result.confidence,
        team_id: team?.id ?? convo.team_id,
      }).eq("id", convo.id);

      // Written into the thread, not just changed underneath it. Someone who
      // filed this as a rent question needs to see that it moved and why,
      // rather than finding it in another queue and assuming a mistake.
      await db.from("notes").insert({
        conversation_id: convo.id,
        author_id: null,
        kind: "event",
        body: `Moved to ${move.category.replace("_", " ")}${move.urgent ? " — urgent" : ""}`
          + ` because of: "${readable.slice(0, 80)}"`,
      });

      convo = { ...convo, category: move.category, team_id: team?.id ?? convo.team_id };
    }
  }

  // A text from somebody looking for a home is the commonest leasing enquiry
  // there is -- the number off a sign -- and until now it became a thread and
  // nothing else.
  //
  // Read on EVERY inbound message from a prospect, not only the first. The
  // preferences arrive over a conversation: "is 3114 still open?", then "3
  // bedroom if you have one", then "under 900", then "June". Reading only the
  // opening text would file the first of those and miss the three that say
  // what they actually want. mergeWanted is what makes that safe -- a later
  // message silent about the bedrooms leaves the bedrooms alone.
  if (convo.category === "prospect") {
    try {
      await openInquiry(db, {
        contactId: contact.id,
        conversationId: convo.id,
        source: "sms",
        text: readable,
        places: await knownPlaces(db),
      });
    } catch (e) {
      console.error("sms could not open an inquiry", { conversation: convo.id, e });
    }
  }

  const incoming: string[] = [];
  const n = parseInt(params.NumMedia ?? "0", 10);
  for (let i = 0; i < n; i++) if (params[`MediaUrl${i}`]) incoming.push(params[`MediaUrl${i}`]);

  // Copied into our own storage before the message is written, so the row never
  // points at a Twilio URL that a browser cannot open and Twilio may later drop.
  const { paths, failed } = incoming.length
    ? await storeInboundMedia(db, convo.id, sid, incoming)
    : { paths: [] as string[], failed: 0 };

  // Say so in the thread rather than silently showing fewer photos than were
  // sent. Someone has to know to ask the tenant again.
  const noteLostMedia = failed
    ? `\n\n[${failed} attachment${failed > 1 ? "s" : ""} could not be saved — ask them to resend]`
    : "";

  const { error } = await db.from("messages").insert({
    conversation_id: convo.id,
    direction: "inbound",
    body: body + noteLostMedia,
    body_en: english,
    lang: translation?.language ?? null,
    media_paths: paths,
    twilio_sid: sid,
    status: "received",
    sent_by: null, // inbound is never attributed to an employee
  });
  // 23505 = the unique index caught a retry that raced past the check above
  if (error && error.code !== "23505") {
    console.error("message insert failed", error);
    return new NextResponse("error", { status: 500 });
  }

  await db.from("conversations")
    .update({ last_message_at: new Date().toISOString(), status: "open",
              last_message_preview: readable.slice(0, 160) })
    .eq("id", convo.id);

  /* AFTER THE ANSWER TO TWILIO, which waits fifteen seconds and no longer. A
     "2" to a visit takes it off the schedule and tells everybody going, and
     that is several texts. Anything that is not an answer to a question we
     asked is a message for a person, exactly as before -- and so is an
     answer whose handling fell over. */
  const threadId = convo.id, teamId = convo.team_id, contactId = contact.id;
  const base = publicBase(req);
  after(async () => {
    const answered = await readReply(db, {
      contactId, base, body: /^\s*\d\W*$/.test(body) ? body : readable,
      // The words the carrier reads as "stop texting me".
      blocked: params.OptOutType === "STOP"
        || /^\s*(stop|stopall|unsubscribe|cancel|end|quit|revoke|optout)\s*$/i.test(body),
    }).catch((e) => { console.error("visit reply not handled", e); return false; });
    if (answered) return;
    const { data: who } = await db.from("contacts")
      .select("full_name, phone").eq("id", contactId).maybeSingle();
    await pushToTeam(teamId, {
      title: who?.full_name || prettyPhone(who?.phone ?? from),
      body: readable.slice(0, 140),
      url: `/c/${threadId}`,
      tag: threadId,
      conversationId: threadId,
      actions: CLAIM_ACTIONS,
    });
    /* And whoever is on the repair, on the work order rather than the thread. */
    const on = await staffOnThread(db, threadId);
    if (on) await pushToStaff(on.staff, { title: who?.full_name || "Tenant", body: readable.slice(0, 140),
      url: `/jobs?job=${on.jobId}`, tag: `job-${on.jobId}` });
  });

  // Empty TwiML: acknowledge without auto-replying. A human answers from the
  // portal, and that reply carries their name. What the app says by itself
  // about a visit is sent above, and recorded in the thread.
  return xml();
}

function xml(reply?: string) {
  const say = reply ? `<Message>${escapeXml(reply)}</Message>` : "";
  return new NextResponse(`<?xml version="1.0" encoding="UTF-8"?><Response>${say}</Response>`, {
    status: 200,
    headers: { "Content-Type": "text/xml" },
  });
}

/**
 * A transfer texted from a phone on the list. Returns the reply to text back,
 * or null when the sender is not on the phone list -- a tenant who happens to
 * text "T" is a tenant, and their message goes on to be filed as one.
 */
async function transferByText(from: string, word: string, origin: string): Promise<string | null> {
  const db = supabaseAdmin();
  const { data: me } = await db.from("phone_people")
    .select("id, full_name").eq("phone", from).eq("active", true).maybeSingle();
  if (!me) return null;

  const since = new Date(Date.now() - 4 * 3600 * 1000).toISOString();
  const { data: live } = await db.from("calls")
    .select("id").eq("answered_person", me.id).not("answered_at", "is", null)
    .is("ended_at", null).gte("created_at", since)
    .order("answered_at", { ascending: false }).limit(1).maybeSingle();
  if (!live) return "You're not on an office-line call right now, so there is nothing to transfer.";

  const { data: people } = await db.from("phone_people")
    .select("id, full_name").eq("active", true).neq("id", me.id);
  const who = resolveTarget(word, (people ?? []).map((p) => ({ id: p.id, name: p.full_name })));
  if ("error" in who) return who.error;

  const out = await transferCall(live.id, who.target, origin);
  return out.ok ? `Transferred to ${out.to}. You can hang up.` : `Not transferred: ${out.error}`;
}

import { NextResponse } from "next/server";
import { timingSafeEqual } from "crypto";
import { routeEmail, parseCourtFiling, isCourtFilingEmail, type RawEmail } from "@/lib/parse-email";
import { ingest, ingestCourtFiling } from "@/lib/intake";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { isReturnsEmail } from "@/lib/returns";
import { fileReport } from "@/lib/returns-sync";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function secretOk(given: string | null) {
  // Trimmed, because a value pasted into a hosting dashboard collects a
  // trailing newline more often than anyone admits, and an untrimmed one
  // rejects every request while looking perfectly correct in the box. The
  // Twilio token has been trimmed for this reason since the beginning; this
  // one was not, and spent an afternoon answering 401 to a webhook whose
  // secret was right.
  const want = (process.env.INTAKE_SECRET ?? "").trim();
  const got = (given ?? "").trim();
  if (!want || !got) return false;

  const a = Buffer.from(got), b = Buffer.from(want);
  const ok = a.length === b.length && timingSafeEqual(a, b);
  if (!ok) {
    // Lengths, never values. "Both 32" says the secrets differ; "32 and 33"
    // says one of them has something on the end of it, and those are two
    // different afternoons.
    console.error("intake: secret did not match",
      { configured: want.length, received: got.length });
  }
  return ok;
}

/** Postmark's inbound webhook payload (the fields we use). */
type PostmarkInbound = {
  From?: string;
  FromFull?: { Email?: string; Name?: string };
  To?: string;
  OriginalRecipient?: string;
  Subject?: string;
  TextBody?: string;
  HtmlBody?: string;
  MessageID?: string;
  Headers?: { Name: string; Value: string }[];
  Attachments?: { Name?: string; Content?: string; ContentType?: string }[];
};

/** Postmark's spam check says whether the sender's own signature held. A From
 *  line is only what somebody typed, and this one can move money in the books. */
const signedBySender = (p: PostmarkInbound) => (p.Headers ?? [])
  .some((h) => h.Name.toLowerCase() === "x-spam-tests" && /\bDKIM_VALID_AU\b/.test(h.Value));

/**
 * Inbound email via Postmark, which needs no DNS changes at all.
 *
 * This is the path to use when larabeehomesllc.com already carries your
 * business email: Cloudflare Email Routing REPLACES a domain's MX records, so
 * turning it on where Google Workspace or Microsoft 365 is running would stop
 * your real mail. Here you keep your MX exactly as it is and add a forwarding
 * filter in Gmail instead.
 *
 * Postmark does not sign inbound webhooks, so the shared secret travels as a
 * query parameter on the webhook URL. Keep that URL secret; it is a
 * credential.
 */
export async function POST(req: Request) {
  const url = new URL(req.url);
  if (!secretOk(url.searchParams.get("secret"))) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const p = (await req.json()) as PostmarkInbound;

  // Gmail forwarding rewrites the envelope, so the original sender is the
  // reliable signal for routing -- not who the message was addressed to.
  const from = p.FromFull?.Email ?? p.From ?? "";
  const text = p.TextBody?.trim()
    || stripHtml(p.HtmlBody ?? "")
    || "(no message body)";

  const mail: RawEmail = {
    from,
    to: p.OriginalRecipient ?? p.To ?? "",
    subject: p.Subject ?? "",
    messageId: p.MessageID ?? `pm:${Date.now()}`,
    text,
  };

  // Court filings never become conversations -- see ingestCourtFiling().
  if (isCourtFilingEmail(mail)) {
    return NextResponse.json(await ingestCourtFiling(parseCourtFiling(mail)));
  }

  // Zego's list of payments the bank sent back. Not a conversation either.
  if (isReturnsEmail(from, mail.subject)) {
    const db = supabaseAdmin();
    const files = (p.Attachments ?? []).filter((a) => a.Content && /\.xlsx?$/i.test(a.Name ?? ""));
    if (!files.length) {
      await db.from("return_reports").insert({ source: "email", problems: ["Zego's email arrived without its report attached."] });
      return NextResponse.json({ ok: true, found: 0 });
    }
    let found = 0, added = 0;
    for (const a of files) {
      const r = await fileReport(db, new Uint8Array(Buffer.from(a.Content!, "base64")),
        { source: "email", by: null, trusted: signedBySender(p) });
      found += r.found; added += r.added;
    }
    return NextResponse.json({ ok: true, found, added });
  }

  const item = routeEmail(mail);
  if (!item) {
    // 200 so Postmark stops retrying, but loud in the logs: a silently ignored
    // maintenance email is the worst outcome this endpoint has.
    console.warn("intake/postmark: no parser matched", { from: mail.from, subject: mail.subject });
    return NextResponse.json({ ok: true, ignored: true });
  }

  return NextResponse.json(await ingest(item));
}

function stripHtml(html: string) {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|tr|li|h\d)>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n\s*\n+/g, "\n\n")
    .trim();
}

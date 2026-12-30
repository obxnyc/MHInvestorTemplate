import { notFound } from "next/navigation";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { isEmployee } from "@/lib/workers";
import { helperJobs } from "@/lib/on-job";
import { signMedia } from "@/lib/media";
import { dueState, dueLabel } from "@/lib/dispatch";
import { jobTitle, jobWords } from "@/lib/desk";
import WindowAnswer from "@/components/WindowAnswer";
import CalledFromLink from "@/components/CalledFromLink";
import CallTenant from "@/components/CallTenant";
import { realPhone } from "@/lib/format";
import { ASKED, firstName } from "@/lib/visit-talk";
import JobWhen from "@/components/JobWhen";
import JobUpdate from "@/components/JobUpdate";
import JobSeen from "@/components/JobSeen";
import JobDone from "@/components/JobDone";
import InvoiceForm, { type PriorInvoice } from "@/components/InvoiceForm";
import { currentOf, money, type Invoice } from "@/lib/invoices";

export const dynamic = "force-dynamic";

/**
 * A contractor's open jobs.
 *
 * No sign-in. The link is the credential, texted once when the first job is
 * dispatched. That is a deliberate trade: ask a plumber to create an account
 * and set a password and the completion photo never arrives, and then the
 * evidence rule the database enforces becomes a rule everyone routes around --
 * which is worse than not having the rule.
 *
 * What the token buys is narrow. It lists one vendor's jobs and accepts photos
 * against them, and the jobs they share. It reads no tenant history and no other
 * vendor's work. The tenant's first name is shown and never the number: a call
 * goes out from here on the company line.
 */
export default async function Jobs({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  // Length-checked before it reaches the database: a one-character token is
  // not a near miss, it is someone trying the door.
  if (!token || token.length < 32) notFound();

  const db = supabaseAdmin();
  const { data: vendor } = await db
    .from("contacts").select("id, full_name, phone, party").eq("jobs_token", token).maybeSingle();
  if (!vendor) notFound();

  const open = () => db
    .from("work_orders")
    .select("id, summary, detail, status, due_at, scheduled_for, visit_ends_at, created_at, assigned_vendor, reported_photos, completion_photos, units(label, properties(name)), vendor:assigned_vendor(full_name, company), tech:assigned_tech(full_name), conversations(contacts(full_name, phone))")
    .not("status", "in", "(done,cancelled)")
    .order("due_at", { ascending: true, nullsFirst: false });
  /* Theirs, then the ones they are on alongside somebody else. */
  const also = await helperJobs(db, vendor.id);
  const [mine, shared] = await Promise.all([
    open().eq("assigned_vendor", vendor.id),
    also.length ? open().in("id", also) : Promise.resolve({ data: [], error: null }),
  ]);
  /* An unread list must not say "nothing outstanding". */
  if (mine.error || shared.error) throw new Error("The work orders could not be read.");
  const jobs = [...(mine.data ?? []), ...(shared.data ?? []).filter((j) => j.assigned_vendor !== vendor.id)];
  const { data: helpers } = jobs.length
    ? await db.from("work_order_helpers").select("work_order_id, contact_id, contacts(full_name), staff(full_name)")
        .in("work_order_id", jobs.map((j) => j.id))
    : { data: [] };
  const { data: asks, error: asksError } = jobs.length
    ? await db.from("visit_requests").select("work_order_id, step, want_from, want_to, visit_at, confirmed")
        .in("work_order_id", jobs.map((j) => j.id)).in("step", ASKED)
    : { data: [], error: null };
  /* "You're going Wednesday" on a visit that is off is a wasted drive. */
  if (asksError) throw new Error("The visits could not be read.");
  const named = (x: unknown) => {
    const p = x as { full_name: string | null; company?: string | null } | null;
    return p?.full_name || p?.company || null;
  };
  const askOn = (j: (typeof jobs)[number]) => (asks ?? []).find((a) => a.work_order_id === j.id
    && (j.scheduled_for ? a.step === "confirm" && a.visit_at && Date.parse(a.visit_at) === Date.parse(j.scheduled_for) : a.step !== "confirm"));
  /** Somebody has to ring the tenant: they have not confirmed, or want another time. */
  const toCall = (j: (typeof jobs)[number]) => {
    const a = askOn(j);
    return j.scheduled_for ? Boolean(a && !a.confirmed) && Date.parse(j.visit_ends_at ?? j.scheduled_for) > Date.now()
      : ["window", "why", "other"].includes(a?.step ?? "");
  };
  /* Those first. The text that asks them to call opens this page. */
  jobs.sort((a, b) => Number(toCall(b)) - Number(toCall(a)));
  /** Everybody else on it, so two people know about each other. */
  const withWhom = (j: (typeof jobs)[number]) => [
    j.assigned_vendor === vendor.id ? null : named(j.vendor) ?? named(j.tech),
    ...(helpers ?? []).filter((h) => h.work_order_id === j.id && h.contact_id !== vendor.id)
      .map((h) => named(h.contacts) ?? named(h.staff)),
  ].filter(Boolean).join(", ");

  const signed = await signMedia(
    db, (jobs ?? []).flatMap((j) => (j.reported_photos ?? []) as string[]), 900,
  );

  // What they have already billed, so the form offers a correction rather
  // than a second invoice. Asked tolerantly: this column arrives with
  // migration 029, and a vendor must be able to see their jobs and send
  // photographs on a database that has not had it run yet.
  const billed = new Map<string, PriorInvoice>();
  const { data: invoices } = await db.from("vendor_invoices")
    .select("id, work_order_id, amount_cents, invoice_no, description, file_path, replaces, reason, created_at, emailed_at, rm_pushed_at")
    .in("work_order_id", (jobs ?? []).map((j) => j.id))
    .eq("vendor_id", vendor.id);
  for (const job of jobs ?? []) {
    const chain: Invoice[] = (invoices ?? [])
      .filter((i) => i.work_order_id === job.id)
      .map((i) => ({
        id: i.id, amountCents: i.amount_cents, invoiceNo: i.invoice_no,
        description: i.description, filePath: i.file_path, replaces: i.replaces,
        reason: i.reason, createdAt: i.created_at,
        emailedAt: i.emailed_at, rmPushedAt: i.rm_pushed_at,
      }));
    const live = currentOf(chain);
    if (live) {
      billed.set(job.id, {
        id: live.id,
        amount: money(live.amountCents),
        invoiceNo: live.invoiceNo,
        submitted: new Date(live.createdAt).toLocaleDateString("en-US", {
          timeZone: "America/New_York", month: "short", day: "numeric",
        }),
      });
    }
  }

  return (
    <main className="jobs">
      <JobSeen token={token} />
      <p className="brand">Larabee Homes</p>
      <h1>Your open work orders</h1>
      <p className="lede">
        {vendor.full_name ? `${vendor.full_name} — ` : ""}
        {jobs?.length
          ? `${jobs.length} work order${jobs.length === 1 ? "" : "s"} outstanding.`
          : "Nothing outstanding. Thanks."}
      </p>

      <ul className="joblist">
        {jobs?.map((j) => {
          const unit = j.units as unknown as
            { label: string | null; properties: { name: string } | null } | null;
          const where = unit
            ? [...new Set([unit.properties?.name, unit.label].filter(Boolean))].join(" · ")
            : null;
          const going = (j.scheduled_for ?? null) as string | null;
          const ask = askOn(j);
          const tenant = (j.conversations as unknown as { contacts: { full_name: string | null; phone: string | null } | null } | null)?.contacts;
          const tel = realPhone(tenant?.phone ?? null);
          const words = jobWords(j.summary, j.detail);
          const title = jobTitle(j.summary, j.detail);
          const state = going ? "none" : dueState(j.due_at);
          return (
            <li key={j.id} className={`job due-${state}`}>
              <div className="jobtop">
                {where && <span className="jobwhere">{where}</span>}
                {!going && j.due_at && (
                  <span className={`duepill due-${state}`}>{dueLabel(j.due_at)}</span>
                )}
              </div>
              <p className="jobsum">{title}</p>
              {words && words !== title && <p className="jobdetail">{words}</p>}
              {withWhom(j) && <p className="jobdetail">Working with {withWhom(j)}</p>}

              {!!(j.reported_photos as string[])?.length && (
                <div className="jobshots">
                  {(j.reported_photos as string[]).map((path, i) => {
                    const src = signed.get(path);
                    return src ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img key={path} src={src} alt={`Reported ${i + 1}`} />
                    ) : null;
                  })}
                </div>
              )}

              {ask?.step === "proposed" && ask.want_from && ask.want_to ? (
                <WindowAnswer key={ask.want_from} token={token} jobId={j.id} from={ask.want_from} to={ask.want_to} />
              ) : ask && !going ? (
                <p className="jobwhen"><b>The tenant cancelled this visit. Please do not go.</b>{" "}
                  We will text you when a new time is requested.</p>
              ) : <JobWhen token={token} jobId={j.id} going={going} until={j.visit_ends_at} />}
              {going && ask?.confirmed && <p className="jobwhen">✓ The tenant confirmed this time.</p>}
              {tel && !toCall(j) && (
                <CallTenant at={`/api/jobs/link/${token}/call`} jobId={j.id} name={firstName(tenant?.full_name) || "the tenant"} />
              )}
              {toCall(j) && (
                <CalledFromLink token={token} jobId={j.id} name={firstName(tenant?.full_name) || "the tenant"}
                                canCall={Boolean(tel)} from={going} to={j.visit_ends_at} />
              )}
              <JobUpdate token={token} jobId={j.id} />
              <JobDone token={token} jobId={j.id} />
              {!isEmployee(vendor.party) && (
                <InvoiceForm token={token} jobId={j.id} prior={billed.get(j.id) ?? null} />
              )}
            </li>
          );
        })}
      </ul>

      <p className="fineprint">
        This link is personal to you, and what you send is recorded under your
        name. If somebody else is doing the work, ask the office to add them
        and they will get their own link.
      </p>
    </main>
  );
}

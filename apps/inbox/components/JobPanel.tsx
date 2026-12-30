"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { benchmark, money, parseMoney } from "@/lib/prices";
import {
  jobTitle, jobWords, offersFor, tenantDraft, tradeFromText, twinOf, urgencyOf, vendorDraft,
  visitAt, type Need, type Step,
} from "@/lib/desk";
import { KEPT_WHOLE, problemsIn } from "@/lib/split";
import { asks, clock, reminderAt, visitSaid, windowSaid } from "@/lib/visit-talk";
import TenantCall from "@/components/TenantCall";
import CallTenant from "@/components/CallTenant";
import type { DeskRow } from "@/app/api/maintenance/route";
import { TABS, type Desk } from "@/components/MaintenanceDesk";
import { DayTime, PersonPick, dayOf, toInstant } from "@/components/JobPeople";
import HomeSearch from "@/components/HomeSearch";
import PlaceNeeded from "@/components/PlaceNeeded";
import SplitJob from "@/components/SplitJob";
import Attachment from "@/components/Attachment";

type Said = { id: string; mine: boolean; body: string; at: string; failed: boolean; delivered: boolean };
type File_ = { path: string; src: string | null };
type Detail = {
  events: { id: string; at: string; kind: string; body: string; who: string | null }[];
  tenantSaid: Said[];
  vendors: { id: string; name: string; seenAt: string | null; thread: string | null; said: Said[] }[];
  before: File_[]; after: File_[]; waiver: string | null; rmIssue: string | null;
};

/** What the box at the top is asking for. */
type Mode = Exclude<Need, null | "check" | "follow" | "wrap"> | "newtime" | "done" | "been" | "later" | "tenant" | "cancel" | "ask" | "split" | "add" | "rest";

const when = (iso: string) => new Date(iso).toLocaleString("en-US", {
  timeZone: "America/New_York", weekday: "short", month: "short", day: "numeric",
  hour: "numeric", minute: "2-digit",
});
const first = (n: string | null | undefined) =>
  ((n ?? "").includes(",") ? n!.split(",")[1]! : n ?? "").trim().split(/\s+/)[0] || "the tenant";

const start = (step: Step): Mode =>
  step.need === "check" || step.need === "follow" ? "ask" : step.need === "wrap" ? "tenant" : step.need ?? "rest";

/**
 * One repair, opened.
 *
 * The box at the top holds the one next step. Finishing it moves the box on
 * to whatever follows, so a repair can be run from top to bottom without
 * leaving this pane. Everything under the box is for looking things up.
 */
export default function JobPanel(
  { job, step, desk, reload, onBack, onOpen, nextUp }: {
    job: DeskRow; step: Step; desk: Desk; reload: () => Promise<void>;
    onBack: () => void; onOpen: (id: string) => void;
    nextUp: { id: string; title: string } | null;
  },
) {
  const [detail, setDetail] = useState<Detail | null>(null);
  /** The title being typed, or null when it is not being changed. */
  const [titling, setTitling] = useState<string | null>(null);
  const [lost, setLost] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>(start(step));
  const [said, setSaid] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** The tab the job was on when the last step was pressed. */
  const [left, setLeft] = useState<Step["tab"]>(step.tab);
  /* The button is at the foot of a form that then goes away, so what it did
     is brought to where the eye can find it. */
  const told = useRef<HTMLParagraphElement>(null);
  useEffect(() => { if (said) told.current?.scrollIntoView({ block: "nearest" }); }, [said]);
  /** What was already picked when "been out" was pressed, so it is not asked twice. */
  const [been, setBeen] = useState<Went | null>(null);

  const look = useCallback(async () => {
    const res = await fetch(`/api/jobs/${job.id}`, { cache: "no-store" }).catch(() => null);
    const out = await res?.json().catch(() => null);
    if (!res?.ok || !out?.events) { setLost(out?.error ?? "The history could not be read."); return; }
    setLost(null); setDetail(out as Detail);
  }, [job.id]);
  useEffect(() => { void look(); }, [look]);

  /* The job moved while it was open -- the vendor gave a date, somebody else
     finished it. The box follows, and a half-written message is left alone
     when nothing that decides the box has changed. */
  const at = `${job.status}|${step.need}|${job.unitId}|${job.followUpAt}|${job.ask?.step}|${job.ask?.confirmed}|${job.scheduledFor}|${job.ask?.from}`;
  const was = useRef(at);
  const own = useRef(false);
  useEffect(() => {
    if (was.current === at) return;
    was.current = at;
    if (own.current) { own.current = false; return; }
    setMode(start(step));
  }, [at, step]);

  /** After the refreshed list has been drawn, not before: the effect above
   *  runs on that draw, and would put the box back to where it started. */
  const release = () => { setTimeout(() => { own.current = false; }, 800); };

  /** One step. Nothing moves until the server says it took it. */
  async function act(body: Record<string, unknown>, then?: Mode): Promise<boolean> {
    setBusy(true); setProblem(null); setSaid(null); setLeft(step.tab);
    const res = await fetch(`/api/jobs/${job.id}/step`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }).catch(() => null);
    const out = await res?.json().catch(() => ({})) ?? {};
    if (!res?.ok) {
      setProblem(out.error ?? "That did not go through. Try again.");
      setBusy(false);
      return false;
    }
    if (then) own.current = true;
    await Promise.all([reload(), look()]);
    if (then) setMode(then);
    release();
    setSaid(out.said ?? "Saved.");
    setBusy(false);
    return true;
  }

  /** The office's own steps: wording, priority, cancelling, reopening. */
  const boss = desk.canEdit && desk.office;
  const field = desk.canEdit && !desk.office;
  const title = jobTitle(job.summary, job.detail);
  const words = jobWords(job.summary, job.detail);
  const shut = job.status === "done" || job.status === "cancelled";
  const canTell = job.reach.by !== "none" && Boolean(job.conversationId);
  const tell: Mode = canTell ? "tenant" : "rest";
  const texts = canTell && job.reach.by === "sms";
  const twin = twinOf(job, desk.jobs);
  /* Asked once the history is in, because "Keep as one" is written there. */
  const problems = shut || !detail || detail.events.some((e) => e.body === KEPT_WHOLE)
    ? [] : problemsIn(job.summary, job.detail);
  const opened = (id: string | null) => {
    const at = detail?.vendors.find((v) => v.id === id)?.seenAt;
    return at ? ` · opened their link ${when(at)}` : "";
  };
  const label = (id: string | null) => desk.trades.find((t) => t.id === id)?.label ?? null;
  const siblings = job.requestId ? desk.jobs.filter((j) => j.id !== job.id
    && j.requestId === job.requestId && j.status !== "cancelled" && j.id !== twin?.id) : [];
  const level = urgencyOf(job);
  const who = job.who ?? "the vendor";

  const heading: Record<Mode, string> = {
    place: "Confirm the address",
    assign: job.who ? "Reassign" : "Assign vendor",
    date: `Schedule visit with ${who}`,
    ask: step.say,
    parts: job.status === "needs_parts" ? "Have the parts arrived?" : "Awaiting parts",
    done: "Mark completed",
    been: "Visited, work incomplete",
    later: `Set follow-up with ${who}`,
    tenant: `Notify ${first(job.tenant?.name)}`,
    cancel: "Cancel work order",
    split: "Split into separate work orders",
    add: "Add another person",
    window: "Confirm the window the tenant asked for",
    gone: step.say,
    call: step.say,
    unsure: job.scheduledFor ? "Confirm the visit with the tenant" : "Agree a new time with the tenant",
    newtime: `Ask ${first(job.tenant?.name)} for a new time`,
    rest: step.say,
  };

  const stages: [string, boolean][] = [
    ["Reported", true],
    ["Assigned", Boolean(job.vendorId || job.staffId)],
    /* A day on a ticket nobody has been given is not a visit. */
    [job.status === "in_progress" ? "Visited" : "Scheduled",
      job.status === "in_progress" || job.status === "done"
      || (Boolean(job.vendorId || job.staffId) && Boolean(visitAt(job)))],
    ["Completed", job.status === "done"],
  ];

  return (
    <article className="jobpanel">
      <header className="jphead">
        <button type="button" className="chevron" onClick={onBack} aria-label="Back to the list">
          &lsaquo;
        </button>
        <div className="jpname">
          {titling === null ? (
            <h2>
              {title}
              {!shut && boss && (
                <button type="button" className="linkbtn" onClick={() => setTitling(title)}>Edit title</button>
              )}
            </h2>
          ) : (
            <form className="jptitle" onSubmit={async (e) => {
              e.preventDefault();
              if (await act({ action: "title", title: titling })) setTitling(null);
            }}>
              <input value={titling} aria-label="Work order title" maxLength={120} autoFocus required
                     onChange={(e) => setTitling(e.target.value)}
                     onKeyDown={(e) => { if (e.key === "Escape") setTitling(null); }} />
              <button className="btn pri" disabled={busy || !titling.trim()}>Save title</button>
              <button type="button" className="btn" onClick={() => setTitling(null)}>Cancel</button>
              <small>The original report stays on record below.</small>
            </form>
          )}
          <p>
            {job.where ?? "Address not set"}
            {job.tenant?.name ? ` · ${job.tenant.name}` : ""}
            {job.tenant?.tel && <> · <a href={`tel:${job.tenant.tel}`}>{job.tenant.phone}</a></>}
          </p>
        </div>
        {!shut && boss && (
          <select className={`jpurg u${level}`} value={level} aria-label="How urgent"
                  onChange={(e) => void act({ action: "urgency", urgency: Number(e.target.value) })}>
            <option value={1}>Emergency</option>
            <option value={2}>Urgent</option>
            <option value={3}>Normal</option>
            <option value={4}>When convenient</option>
            <option value={5}>Low priority</option>
          </select>
        )}
      </header>

      {job.status !== "cancelled" && (
        <ol className="jpstages" aria-label="How far along">
          {stages.map(([name, ok]) => <li key={name} className={ok ? "ok" : ""}>{name}</li>)}
        </ol>
      )}

      {twin && boss && (
        <div className="jptwin">
          <p>
            <b>Possible duplicate.</b> Another open work order at the same
            home says &ldquo;{jobTitle(twin.summary, twin.detail)}&rdquo;.
          </p>
          <div className="stepacts">
            <button type="button" className="btn pri" disabled={busy}
                    onClick={async () => {
                      /* The first one is kept: it has the tenant's own words. */
                      const keep = job.createdAt <= twin.createdAt ? job : twin;
                      const other = keep === job ? twin : job;
                      if (keep === job) { await act({ action: "combine", otherId: other.id }); return; }
                      setBusy(true); setProblem(null);
                      const res = await fetch(`/api/jobs/${keep.id}/step`, {
                        method: "POST", headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ action: "combine", otherId: other.id }),
                      }).catch(() => null);
                      const out = await res?.json().catch(() => ({})) ?? {};
                      setBusy(false);
                      if (!res?.ok) { setProblem(out.error ?? "That did not go through."); return; }
                      await reload(); onOpen(keep.id);
                    }}>
              Combine work orders
            </button>
            <button type="button" className="btn" onClick={() => onOpen(twin.id)}>
              View the other work order
            </button>
          </div>
        </div>
      )}

      {!twin && problems.length > 1 && mode !== "split" && boss && (
        <div className="jptwin">
          <p><b>This request appears to include {problems.length} separate issues.</b></p>
          <ol>
            {problems.map((p) => (
              <li key={p.title}>{p.title}{label(p.tradeId) && <span> · {label(p.tradeId)}</span>}</li>
            ))}
          </ol>
          <div className="stepacts">
            <button type="button" className="btn pri" disabled={busy}
                    onClick={() => void act({ action: "split", parts: problems })}>
              Split into {problems.length} work orders
            </button>
            <button type="button" className="btn" onClick={() => setMode("split")}>Edit details</button>
            <button type="button" className="btn" disabled={busy}
                    onClick={() => void act({ action: "whole" })}>Keep as one</button>
          </div>
        </div>
      )}

      {siblings.length > 0 && (
        <p className="jpsmall">
          From the same request:{" "}
          {siblings.map((s) => (
            <button key={s.id} type="button" className="linkbtn" onClick={() => onOpen(s.id)}>
              {jobTitle(s.summary, s.detail)}{s.status === "done" ? " (completed)" : ""}
            </button>
          ))}
        </p>
      )}

      <section className={`stepbox t-${mode === "rest" ? step.tab : "you"}`} aria-live="polite">
        {said && (
          <p className="stepsaid" ref={told} role="status">
            ✓ {said}{left !== step.tab && <> Moved to <b>{TABS.find((t) => t.id === step.tab)!.label}</b>.</>}
          </p>
        )}
        <h3>
          {heading[mode]}
          {["been", "later", "done", "date"].includes(mode) && <span className="unsaved">Not saved yet</span>}
        </h3>
        {problem && <p className="err" role="alert">{problem}</p>}

        {!desk.canEdit ? <p className="stepwhy">The office handles this step. You can view the work order.</p> : <>
        {field && !shut && !job.who && mode !== "tenant" && (
          <div className="stepacts pickup">
            <button type="button" className="btn pri" disabled={busy}
                    onClick={() => void act({ action: "pickup" }, "date")}>
              {busy ? "Saving…" : "Pick up this work order"}
            </button>
            {mode === "assign" && <p className="stepwhy">Or assign it to someone else:</p>}
          </div>
        )}
        {field && (mode === "place" || mode === "gone") && (
          <p className="stepwhy">{mode === "place" ? "The office will confirm the address."
            : `${first(job.tenant?.name)} says the repair is no longer needed. The office will close it.`}</p>
        )}
        {boss && mode === "place" && (job.conversationId ? (
          <PlaceNeeded conversationId={job.conversationId} hint={job.placeHint}
                       contact={job.tenant ? {
                         id: job.tenant.id, name: job.tenant.name, phone: job.tenant.tel,
                         email: job.reach.by === "email" ? job.reach.to ?? null : null,
                       } : null}
                       onChanged={() => { void reload(); void look(); }} />
        ) : <PickHome busy={busy} onPick={(unitId) => void act({ action: "place", unitId })} />)}

        {mode === "assign" && (
          <Assign key={visitAt(job) ?? ""} job={job} desk={desk} busy={busy} reload={reload}
                  onGo={(b) => void act({ action: "assign", ...b }, tell)}
                  onDone={(w) => { setBeen(w); setMode("done"); }}
                  onBeen={(w) => { setBeen(w); setMode("been"); }} />
        )}

        {mode === "date" && (
          <SetDate busy={busy} at={job.scheduledFor}
                   onSave={(iso) => void act({ action: "schedule", when: iso }, tell)} />
        )}

        {mode === "ask" && step.need === "follow" && (() => {
          const v = desk.vendors.find((x) => x.id === job.vendorId);
          return v ? (
            <p className="stepwhy">
              {v.phone ? <>Call {v.name} on <a href={`tel:${v.phone.replace(/[^\d+]/g, "")}`}>{v.phone}</a>. </> : null}
              Is the work complete?
            </p>
          ) : <p className="stepwhy">Is the work complete?</p>;
        })()}
        {mode === "ask" && (
          <div className="stepacts">
            <button type="button" className="btn pri" onClick={() => setMode("done")}>Work completed</button>
            {step.need === "follow" ? (
              <button type="button" className="btn" onClick={() => setMode("later")}>
                Not yet, set another follow-up
              </button>
            ) : (
              <button type="button" className="btn" onClick={() => { setBeen(null); setMode("been"); }}>
                Visited, work incomplete
              </button>
            )}
            <button type="button" className="btn" onClick={() => setMode("date")}>
              {step.need === "follow" ? "Schedule visit" : "No visit, reschedule"}
            </button>
            <button type="button" className="btn" onClick={() => setMode("parts")}>Awaiting parts</button>
          </div>
        )}

        {mode === "window" && job.ask?.from && job.ask.to && (
          <>
            <p className="jpwindow"><b>{windowSaid(job.ask.from, job.ask.to)}</b></p>
            <p className="stepwhy">
              Nothing is scheduled until this is confirmed. {who} can also confirm it from their link.
              {" "}{first(job.tenant?.name)} is texted either way.
            </p>
            <div className="stepacts">
              <button type="button" className="btn pri" disabled={busy}
                      onClick={() => void act({ action: "window", ok: true, from: job.ask!.from }, "rest")}>
                {busy ? "Saving…" : "Confirm window"}
              </button>
              <button type="button" className="btn" disabled={busy}
                      onClick={() => void act({ action: "window", ok: false, from: job.ask!.from }, "rest")}>
                Decline and ask for another
              </button>
            </div>
          </>
        )}

        {boss && mode === "gone" && (
          <>
            <p className="stepwhy">
              {first(job.tenant?.name)} cancelled the visit because the repair is no longer needed.
              Close the work order if you agree.
            </p>
            <div className="stepacts">
              <button type="button" className="btn pri" disabled={busy}
                      onClick={() => void act({ action: "cancel", note: "The tenant says the issue no longer exists" }, "rest")}>
                {busy ? "Saving…" : "Close work order"}
              </button>
              <button type="button" className="btn" onClick={() => setMode("date")}>Still needed, schedule visit</button>
            </div>
          </>
        )}

        {mode === "call" && (
          <>
            <p className="stepwhy">
              {field && job.canCall && <CallTenant at={`/api/jobs/${job.id}/call`} jobId={job.id} name={first(job.tenant?.name)} main />}
              {job.tenant?.tel ? <>Call {first(job.tenant.name)} on <a href={`tel:${job.tenant.tel}`}>{job.tenant.phone}</a>. </> : null}
              The visit is off the schedule.
            </p>
            <div className="stepacts">
              <button type="button" className="btn pri" onClick={() => setMode("date")}>Schedule visit</button>
              {texts && <button type="button" className="btn" onClick={() => setMode("newtime")}>Ask for a new time</button>}
            </div>
          </>
        )}

        {mode === "unsure" && (
          <>
            <p className="stepwhy">
              {first(job.tenant?.name)} has not {job.scheduledFor ? "confirmed the visit" : "chosen a new time"}.
              {job.scheduledFor ? " It stays on the schedule." : ""} {who} can also record this from their link.
            </p>
            <TenantCall key={job.scheduledFor ?? ""} name={first(job.tenant?.name)} busy={busy}
                        call={job.canCall ? <CallTenant at={`/api/jobs/${job.id}/call`} jobId={job.id} name={first(job.tenant?.name)} main /> : null}
                        from={job.scheduledFor} to={job.visitEndsAt ?? null}
                        onSave={(b) => void act({ action: "called", ...b }, "rest")} />
          </>
        )}

        {mode === "newtime" && (
          <>
            <p className="stepwhy">
              {first(job.tenant?.name)} is texted a link to choose a day and a 5-hour window. It is not
              scheduled until you or {who} confirms it.
              {job.scheduledFor && ` The visit on ${visitSaid(job.scheduledFor, job.visitEndsAt)} comes off the schedule, and everyone assigned is notified.`}
            </p>
            <div className="stepacts">
              <button type="button" className="btn pri" disabled={busy}
                      onClick={() => void act({ action: "new-time" }, "rest")}>
                {busy ? "Sending…" : `Text ${first(job.tenant?.name)}`}
              </button>
            </div>
          </>
        )}

        {mode === "parts" && (job.status === "needs_parts" ? (
          <div className="stepacts">
            <button type="button" className="btn pri" onClick={() => setMode("date")}>Yes, schedule visit</button>
            <button type="button" className="btn" disabled={busy}
                    onClick={() => void act({ action: "parts", note: "still not in" }, "rest")}>
              Not yet
            </button>
          </div>
        ) : (
          <Sentence busy={busy} label="Part needed (optional)" button="Save"
                    onSave={(note) => void act({ action: "parts", note }, tell)} />
        ))}

        {mode === "been" && (
          <Been job={job} desk={desk} busy={busy} reload={reload} from={been}
                onSave={(b) => void act({ action: "been", ...b }, tell)} />
        )}

        {mode === "later" && (
          <Later busy={busy} urgent={level === 1}
                 onSave={(b) => void act({ action: "follow", ...b }, "rest")} />
        )}

        {mode === "done" && (
          <Finish job={job} from={been} desk={desk} busy={busy} reload={reload} proof={detail?.after.length ?? job.proof}
                  onPhotos={async (files) => {
                    const err = await attach(job.id, files, true);
                    if (err) setProblem(err); else setProblem(null);
                    await look();
                  }}
                  onDone={(b) => void act({ action: "done", ...b }, tell)} />
        )}

        {mode === "tenant" && (canTell ? (
          <TellTenant key={job.status + job.scheduledFor + job.who} job={job}
                      onSent={async () => {
                        own.current = true;
                        await Promise.all([reload(), look()]);
                        release();
                        setSaid(`Sent to ${first(job.tenant?.name)}.`);
                        setMode("rest");
                      }}
                      onSkip={() => (step.need === "wrap"
                        ? void act({ action: "wrap" }, "rest") : (setSaid(null), setMode("rest")))} />
        ) : <p className="stepwhy">{job.reach.why}</p>)}

        {mode === "split" && (
          <SplitJob start={problems.length > 1 ? problems
                      : [{ title, words: words ?? "", tradeId: job.tradeId ?? tradeFromText(job.summary, job.detail) },
                         { title: "", words: "", tradeId: null }]}
                    trades={desk.trades} busy={busy}
                    onSplit={(parts) => void act({ action: "split", parts }, start(step))} />
        )}

        {mode === "add" && (
          <AddHelper key={job.helpers.length} job={job} desk={desk} busy={busy} reload={reload}
                     onGo={(b) => void act({ action: "add", ...b }, start(step))} />
        )}

        {mode === "cancel" && (
          <Sentence busy={busy} label="Reason for cancelling" button="Cancel work order" min={3}
                    onSave={(note) => void act({ action: "cancel", note }, "rest")} />
        )}

        {mode === "rest" && (
          <div className="stepacts">
            {nextUp && (
              <button type="button" className={step.tab === "you" ? "btn" : "btn pri"}
                      onClick={() => onOpen(nextUp.id)} title={nextUp.title}>
                Next work order
              </button>
            )}
            {step.need && <button type="button" className="btn pri" onClick={() => setMode(start(step))}>
              {step.say}
            </button>}
          </div>
        )}

        <nav className="stepelse" aria-label="Other things you can do">
          {mode !== start(step) && mode !== "rest" && (
            <button type="button" className="linkbtn" onClick={() => { setProblem(null); setMode(start(step)); }}>
              Back
            </button>
          )}
          {!shut && job.who && mode !== "done" && mode !== "ask" && (
            <button type="button" className="linkbtn" onClick={() => { setBeen(null); setMode("done"); }}>Mark completed</button>
          )}
          {!shut && job.who && mode !== "been" && mode !== "ask" && (
            <button type="button" className="linkbtn" onClick={() => { setBeen(null); setMode("been"); }}>
              Visited, work incomplete
            </button>
          )}
          {!shut && job.who && mode !== "date" && mode !== "ask" && (
            <button type="button" className="linkbtn" onClick={() => setMode("date")}>
              {job.scheduledFor ? "Reschedule" : "Schedule visit"}
            </button>
          )}
          {!shut && job.who && job.tenant && mode !== "unsure"
            && (job.scheduledFor ? Date.parse(job.visitEndsAt ?? job.scheduledFor) > Date.now() : job.ask) && (
            <button type="button" className="linkbtn" onClick={() => { setSaid(null); setMode("unsure"); }}>
              Record a call with {first(job.tenant.name)}
            </button>
          )}
          {!shut && job.who && texts && mode !== "newtime" && mode !== "call" && (
            <button type="button" className="linkbtn" onClick={() => { setSaid(null); setMode("newtime"); }}>
              Ask {first(job.tenant?.name)} for a new time
            </button>
          )}
          {!shut && job.who && mode !== "later" && mode !== "ask" && (
            <button type="button" className="linkbtn" onClick={() => setMode("later")}>Set follow-up</button>
          )}
          {!shut && job.who && mode !== "parts" && mode !== "ask" && job.status !== "needs_parts" && (
            <button type="button" className="linkbtn" onClick={() => setMode("parts")}>Awaiting parts</button>
          )}
          {!shut && (job.who || field) && mode !== "assign" && (
            <button type="button" className="linkbtn" onClick={() => setMode("assign")}>
              {job.who ? "Reassign" : "Assign to someone else"}
            </button>
          )}
          {canTell && mode !== "tenant" && (
            <button type="button" className="linkbtn" onClick={() => { setSaid(null); setMode("tenant"); }}>
              Message {first(job.tenant?.name)}
            </button>
          )}
          {boss && !shut && mode !== "split" && problems.length < 2 && (
            <button type="button" className="linkbtn" onClick={() => setMode("split")}>
              Split work order
            </button>
          )}
          {boss && !shut && mode !== "cancel" && (
            <button type="button" className="linkbtn" onClick={() => setMode("cancel")}>Cancel work order</button>
          )}
          {boss && shut && (
            <button type="button" className="linkbtn" disabled={busy}
                    onClick={() => void act({ action: "reopen" })}>Reopen</button>
          )}
        </nav>
        </>}
      </section>

      {(job.who || job.helpers.length > 0) && (
        <section className="jpsec">
          <h3>People on this work order</h3>
          <ul className="jppeople">
            {job.who && <li><b>{job.who}</b><span>Main contact{opened(job.vendorId)}</span></li>}
            {job.helpers.map((h) => (
              <li key={h.id}>
                <b>{h.name}</b>
                <span>{h.textedAt ? `Texted ${when(h.textedAt)}` : "Added"}{opened(h.id)}</span>
                {!shut && desk.canEdit && (
                  <button type="button" className="linkbtn" disabled={busy} aria-label={`Remove ${h.name}`}
                          onClick={() => void act({ action: "remove", toKind: h.kind, toId: h.id })}>Remove</button>
                )}
              </li>
            ))}
          </ul>
          {!shut && job.who && job.scheduledFor && Date.parse(job.scheduledFor) > Date.now()
            && job.status !== "needs_parts" && (
            <Reminders job={job} desk={desk} busy={busy}
                       onSet={(on) => void act({ action: "reminders", on }, mode)} />
          )}
          {!shut && desk.canEdit && job.who && mode !== "add" && (
            <button type="button" className="linkbtn" onClick={() => { setSaid(null); setMode("add"); }}>
              + Add another person
            </button>
          )}
        </section>
      )}

      <section className="jpsec">
        <h3>Reported issue</h3>
        <p className="jpwords">{words && words !== title ? words : title}</p>
        <p className="jpsmall">
          Reported {when(job.createdAt)}
          {detail?.rmIssue ? ` · Rent Manager issue ${detail.rmIssue}` : ""}
        </p>
        {detail && detail.before.length > 0 && <Shots files={detail.before} />}
        {!shut && desk.canEdit && (
          <AddFiles label="Add a photo of the issue" onFiles={async (files) => {
            const err = await attach(job.id, files, false);
            setProblem(err); await look();
          }} />
        )}
      </section>

      {job.conversationId && (desk.office || desk.canEdit) && (
        <section className="jpsec">
          <h3>Messages with {first(job.tenant?.name)}</h3>
          <Lines lines={detail?.tenantSaid ?? null} them={first(job.tenant?.name)} none="No messages yet." />
          {desk.office
            ? <Link className="linkbtn" href={`/c/${job.conversationId}`}>View full conversation</Link>
            : job.canCall && !["call", "unsure"].includes(mode) && (
              <CallTenant at={`/api/jobs/${job.id}/call`} jobId={job.id} name={first(job.tenant?.name)} />
            )}
        </section>
      )}

      {(desk.office ? detail?.vendors ?? [] : []).map((v) => (
        <section className="jpsec" key={v.id}>
          <h3>Messages with {v.name}</h3>
          <Lines lines={v.said} them={first(v.name)} none="No messages yet." />
          {v.thread && (
            <Link className="linkbtn" href={`/c/${v.thread}`}>View full conversation</Link>
          )}
        </section>
      ))}

      {detail && (detail.after.length > 0 || detail.waiver) && (
        <section className="jpsec">
          <h3>{shut ? "Completed work" : "Photos from the work"}</h3>
          {detail.waiver && <p className="jpwords">{detail.waiver}</p>}
          <Shots files={detail.after} />
        </section>
      )}

      {desk.office ? <Costs key={job.status} job={job} desk={desk} reload={reload} />
        : job.finding && (
          <section className="jpsec"><h3>Cause</h3><p className="jpwords">{job.finding}</p></section>
        )}

      <Before job={job} desk={desk} onOpen={onOpen} />

      <section className="jpsec">
        <h3>Activity</h3>
        {lost && <p className="err">{lost}</p>}
        <ul className="jplog">
          {(detail?.events ?? []).map((e) => (
            <li key={e.id}>
              <span>{e.kind === "tenant_told" ? `Notified ${first(job.tenant?.name)}: ${e.body}` : e.body}</span>
              <small>{when(e.at)}{e.who ? ` · ${e.who}` : ""}</small>
            </li>
          ))}
          <li><span>Reported</span><small>{when(job.createdAt)}</small></li>
        </ul>
        {desk.canEdit && (
          <NoteBox onSave={(note) => act({ action: "note", note }, mode)} />
        )}
      </section>
    </article>
  );
}

/** Who is reminded before the visit, and who cannot be. */
function Reminders(
  { job, desk, busy, onSet }: { job: DeskRow; desk: Desk; busy: boolean; onSet: (on: boolean) => void },
) {
  const people = [
    { id: job.vendorId ?? job.staffId, name: job.who!, staff: !job.vendorId },
    ...job.helpers.map((h) => ({ id: h.id as string | null, name: h.name, staff: h.kind === "staff" })),
  ];
  const texted = (p: (typeof people)[number]) =>
    p.staff || Boolean(desk.vendors.find((v) => v.id === p.id)?.canText);
  const all = [...(job.tenant ? [{ name: first(job.tenant.name), ok: job.reach.by === "sms" }] : []),
    ...people.map((p) => ({ name: p.name, ok: texted(p) }))];
  const go = all.filter((p) => p.ok).map((p) => p.name), not = all.filter((p) => !p.ok).map((p) => p.name);
  return (
    <p className="jpremind">
      {job.reminders ? (
        <>
          <b>Reminders at {clock(reminderAt(job.scheduledFor!))}</b>, 45 minutes before
          {go.length ? `: ${go.join(", ")}.` : "."}
          {not.length > 0 && <> No mobile number for {not.join(", ")}, so please call.</>}
        </>
      ) : <b>Reminders are off for this visit.</b>}{" "}
      {desk.canEdit && (
        <button type="button" className="linkbtn" disabled={busy} onClick={() => onSet(!job.reminders)}>
          {job.reminders ? "Turn off reminders" : "Turn on reminders"}
        </button>
      )}
    </p>
  );
}

/* ------------------------------------------------------------- the steps */

/** Who went and when, carried from the first question to the next. */
type Went = { to: string; day: string; tradeId: string };

function Assign(
  { job, desk, busy, reload, onGo, onDone, onBeen }: {
    job: DeskRow; desk: Desk; busy: boolean; reload: () => Promise<void>;
    onGo: (b: Record<string, unknown>) => void;
    onDone: (w: Went) => void; onBeen: (w: Went) => void;
  },
) {
  const [tradeId, setTrade] = useState(job.tradeId ?? tradeFromText(job.summary, job.detail) ?? "");
  const offers = offersFor(tradeId || null, job, desk.vendors, desk.jobs)
    .filter((o) => o.vendor.id !== job.vendorId);
  /* The best match is chosen already, so the usual case is one press. */
  const [to, setTo] = useState(offers[0] ? `contact:${offers[0].vendor.id}` : "");
  const [draft, setDraft] = useState(() => vendorDraft(job, job.tenant));
  const today = dayOf(Date.now());
  /* A day already on the ticket that has gone by is the day somebody went. */
  const old = job.who ? null : visitAt(job);
  const [day, setDay] = useState(old && dayOf(old) < today ? dayOf(old) : "");
  const [time, setTime] = useState("09:00");
  const past = day !== "" && day < today;
  const went = { to, day, tradeId };

  const [kind, id] = to.split(":");
  const vendor = kind === "contact" ? desk.vendors.find((v) => v.id === id) : undefined;
  const person = vendor?.name ?? desk.staff.find((s) => s.id === id)?.name ?? "";
  const go = (tell: "text" | "told") => onGo({
    toKind: kind, toId: id, tradeId, when: toInstant(day, time), tell, text: draft,
  });

  return (
    <>
      <label className="steplab">Trade
        <select value={tradeId} onChange={(e) => {
          const next = e.target.value;
          setTrade(next);
          const best = offersFor(next || null, job, desk.vendors, desk.jobs)[0];
          setTo(best ? `contact:${best.vendor.id}` : "");
        }}>
          <option value="">Not specified</option>
          {desk.trades.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
        </select>
      </label>
      <PersonPick offers={offers} vendors={desk.vendors} staff={desk.staff} trades={desk.trades}
                  tradeId={tradeId} value={to} onChange={setTo} onAdded={desk.office ? reload : undefined} />

      {to && (
        <>
          <p className="steplab">Visit date <span className="opt">(leave blank if not yet known)</span></p>
          <DayTime day={day} time={time} onDay={setDay} onTime={setTime} />
          {past && <p className="steplab">That date has passed. What was the outcome?</p>}
          {!past && vendor?.canText && (
            <label className="steplab">Text message to {person}
              <textarea rows={5} value={draft} onChange={(e) => setDraft(e.target.value)} />
              <span className="stepwhy">
                A link to their work orders is added at the end, where they can provide a date
                {vendor.employee || !desk.office ? ", notes and photos" : ", photos and the invoice"}.
              </span>
            </label>
          )}
          <div className="stepacts">
            {past ? (
              <>
                <button type="button" className="btn pri" onClick={() => onBeen(went)}>
                  Visited, work incomplete
                </button>
                <button type="button" className="btn" onClick={() => onDone(went)}>Work completed</button>
              </>
            ) : vendor?.canText ? (
              <>
                <button type="button" className="btn pri" disabled={busy} onClick={() => go("text")}>
                  {busy ? "Sending…" : `Text ${person}`}
                </button>
                <button type="button" className="btn" disabled={busy} onClick={() => go("told")}>
                  Already notified
                </button>
              </>
            ) : (
              <button type="button" className="btn pri" disabled={busy} onClick={() => go("told")}>
                {busy ? "Saving…" : kind === "staff" ? `Assign to ${person}` : `Assign ${person} without a text`}
              </button>
            )}
          </div>
          {!past && vendor && !vendor.canText && (
            <p className="stepwhy">
              There is no mobile number for {person}, so please call them. No text is sent. {desk.office
                ? <>Add the number on <Link href="/people?tab=vendors">the vendor list</Link> and you can text them from here.</>
                : "Ask the office to add the number."}
            </p>
          )}
          {!past && kind === "staff" && <p className="stepwhy">{person} will be notified in the app.</p>}
        </>
      )}
      {!past && (
        <p className="stepwhy beenask">
          Already visited?{" "}
          <button type="button" className="linkbtn" onClick={() => onBeen(went)}>Work incomplete</button>
          <button type="button" className="linkbtn" onClick={() => onDone(went)}>Work completed</button>
        </p>
      )}
    </>
  );
}

/** Somebody going as well. They get a link of their own, so what they send is
 *  under their name and they see only what they are on. */
function AddHelper(
  { job, desk, busy, reload, onGo }: {
    job: DeskRow; desk: Desk; busy: boolean; reload: () => Promise<void>;
    onGo: (b: Record<string, unknown>) => void;
  },
) {
  const on = new Set([job.vendorId, job.staffId, ...job.helpers.map((h) => h.id)]);
  const [to, setTo] = useState("");
  const [draft, setDraft] = useState(() =>
    vendorDraft(job, job.tenant).replace("When are you available?", `You are working on this with ${job.who}.`));
  const [kind, id] = to.split(":");
  const vendor = kind === "contact" ? desk.vendors.find((v) => v.id === id) : undefined;
  const person = vendor?.name ?? desk.staff.find((s) => s.id === id)?.name ?? "";
  const go = (tell: "text" | "told") => onGo({ toKind: kind, toId: id, tell, text: draft });
  return (
    <>
      <PersonPick offers={[]} vendors={desk.vendors.filter((v) => !on.has(v.id))}
                  staff={desk.staff.filter((s) => !on.has(s.id))} trades={desk.trades}
                  tradeId="" value={to} onChange={setTo} onAdded={desk.office ? reload : undefined} />
      {to && vendor?.canText && (
        <label className="steplab">Text message to {person}
          <textarea rows={5} value={draft} onChange={(e) => setDraft(e.target.value)} />
          <span className="stepwhy">A personal link is added at the end. Photos and notes sent from it are recorded under {person}.</span>
        </label>
      )}
      {to && (
        <div className="stepacts">
          {vendor?.canText && (
            <button type="button" className="btn pri" disabled={busy} onClick={() => go("text")}>
              {busy ? "Sending…" : `Text ${person}`}
            </button>
          )}
          <button type="button" className={vendor?.canText ? "btn" : "btn pri"} disabled={busy} onClick={() => go("told")}>
            {vendor?.canText ? "Already notified" : kind === "staff" ? `Add ${person}` : `Add ${person} without a text`}
          </button>
        </div>
      )}
      {vendor && !vendor.canText && (
        <p className="stepwhy">
          There is no mobile number for {person}, so no link can be sent. {desk.office
            ? <>Add the number on <Link href="/people?tab=vendors">the vendor list</Link>.</>
            : "Ask the office to add the number."}
        </p>
      )}
      {to && kind === "staff" && <p className="stepwhy">{person} will be notified in the app.</p>}
    </>
  );
}

function SetDate(
  { busy, at, onSave }: { busy: boolean; at: string | null; onSave: (iso: string) => void },
) {
  const [day, setDay] = useState(at && Date.parse(at) > Date.now() ? dayOf(at) : "");
  const [time, setTime] = useState("09:00");
  const iso = toInstant(day, time);
  return (
    <>
      <DayTime day={day} time={time} onDay={setDay} onTime={setTime} />
      <div className="stepacts">
        <button type="button" className="btn pri" disabled={busy || !iso} onClick={() => onSave(iso!)}>
          {busy ? "Saving…" : "Save visit"}
        </button>
      </div>
    </>
  );
}

/** Been out, not finished: who, what day, and the day they go back if known. */
function Been(
  { job, desk, busy, reload, from, onSave }: {
    job: DeskRow; desk: Desk; busy: boolean; reload: () => Promise<void>; from: Went | null;
    onSave: (b: Record<string, unknown>) => void;
  },
) {
  const tradeId = from?.tradeId || job.tradeId || tradeFromText(job.summary, job.detail) || "";
  const offers = offersFor(tradeId || null, job, desk.vendors, desk.jobs);
  const today = dayOf(Date.now());
  const was = visitAt(job);
  const [to, setTo] = useState(from?.to || (offers[0] ? `contact:${offers[0].vendor.id}` : ""));
  const [day, setDay] = useState(from?.day && from.day <= today ? from.day
    : was && dayOf(was) < today ? dayOf(was) : today);
  const [back, setBack] = useState("");
  const [time, setTime] = useState("09:00");
  const [note, setNote] = useState("");
  const [ask, setAsk] = useState(askOn(urgencyOf(job) === 1));
  const [kind, id] = to.split(":");
  const name = job.who ?? desk.vendors.find((v) => v.id === id)?.name
    ?? desk.staff.find((s) => s.id === id)?.name ?? "them";
  const again = toInstant(back, time);
  const tooEarly = again !== null && Date.parse(again) < Date.now();

  return (
    <>
      {!job.who && (
        <>
          <p className="steplab">Who visited?</p>
          <PersonPick offers={offers} vendors={desk.vendors} staff={desk.staff} trades={desk.trades}
                      tradeId={tradeId} value={to} onChange={setTo} onAdded={desk.office ? reload : undefined} />
        </>
      )}
      <label className="steplab">Visit date
        <input type="date" value={day} max={today} onChange={(e) => setDay(e.target.value)} />
      </label>
      <p className="steplab">Return visit <span className="opt">(leave blank if not yet scheduled)</span></p>
      <DayTime day={back} time={time} onDay={setBack} onTime={setTime} />
      {tooEarly && <p className="err">Choose a future date and time.</p>}
      {!back && (
        <label className="steplab">Follow up with {name} on
          <input type="date" value={ask} min={dayOf(Date.now() + 864e5)} onChange={(e) => setAsk(e.target.value)} />
          <span className="stepwhy">This returns to Needs attention that morning.</span>
        </label>
      )}
      <label className="steplab">Notes <span className="opt">(optional)</span>
        <input value={note} onChange={(e) => setNote(e.target.value)} />
      </label>
      <div className="stepacts">
        <button type="button" className="btn pri"
                disabled={busy || !day || day > today || tooEarly || (!back && ask <= today) || (!job.who && !id)}
                onClick={() => onSave({
                  went: toInstant(day, "00:00"), back: again, note: note.trim(),
                  followUp: back ? null : toInstant(ask, "08:00"),
                  ...(!job.who ? { toKind: kind, toId: id, tradeId } : {}),
                })}>
          {busy ? "Saving…" : name === "them" ? "Save visit" : `Save visit by ${name}`}
        </button>
      </div>
      <p className="stepwhy">
        No text is sent. The cause and cost can be added when the work is completed.
      </p>
    </>
  );
}

/** The day to ask, offered before anybody picks one: tomorrow for an
 *  emergency, three days for anything else. */
const askOn = (urgent: boolean) => dayOf(Date.now() + (urgent ? 1 : 3) * 864e5);

function Later(
  { busy, urgent, onSave }: { busy: boolean; urgent: boolean; onSave: (b: Record<string, unknown>) => void },
) {
  const [on, setOn] = useState(askOn(urgent));
  const [note, setNote] = useState("");
  return (
    <>
      <label className="steplab">Follow-up date
        <input type="date" value={on} min={dayOf(Date.now() + 864e5)} onChange={(e) => setOn(e.target.value)} />
      </label>
      <label className="steplab">Notes <span className="opt">(optional)</span>
        <input value={note} onChange={(e) => setNote(e.target.value)} />
      </label>
      <div className="stepacts">
        <button type="button" className="btn pri" disabled={busy || on <= dayOf(Date.now())}
                onClick={() => onSave({ on: toInstant(on, "08:00"), note: note.trim() })}>
          {busy ? "Saving…" : "Save follow-up"}
        </button>
      </div>
      <p className="stepwhy">This returns to Needs attention that morning. No text is sent.</p>
    </>
  );
}

function Finish(
  { job, desk, busy, proof, reload, from, onPhotos, onDone }: {
    from: Went | null; job: DeskRow; desk: Desk; busy: boolean; proof: number; reload: () => Promise<void>;
    onPhotos: (f: File[]) => Promise<void>;
    onDone: (b: Record<string, unknown>) => void;
  },
) {
  const tradeId = from?.tradeId || job.tradeId || tradeFromText(job.summary, job.detail) || "";
  const offers = offersFor(tradeId || null, job, desk.vendors, desk.jobs);
  const [to, setTo] = useState(from?.to || (offers[0] ? `contact:${offers[0].vendor.id}` : ""));
  const today = dayOf(Date.now());
  const was = visitAt(job);
  const [day, setDay] = useState(from?.day && from.day <= today ? from.day
    : was && dayOf(was) < today ? dayOf(was) : today);
  const [how, setHow] = useState("");
  const [finding, setFinding] = useState(job.finding ?? "");
  const [cost, setCost] = useState(job.costCents ? String(job.costCents / 100) : "");

  const [kind, id] = to.split(":");
  const name = job.who ?? desk.vendors.find((v) => v.id === id)?.name
    ?? desk.staff.find((s) => s.id === id)?.name ?? null;
  const quick = [
    name ? `${name} confirmed the work is complete.` : null,
    job.tenant?.name ? `${first(job.tenant.name)} confirmed it is working.` : null,
    "I verified the work in person.",
  ].filter((x): x is string => Boolean(x));

  return (
    <>
      {!job.who && (
        <>
          <p className="steplab">Completed by</p>
          <PersonPick offers={offers} vendors={desk.vendors} staff={desk.staff} trades={desk.trades}
                      tradeId={tradeId} value={to} onChange={setTo} onAdded={desk.office ? reload : undefined} />
        </>
      )}
      <label className="steplab">Completion date
        <input type="date" value={day} max={today} onChange={(e) => setDay(e.target.value)} />
      </label>
      <p className="steplab">How was completion confirmed?</p>
      <div className="quick">
        {quick.map((s) => (
          <button key={s} type="button" className={`daybtn${how === s ? " on" : ""}`}
                  onClick={() => setHow(s)}>{s}</button>
        ))}
      </div>
      <textarea rows={2} value={how} aria-label="How completion was confirmed"
                placeholder="Or enter your own" onChange={(e) => setHow(e.target.value)} />
      <AddFiles label={proof ? `${proof} completion photo${proof === 1 ? "" : "s"} added. Add more` : "Or add a photo of the completed work"}
                onFiles={onPhotos} />
      <label className="steplab">Cause <span className="opt">(optional)</span>
        <input value={finding} placeholder="Bad thermostat, replaced it" onChange={(e) => setFinding(e.target.value)} />
      </label>
      {desk.office && (
        <label className="steplab">Cost <span className="opt">(leave blank if not yet known)</span>
          <input inputMode="decimal" value={cost} placeholder="$" onChange={(e) => setCost(e.target.value)} />
        </label>
      )}
      <div className="stepacts">
        <button type="button" className="btn pri"
                disabled={busy || !day || (how.trim().length < 10 && !proof)}
                onClick={() => onDone({
                  note: how.trim(), finding: finding.trim(), costCents: parseMoney(cost),
                  // Today is "now"; an earlier day is its afternoon.
                  when: day === today ? null : toInstant(day, "17:00"),
                  ...(!job.who && id ? { toKind: kind, toId: id, tradeId } : {}),
                })}>
          {busy ? "Saving…" : "Mark completed"}
        </button>
      </div>
    </>
  );
}

function TellTenant(
  { job, onSent, onSkip }: { job: DeskRow; onSent: () => Promise<void>; onSkip: () => void },
) {
  const [text, setText] = useState(() => tenantDraft(
    { ...job, going: [job.who, ...job.helpers.map((h) => h.name)] },
    job.tenant?.name ?? null, job.reach.by === "sms"));
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function send() {
    setBusy(true); setProblem(null);
    const res = await fetch(`/api/conversations/${job.conversationId}/reply`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ body: text.trim(), jobId: job.id }),
    }).catch(() => null);
    const out = await res?.json().catch(() => ({})) ?? {};
    // The route answers 200 with ok:false when the carrier refused it.
    if (!res?.ok || !out.ok) {
      setBusy(false);
      setProblem(out.error ?? "The message did not go through. Nothing was sent.");
      return;
    }
    await onSent();
  }

  return (
    <>
      <p className="stepwhy">
        Sent by {job.reach.by === "email" ? "email" : "text"}{(job.reach.by === "email" ? job.reach.to : job.tenant?.phone)
          ? ` to ${job.reach.by === "email" ? job.reach.to : job.tenant?.phone}` : ""}{job.reach.by === "sms" ? " from the company number" : ""}.
        Review and edit before sending.
        {asks(text) && " A link with large buttons is added when you send it."}
      </p>
      <textarea rows={4} value={text} aria-label="Message" onChange={(e) => setText(e.target.value)} />
      {problem && <p className="err" role="alert">{problem}</p>}
      <div className="stepacts">
        <button type="button" className="btn pri" disabled={busy || !text.trim()} onClick={() => void send()}>
          {busy ? "Sending…" : "Send"}
        </button>
        <button type="button" className="btn" disabled={busy} onClick={onSkip}>No message needed</button>
      </div>
    </>
  );
}

function Sentence(
  { label, button, busy, min = 0, onSave }:
  { label: string; button: string; busy: boolean; min?: number; onSave: (v: string) => void },
) {
  const [v, setV] = useState("");
  return (
    <>
      <label className="steplab">{label}
        <input value={v} onChange={(e) => setV(e.target.value)} />
      </label>
      <div className="stepacts">
        <button type="button" className="btn pri" disabled={busy || v.trim().length < min}
                onClick={() => onSave(v.trim())}>{busy ? "Saving…" : button}</button>
      </div>
    </>
  );
}

/** A job raised by hand has no conversation to file, so the home is picked. */
function PickHome({ busy, onPick }: { busy: boolean; onPick: (id: string) => void }) {
  const [id, setId] = useState("");
  return (
    <>
      <HomeSearch value={id} onChange={setId} />
      <div className="stepacts">
        <button type="button" className="btn pri" disabled={busy || !id} onClick={() => onPick(id)}>Save</button>
      </div>
    </>
  );
}

/* --------------------------------------------------------- looking it up */

function Lines({ lines, them, none }: { lines: Said[] | null; them: string; none: string }) {
  if (!lines) return <p className="jpsmall">Loading…</p>;
  if (!lines.length) return <p className="jpsmall">{none}</p>;
  return (
    <ul className="jplines">
      {lines.map((m) => (
        <li key={m.id} className={m.mine ? "mine" : ""}>
          <b>{m.mine ? "Us" : them}</b> {m.body}
          <small>{when(m.at)}{m.failed ? " · did not go through" : m.mine && m.delivered ? " · delivered" : ""}</small>
        </li>
      ))}
    </ul>
  );
}

function Shots({ files }: { files: File_[] }) {
  return (
    <div className="jpshots">
      {files.map((f) => <Attachment key={f.path} path={f.path} src={f.src ?? undefined} />)}
    </div>
  );
}

function AddFiles({ label, onFiles }: { label: string; onFiles: (f: File[]) => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  return (
    <label className="addfiles">
      <input type="file" multiple accept="image/*,video/*,application/pdf" className="visuallyhidden"
             disabled={busy}
             onChange={async (e) => {
               const files = [...(e.target.files ?? [])];
               e.target.value = "";
               if (!files.length) return;
               setBusy(true); await onFiles(files); setBusy(false);
             }} />
      {busy ? "Uploading…" : label}
    </label>
  );
}

async function attach(jobId: string, files: File[], proof: boolean): Promise<string | null> {
  const form = new FormData();
  if (proof) form.set("as", "proof");
  for (const f of files) form.append("files", f);
  const res = await fetch(`/api/jobs/${jobId}/attach`, { method: "POST", body: form }).catch(() => null);
  const out = await res?.json().catch(() => ({})) ?? {};
  if (out.refused?.length) return `Not added: ${out.refused.join("; ")}`;
  return res?.ok ? null : out.error ?? "The photo did not upload. It may be too large.";
}

function NoteBox({ onSave }: { onSave: (note: string) => Promise<boolean> }) {
  const [v, setV] = useState("");
  return (
    <form className="jpnote" onSubmit={async (e) => {
      e.preventDefault();
      if (v.trim() && await onSave(v.trim())) setV("");
    }}>
      <input value={v} placeholder="Add a note" aria-label="Note"
             onChange={(e) => setV(e.target.value)} />
      <button type="submit" className="btn" disabled={!v.trim()}>Add</button>
      {v.trim() && <p className="stepwhy">Notes are for reference only and do not change the status. Use the options at the top to update it.</p>}
    </form>
  );
}

/** What it cost, beside what that kind of work has cost before. Saved on
 *  leaving a box: it is filled in while holding a stack of invoices. */
/** What has been fixed at this home before, who did it and what it cost. */
function Before({ job, desk, onOpen }: { job: DeskRow; desk: Desk; onOpen: (id: string) => void }) {
  const past = job.unitId ? desk.jobs
    .filter((j) => j.unitId === job.unitId && j.id !== job.id && j.status === "done")
    .sort((a, b) => Date.parse(b.completedAt ?? b.createdAt) - Date.parse(a.completedAt ?? a.createdAt)) : [];
  if (!past.length) return null;
  return (
    <section className="jpsec">
      <h3>Repair history at this home</h3>
      <ul className="jplog">
        {past.slice(0, 8).map((j) => (
          <li key={j.id}>
            <button type="button" className="linkbtn" onClick={() => onOpen(j.id)}>{jobTitle(j.summary, j.detail)}</button>
            {j.finding && <span>{j.finding}</span>}
            <small>
              {[new Date(j.completedAt ?? j.createdAt).toLocaleDateString("en-US", {
                timeZone: "America/New_York", month: "short", day: "numeric", year: "numeric" }),
                j.who, j.costCents ? money(j.costCents) : null].filter(Boolean).join(" · ")}
            </small>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Costs({ job, desk, reload }: { job: DeskRow; desk: Desk; reload: () => Promise<void> }) {
  const [cost, setCost] = useState(job.costCents ? String(job.costCents / 100) : "");
  const [ref, setRef] = useState(job.invoiceRef ?? "");
  const [finding, setFinding] = useState(job.finding ?? "");
  const [state, setState] = useState<"" | "Saving…" | "Saved" | "Didn't save">("");

  async function save(patch: Record<string, unknown>) {
    setState("Saving…");
    const res = await fetch(`/api/jobs/${job.id}`, {
      method: "PATCH", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    }).catch(() => null);
    setState(res?.ok ? "Saved" : "Didn't save");
    if (res?.ok) void reload();
  }

  const bench = job.tradeId ? benchmark(desk.jobs
    .filter((j) => j.id !== job.id && j.tradeId === job.tradeId && j.costCents)
    .map((j) => ({ cents: j.costCents!, on: j.completedAt?.slice(0, 10) ?? null,
                   what: jobTitle(j.summary, j.detail), who: j.who }))) : null;

  return (
    <section className="jpsec">
      <h3>Cause and cost</h3>
      {job.status !== "done" && !job.finding && !job.costCents && (
        <p className="jpsmall">Not yet known. Add these when available.</p>
      )}
      <input className="wrongbox" value={finding} placeholder="Cause" aria-label="Cause"
             disabled={!desk.canEdit} onChange={(e) => setFinding(e.target.value)}
             onBlur={() => { if (finding.trim() !== (job.finding ?? "")) void save({ finding }); }} />
      <div className="jpcost">
        <select value={job.tradeId ?? ""} aria-label="Trade" disabled={!desk.canEdit}
                onChange={(e) => void save({ tradeId: e.target.value })}>
          <option value="">Trade</option>
          {desk.trades.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
        </select>
        <label className="moneybox">
          <span aria-hidden="true">$</span>
          <input inputMode="decimal" value={cost} placeholder="0" aria-label="Cost" disabled={!desk.canEdit}
                 onChange={(e) => setCost(e.target.value)}
                 onBlur={() => {
                   const cents = parseMoney(cost);
                   if (cents !== job.costCents) void save({ costCents: cents });
                 }} />
        </label>
        <input className="refbox" value={ref} placeholder="Invoice #" aria-label="Invoice number"
               disabled={!desk.canEdit} onChange={(e) => setRef(e.target.value)}
               onBlur={() => { if (ref !== (job.invoiceRef ?? "")) void save({ invoiceRef: ref }); }} />
        {state && <span className="jpsmall">{state}</span>}
      </div>
      {bench && (
        <p className="jpsmall">
          Typical cost {money(bench.median)} ({money(bench.low)} to {money(bench.high)},
          from {bench.count} previous).
        </p>
      )}
    </section>
  );
}

"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { benchmark, money, parseMoney } from "@/lib/prices";
import {
  jobTitle, jobWords, offersFor, tenantDraft, tradeFromText, twinOf, urgencyOf, vendorDraft,
  visitAt, type Need, type Step,
} from "@/lib/desk";
import { KEPT_WHOLE, problemsIn } from "@/lib/split";
import type { DeskRow } from "@/app/api/maintenance/route";
import type { Desk } from "@/components/MaintenanceDesk";
import { DayTime, PersonPick, dayOf, toInstant } from "@/components/JobPeople";
import PlaceNeeded from "@/components/PlaceNeeded";
import SplitJob from "@/components/SplitJob";
import Attachment from "@/components/Attachment";

type Said = { id: string; mine: boolean; body: string; at: string; failed: boolean };
type File_ = { path: string; src: string | null };
type Detail = {
  events: { id: string; at: string; kind: string; body: string; who: string | null }[];
  tenantSaid: Said[]; vendorSaid: Said[]; vendorThread: string | null;
  before: File_[]; after: File_[]; waiver: string | null; rmIssue: string | null;
};

/** What the box at the top is asking for. */
type Mode = Exclude<Need, null | "check" | "wrap"> | "done" | "tenant" | "cancel" | "ask" | "split" | "rest";

const when = (iso: string) => new Date(iso).toLocaleString("en-US", {
  timeZone: "America/New_York", weekday: "short", month: "short", day: "numeric",
  hour: "numeric", minute: "2-digit",
});
const first = (n: string | null | undefined) =>
  ((n ?? "").includes(",") ? n!.split(",")[1]! : n ?? "").trim().split(/\s+/)[0] || "the tenant";

const start = (step: Step): Mode =>
  step.need === "check" ? "ask" : step.need === "wrap" ? "tenant" : step.need ?? "rest";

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
  const [lost, setLost] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>(start(step));
  const [said, setSaid] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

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
  const at = `${job.status}|${step.need}|${job.unitId}`;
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
    setBusy(true); setProblem(null); setSaid(null);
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

  const title = jobTitle(job.summary, job.detail);
  const words = jobWords(job.summary, job.detail);
  const shut = job.status === "done" || job.status === "cancelled";
  const canTell = job.reach.by !== "none" && Boolean(job.conversationId);
  const tell: Mode = canTell ? "tenant" : "rest";
  const twin = twinOf(job, desk.jobs);
  /* Asked once the history is in, because "Keep as one" is written there. */
  const problems = shut || !detail || detail.events.some((e) => e.body === KEPT_WHOLE)
    ? [] : problemsIn(job.summary, job.detail);
  const label = (id: string | null) => desk.trades.find((t) => t.id === id)?.label ?? null;
  const siblings = job.requestId ? desk.jobs.filter((j) => j.id !== job.id
    && j.requestId === job.requestId && j.status !== "cancelled" && j.id !== twin?.id) : [];
  const level = urgencyOf(job);
  const who = job.who ?? "them";

  const heading: Record<Mode, string> = {
    place: "Which home is this?",
    assign: job.who ? "Give it to someone else" : "Who is going?",
    date: `When is ${who} going?`,
    ask: step.say,
    parts: job.status === "needs_parts" ? "Has the part come in?" : "What are you waiting for?",
    done: "Mark it finished",
    tenant: `Let ${first(job.tenant?.name)} know`,
    cancel: "Not needed any more?",
    split: "Split into separate jobs",
    rest: step.say,
  };

  const stages: [string, boolean][] = [
    ["Reported", true],
    ["Someone going", Boolean(job.vendorId || job.staffId)],
    ["Visit set", Boolean(visitAt(job)) || job.status === "done"],
    ["Fixed", job.status === "done"],
  ];

  return (
    <article className="jobpanel">
      <header className="jphead">
        <button type="button" className="chevron" onClick={onBack} aria-label="Back to the list">
          &lsaquo;
        </button>
        <div className="jpname">
          <h2>{title}</h2>
          <p>
            {job.where ?? "No address yet"}
            {job.tenant?.name ? ` · ${job.tenant.name}` : ""}
            {job.tenant?.tel && <> · <a href={`tel:${job.tenant.tel}`}>{job.tenant.phone}</a></>}
          </p>
        </div>
        {!shut && desk.canEdit && (
          <select className={`jpurg u${level}`} value={level} aria-label="How urgent"
                  onChange={(e) => void act({ action: "urgency", urgency: Number(e.target.value) })}>
            <option value={1}>Emergency</option>
            <option value={2}>Urgent</option>
            <option value={3}>Normal</option>
            <option value={4}>When convenient</option>
            <option value={5}>Whenever</option>
          </select>
        )}
      </header>

      {job.status !== "cancelled" && (
        <ol className="jpstages" aria-label="How far along">
          {stages.map(([name, ok]) => <li key={name} className={ok ? "ok" : ""}>{name}</li>)}
        </ol>
      )}

      {twin && desk.canEdit && (
        <div className="jptwin">
          <p>
            <b>This looks like it is written down twice.</b> Another open ticket at the same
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
              Combine into one
            </button>
            <button type="button" className="btn" onClick={() => onOpen(twin.id)}>
              Look at the other one
            </button>
          </div>
        </div>
      )}

      {!twin && problems.length > 1 && mode !== "split" && desk.canEdit && (
        <div className="jptwin">
          <p><b>This request looks like {problems.length} different problems.</b></p>
          <ol>
            {problems.map((p) => (
              <li key={p.title}>{p.title}{label(p.tradeId) && <span> · {label(p.tradeId)}</span>}</li>
            ))}
          </ol>
          <div className="stepacts">
            <button type="button" className="btn pri" disabled={busy}
                    onClick={() => void act({ action: "split", parts: problems })}>
              Split into {problems.length} jobs
            </button>
            <button type="button" className="btn" onClick={() => setMode("split")}>Change the wording</button>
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
              {jobTitle(s.summary, s.detail)}{s.status === "done" ? " (finished)" : ""}
            </button>
          ))}
        </p>
      )}

      <section className={`stepbox t-${mode === "rest" ? step.tab : "you"}`} aria-live="polite">
        {said && <p className="stepsaid">✓ {said}</p>}
        <h3>{heading[mode]}</h3>
        {problem && <p className="err" role="alert">{problem}</p>}

        {!desk.canEdit ? <p className="stepwhy">You can read this but not change it.</p> : <>
        {mode === "place" && (job.conversationId ? (
          <PlaceNeeded conversationId={job.conversationId} hint={job.placeHint}
                       contact={job.tenant ? {
                         id: job.tenant.id, name: job.tenant.name, phone: job.tenant.tel,
                         email: job.reach.by === "email" ? job.reach.to ?? null : null,
                       } : null}
                       onChanged={() => { void reload(); void look(); }} />
        ) : <PickHome busy={busy} onPick={(unitId) => void act({ action: "place", unitId })} />)}

        {mode === "assign" && (
          <Assign job={job} desk={desk} busy={busy} reload={reload}
                  onGo={(b) => void act({ action: "assign", ...b }, tell)}
                  onDone={() => setMode("done")} />
        )}

        {mode === "date" && (
          <SetDate busy={busy} at={job.scheduledFor}
                   onSave={(iso) => void act({ action: "schedule", when: iso }, tell)} />
        )}

        {mode === "ask" && (
          <div className="stepacts">
            <button type="button" className="btn pri" onClick={() => setMode("done")}>Yes, it&rsquo;s fixed</button>
            <button type="button" className="btn" onClick={() => setMode("date")}>No, set a new day</button>
            <button type="button" className="btn" onClick={() => setMode("parts")}>Waiting on a part</button>
          </div>
        )}

        {mode === "parts" && (job.status === "needs_parts" ? (
          <div className="stepacts">
            <button type="button" className="btn pri" onClick={() => setMode("date")}>Yes, set the visit</button>
            <button type="button" className="btn" disabled={busy}
                    onClick={() => void act({ action: "parts", note: "still not in" }, "rest")}>
              Not yet
            </button>
          </div>
        ) : (
          <Sentence busy={busy} label="Which part? (optional)" button="Save"
                    onSave={(note) => void act({ action: "parts", note }, tell)} />
        ))}

        {mode === "done" && (
          <Finish job={job} desk={desk} busy={busy} reload={reload} proof={detail?.after.length ?? job.proof}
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

        {mode === "cancel" && (
          <Sentence busy={busy} label="Why is it not needed?" button="Cancel this repair" min={3}
                    onSave={(note) => void act({ action: "cancel", note }, "rest")} />
        )}

        {mode === "rest" && (
          <div className="stepacts">
            {nextUp && (
              <button type="button" className={step.tab === "you" ? "btn" : "btn pri"}
                      onClick={() => onOpen(nextUp.id)} title={nextUp.title}>
                Go to the next one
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
              Go back
            </button>
          )}
          {!shut && job.who && mode !== "done" && mode !== "ask" && (
            <button type="button" className="linkbtn" onClick={() => setMode("done")}>It&rsquo;s finished</button>
          )}
          {!shut && job.who && mode !== "date" && mode !== "ask" && (
            <button type="button" className="linkbtn" onClick={() => setMode("date")}>
              {job.scheduledFor ? "Change the day" : "Set the day"}
            </button>
          )}
          {!shut && job.who && mode !== "parts" && mode !== "ask" && job.status !== "needs_parts" && (
            <button type="button" className="linkbtn" onClick={() => setMode("parts")}>Waiting on a part</button>
          )}
          {!shut && job.who && mode !== "assign" && (
            <button type="button" className="linkbtn" onClick={() => setMode("assign")}>Send someone else</button>
          )}
          {canTell && mode !== "tenant" && (
            <button type="button" className="linkbtn" onClick={() => { setSaid(null); setMode("tenant"); }}>
              Message {first(job.tenant?.name)}
            </button>
          )}
          {!shut && mode !== "split" && problems.length < 2 && (
            <button type="button" className="linkbtn" onClick={() => setMode("split")}>
              More than one problem?
            </button>
          )}
          {!shut && mode !== "cancel" && (
            <button type="button" className="linkbtn" onClick={() => setMode("cancel")}>Not needed</button>
          )}
          {shut && (
            <button type="button" className="linkbtn" disabled={busy}
                    onClick={() => void act({ action: "reopen" })}>Reopen it</button>
          )}
        </nav>
        </>}
      </section>

      <section className="jpsec">
        <h3>What was reported</h3>
        <p className="jpwords">{words && words !== title ? words : title}</p>
        <p className="jpsmall">
          Reported {when(job.createdAt)}
          {detail?.rmIssue ? ` · Rent Manager issue ${detail.rmIssue}` : ""}
        </p>
        {detail && detail.before.length > 0 && <Shots files={detail.before} />}
        {!shut && desk.canEdit && (
          <AddFiles label="Add a photo of the problem" onFiles={async (files) => {
            const err = await attach(job.id, files, false);
            setProblem(err); await look();
          }} />
        )}
      </section>

      {job.conversationId && (
        <section className="jpsec">
          <h3>Messages with {first(job.tenant?.name)}</h3>
          <Lines lines={detail?.tenantSaid ?? null} them={first(job.tenant?.name)} none="Nothing said by text yet." />
          <Link className="linkbtn" href={`/c/${job.conversationId}`}>Open the whole conversation</Link>
        </section>
      )}

      {job.vendorId && (
        <section className="jpsec">
          <h3>Messages with {who}</h3>
          <Lines lines={detail?.vendorSaid ?? null} them={who} none="Nothing by text yet." />
          {detail?.vendorThread && (
            <Link className="linkbtn" href={`/c/${detail.vendorThread}`}>Open the whole conversation</Link>
          )}
        </section>
      )}

      {detail && (detail.after.length > 0 || detail.waiver) && (
        <section className="jpsec">
          <h3>Finished work</h3>
          {detail.waiver && <p className="jpwords">{detail.waiver}</p>}
          <Shots files={detail.after} />
        </section>
      )}

      <Costs job={job} desk={desk} reload={reload} />

      <section className="jpsec">
        <h3>What has happened</h3>
        {lost && <p className="err">{lost}</p>}
        <ul className="jplog">
          {(detail?.events ?? []).map((e) => (
            <li key={e.id}>
              <span>{e.kind === "tenant_told" ? `Told ${first(job.tenant?.name)}: ${e.body}` : e.body}</span>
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

/* ------------------------------------------------------------- the steps */

function Assign(
  { job, desk, busy, reload, onGo, onDone }: {
    job: DeskRow; desk: Desk; busy: boolean; reload: () => Promise<void>;
    onGo: (b: Record<string, unknown>) => void; onDone: () => void;
  },
) {
  const [tradeId, setTrade] = useState(job.tradeId ?? tradeFromText(job.summary, job.detail) ?? "");
  const offers = offersFor(tradeId || null, job, desk.vendors, desk.jobs)
    .filter((o) => o.vendor.id !== job.vendorId);
  /* The best match is chosen already, so the usual case is one press. */
  const [to, setTo] = useState(offers[0] ? `contact:${offers[0].vendor.id}` : "");
  const [draft, setDraft] = useState(() => vendorDraft(job, job.tenant));
  const [day, setDay] = useState("");
  const [time, setTime] = useState("09:00");

  const [kind, id] = to.split(":");
  const vendor = kind === "contact" ? desk.vendors.find((v) => v.id === id) : undefined;
  const person = vendor?.name ?? desk.staff.find((s) => s.id === id)?.name ?? "";
  const go = (tell: "text" | "told") => onGo({
    toKind: kind, toId: id, tradeId, when: toInstant(day, time), tell, text: draft,
  });

  return (
    <>
      <label className="steplab">Kind of work
        <select value={tradeId} onChange={(e) => {
          const next = e.target.value;
          setTrade(next);
          const best = offersFor(next || null, job, desk.vendors, desk.jobs)[0];
          setTo(best ? `contact:${best.vendor.id}` : "");
        }}>
          <option value="">Not sure</option>
          {desk.trades.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
        </select>
      </label>
      <PersonPick offers={offers} vendors={desk.vendors} staff={desk.staff} trades={desk.trades}
                  tradeId={tradeId} value={to} onChange={setTo} onAdded={reload} />

      {to && (
        <>
          <p className="steplab">Day of the visit <span className="opt">(leave blank if you don&rsquo;t know yet)</span></p>
          <DayTime day={day} time={time} onDay={setDay} onTime={setTime} />
          {vendor?.canText && (
            <label className="steplab">The text to {person}
              <textarea rows={5} value={draft} onChange={(e) => setDraft(e.target.value)} />
              <span className="stepwhy">
                A link to their job page is added at the end. They can give a day, send photos and
                send the invoice from it.
              </span>
            </label>
          )}
          <div className="stepacts">
            {vendor?.canText ? (
              <>
                <button type="button" className="btn pri" disabled={busy} onClick={() => go("text")}>
                  {busy ? "Sending…" : `Text ${person}`}
                </button>
                <button type="button" className="btn" disabled={busy} onClick={() => go("told")}>
                  I already told them
                </button>
              </>
            ) : (
              <button type="button" className="btn pri" disabled={busy} onClick={() => go("told")}>
                {busy ? "Saving…" : `Give it to ${person}`}
              </button>
            )}
          </div>
          {vendor && !vendor.canText && (
            <p className="stepwhy">
              There is no mobile number for {person}, so call them yourself. Add the number
              on <Link href="/people?tab=vendors">the vendor list</Link> and you can text them from here.
            </p>
          )}
          {kind === "staff" && <p className="stepwhy">{person} gets a notification in the app.</p>}
        </>
      )}
      <p className="stepwhy">
        Has someone been already?{" "}
        <button type="button" className="linkbtn" onClick={onDone}>Mark it finished</button>
      </p>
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
          {busy ? "Saving…" : "Save the day"}
        </button>
      </div>
    </>
  );
}

function Finish(
  { job, desk, busy, proof, reload, onPhotos, onDone }: {
    job: DeskRow; desk: Desk; busy: boolean; proof: number; reload: () => Promise<void>;
    onPhotos: (f: File[]) => Promise<void>;
    onDone: (b: Record<string, unknown>) => void;
  },
) {
  const tradeId = job.tradeId ?? tradeFromText(job.summary, job.detail) ?? "";
  const offers = offersFor(tradeId || null, job, desk.vendors, desk.jobs);
  const [to, setTo] = useState(offers[0] ? `contact:${offers[0].vendor.id}` : "");
  const today = dayOf(Date.now());
  const was = visitAt(job);
  const [day, setDay] = useState(was && dayOf(was) < today ? dayOf(was) : today);
  const [how, setHow] = useState("");

  const [kind, id] = to.split(":");
  const name = job.who ?? desk.vendors.find((v) => v.id === id)?.name
    ?? desk.staff.find((s) => s.id === id)?.name ?? null;
  const quick = [
    name ? `${name} told us it is fixed.` : null,
    job.tenant?.name ? `${first(job.tenant.name)} told us it is working.` : null,
    "I saw it working myself.",
  ].filter((x): x is string => Boolean(x));

  return (
    <>
      {!job.who && (
        <>
          <p className="steplab">Who did it?</p>
          <PersonPick offers={offers} vendors={desk.vendors} staff={desk.staff} trades={desk.trades}
                      tradeId={tradeId} value={to} onChange={setTo} onAdded={reload} />
        </>
      )}
      <label className="steplab">What day?
        <input type="date" value={day} max={today} onChange={(e) => setDay(e.target.value)} />
      </label>
      <p className="steplab">How do you know it&rsquo;s fixed?</p>
      <div className="quick">
        {quick.map((s) => (
          <button key={s} type="button" className={`daybtn${how === s ? " on" : ""}`}
                  onClick={() => setHow(s)}>{s}</button>
        ))}
      </div>
      <textarea rows={2} value={how} aria-label="How you know it is fixed"
                placeholder="Or say it in your own words" onChange={(e) => setHow(e.target.value)} />
      <AddFiles label={proof ? `${proof} finished photo${proof === 1 ? "" : "s"} added. Add more` : "Or add a photo of the finished work"}
                onFiles={onPhotos} />
      <div className="stepacts">
        <button type="button" className="btn pri"
                disabled={busy || !day || (how.trim().length < 10 && !proof)}
                onClick={() => onDone({
                  note: how.trim(),
                  // Today is "now"; an earlier day is its afternoon.
                  when: day === today ? null : toInstant(day, "17:00"),
                  ...(!job.who && id ? { toKind: kind, toId: id, tradeId } : {}),
                })}>
          {busy ? "Saving…" : "Mark it finished"}
        </button>
      </div>
    </>
  );
}

function TellTenant(
  { job, onSent, onSkip }: { job: DeskRow; onSent: () => Promise<void>; onSkip: () => void },
) {
  const [text, setText] = useState(() => tenantDraft(job, job.tenant?.name ?? null));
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
        Goes by {job.reach.by === "email" ? `email to ${job.reach.to}` : `text to ${job.tenant?.phone}`}.
        Change anything you like first.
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
  const [units, setUnits] = useState<{ id: string; label: string }[]>([]);
  const [id, setId] = useState("");
  useEffect(() => {
    fetch("/api/units").then((r) => r.json()).then((d) => setUnits(d.units ?? [])).catch(() => {});
  }, []);
  return (
    <>
      <select value={id} aria-label="Home" onChange={(e) => setId(e.target.value)}>
        <option value="">Pick a home…</option>
        {units.map((u) => <option key={u.id} value={u.id}>{u.label}</option>)}
      </select>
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
          <small>{when(m.at)}{m.failed ? " · did not go through" : ""}</small>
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
      <input value={v} placeholder="Add a note to this repair" aria-label="Note"
             onChange={(e) => setV(e.target.value)} />
      <button type="submit" className="btn" disabled={!v.trim()}>Add</button>
    </form>
  );
}

/** What it cost, beside what that kind of work has cost before. Saved on
 *  leaving a box: it is filled in while holding a stack of invoices. */
function Costs({ job, desk, reload }: { job: DeskRow; desk: Desk; reload: () => Promise<void> }) {
  const [cost, setCost] = useState(job.costCents ? String(job.costCents / 100) : "");
  const [ref, setRef] = useState(job.invoiceRef ?? "");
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
      <h3>Cost</h3>
      <div className="jpcost">
        <select value={job.tradeId ?? ""} aria-label="Kind of work" disabled={!desk.canEdit}
                onChange={(e) => void save({ tradeId: e.target.value })}>
          <option value="">Kind of work</option>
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
          Usually about {money(bench.median)} ({money(bench.low)} to {money(bench.high)},
          from {bench.count} before).
        </p>
      )}
    </section>
  );
}

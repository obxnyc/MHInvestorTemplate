"use client";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import {
  claimTotal, fileFrom, filingCost, gaps, holdUntil, judgmentIsOld, nyDay, sayDay,
  STAGES, stepBack, FEES, type Need, type Step,
} from "@/lib/evictions";
import { BLANK, formsFor, money, type CourtForm } from "@/lib/court-forms";
import { toInstant } from "@/components/JobPeople";
import type { CaseRow } from "@/lib/evictions-data";
import type { CaseEvent, CourtNotice } from "@/app/api/evictions/[id]/route";
import EvictionFacts from "@/components/EvictionFacts";

const EFILE = "https://efilenc.tylertech.cloud/OfsEfsp/ui/landing";
const PORTAL = "https://portal-nc.tylertech.cloud/Portal/";
const GUIDE = "https://northcarolina.tylertech.cloud/SRL/SRL";
type Mode = Need | "close" | "appealed" | "returned" | "rest";
type Act = (body: Record<string, unknown>) => Promise<boolean>;

const HEAD: Record<Exclude<Mode, null>, string> = {
  facts: "Case details", approve: "Approve this case for filing", file: "File with the court",
  number: "Enter the case number", court: "Enter the court date", serve: "Deliver the papers to the sheriff",
  served: "Confirm the tenant was served", returned: "Rejected by the clerk",
  result: "What did the magistrate decide?", appeal: "Appeal in District Court", writ: "Request the writ of possession",
  lockout: "Sheriff’s lockout", home: "Home returned", close: "Close this case", appealed: "Tenant appealed", rest: "",
};

const longWhen = (iso: string) => new Date(iso).toLocaleString("en-US", { timeZone: "America/New_York",
  weekday: "long", month: "long", day: "numeric", hour: "numeric", minute: "2-digit" });

/** The open case: one step at the top, then the forms, then the record. */
export default function EvictionPanel({ c, step, owner, reload, onBack }: {
  c: CaseRow; step: Step; owner: boolean; reload: () => Promise<void>; onBack: () => void;
}) {
  const f = c.facts, today = nyDay(Date.now());
  const [mode, setMode] = useState<Mode>(step.need ?? "rest");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  const [past, setPast] = useState<{ events: CaseEvent[]; notices: CourtNotice[]; noticesFailed: boolean } | null>(null);
  const [pastBad, setPastBad] = useState(false);

  const look = useCallback(async () => {
    const res = await fetch(`/api/evictions/${c.id}`, { cache: "no-store" }).catch(() => null);
    const out = await res?.json().catch(() => null);
    if (!res?.ok || !out?.events) { setPastBad(true); return; }
    setPastBad(false); setPast(out);
  }, [c.id]);
  useEffect(() => { void look(); }, [look]);

  /* The box follows the case: a step saved, here or by somebody else, moves it
     on. Typing in the details is not a step and is left alone. */
  useEffect(() => { setMode(step.need ?? "rest"); }, [step.need, c.status]);
  const box = useRef<HTMLElement>(null);
  const next = useRef(step.need);
  next.current = step.need;

  const act: Act = async (body) => {
    setBusy(true); setProblem(null); setSaid(null);
    const res = await fetch(`/api/evictions/${c.id}`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    }).catch(() => null);
    const out = await res?.json().catch(() => null);
    /* The answer is at the top of the box and Save is at the bottom of a long
       form, so the answer is brought to the person either way. */
    const show = () => setTimeout(() => box.current?.scrollIntoView({ block: "start" }), 60);
    if (!res?.ok) {
      setProblem(out?.error ?? "That did not go through. Try again.");
      setBusy(false);
      show();
      return false;
    }
    await Promise.all([reload(), look()]);
    setSaid(`${out.said}.`);
    setMode((m) => (m === "close" || m === "appealed" || m === "facts" || m === "returned" ? next.current ?? "rest" : m));
    setBusy(false);
    show();
    return true;
  };

  const who = f.defendants.map((d) => d.name).filter(Boolean).join(" and ") || "Tenant not named yet";
  const from = f.ground === "ended" ? null : fileFrom(f);
  const list = gaps(f, from && from.safe > today ? from.safe : today);
  const checks = list.filter((g) => g.level === "check");
  const undo = stepBack(c);
  const named = Math.max(1, f.defendants.filter((d) => d.name).length);
  const forms = formsFor(c, judgmentIsOld(c, today));

  return (
    <div className="jobpanel">
      <div className="jphead">
        <button type="button" className="chevron" onClick={onBack} aria-label="Back to the list">‹</button>
        <div className="jpname">
          <h2>{who}</h2>
          <p>{f.premises || "No address yet"}</p>
          {c.caseNumber && <p>Case {c.caseNumber}{f.county ? `, ${f.county} County` : ""}</p>}
        </div>
      </div>

      <ol className="jpstages five" aria-label="Progress">
        {STAGES.map(([label, done]) => (
          <li key={label} className={done.includes(c.status) && c.status !== "closed" ? "ok" : ""}>{label}</li>
        ))}
      </ol>

      <section className={`stepbox t-${step.tab}`} ref={box}>
        {said && <p className="stepsaid" role="status">{said}</p>}
        <h3>{mode === "rest" || mode === null ? step.say
          : mode === step.need && step.tab === "waiting" ? step.say : HEAD[mode]}</h3>
        {problem && <p className="desknote bad" role="alert">{problem}</p>}

        {mode === "facts" && <EvictionFacts c={c} busy={busy} onSave={(facts) => act({ action: "facts", facts })} />}

        {mode === "approve" && (<>
          <Facts rows={[
            ["Tenant", who], ["Home", f.premises], ["Landlord", f.plaintiff.name],
            ["Reason", f.ground === "ended" ? "Lease ended" : "Unpaid rent"],
            ["Amount claimed", `$${money(claimTotal(f)) || "0.00"}`],
            ["Earliest filing date", from ? sayDay(from.safe > today ? from.safe : today) : "Now"],
            ["Court costs", `About $${money(filingCost(f))}: $${money(FEES.filing)} to the court and $${money(FEES.service * named)} to the sheriff`],
          ]} />
          <Checks list={checks.map((g) => g.say)} />
          {owner ? (
            <div className="stepacts">
              <button type="button" className="btn pri" disabled={busy}
                      onClick={() => void act({ action: "approve", seen: c.updatedAt })}>Approve for filing</button>
              <button type="button" className="btn" onClick={() => setMode("facts")}>Edit details</button>
            </div>
          ) : <p className="stepwhy">Only the owner can approve a filing. The case waits here until then.</p>}
          <p className="stepwhy">Approving does not file anything. Any change to the details needs a new approval.</p>
        </>)}

        {mode === "file" && (<>
          {c.returnedWhy && (
            <div className="jptwin"><p><strong>The clerk rejected the last filing.</strong> {c.returnedWhy}</p></div>
          )}
          {step.tab === "waiting" && from && (
            <p className="stepwhy">
              The demand was given {sayDay(f.demandOn)}. Filing before {sayDay(from.safe)} can lose the case.
              The papers below are ready to review.
            </p>
          )}
          <ol className="evsteps">
            <li>Fill in the forms below from the answers listed under each. {f.signer || "The signer"} reads
              and signs them for this case. The court accepts a typed signature: /s/ and the full name.</li>
            <li>Sign in to <a href={EFILE} target="_blank" rel="noreferrer">North Carolina eFile</a> and
              upload them to {f.county} County, Small Claims. The fee is about ${money(FEES.filing)}, plus a card fee. The sheriff is paid separately.</li>
            <li>Record the filing here.</li>
          </ol>
          <p className="stepwhy">
            To file without uploading forms, use the courts’{" "}
            <a href={GUIDE} target="_blank" rel="noreferrer">Guide &amp; File</a> interview and read the answers from the list below.
          </p>
          <Dated label="Date filed" button="Record filing" busy={busy} max={today}
                 extra={{ label: "Envelope number", hint: "On the eFile receipt", key: "envelope" }}
                 onSave={(on, x) => void act({ action: "filed", on, envelope: x })} />
        </>)}

        {mode === "number" && (<>
          <p className="stepwhy" style={{ marginTop: 0 }}>The clerk emails whoever filed when the filing is accepted or rejected.</p>
          <Line label="Accepted: case number" hint="Such as 26CV001234-690" button="Record acceptance" busy={busy}
                onSave={(number) => void act({ action: "number", number })} />
          <div className="stepacts">
            <button type="button" className="btn" onClick={() => setMode("returned")}>The clerk rejected it</button>
          </div>
        </>)}

        {mode === "returned" && (
          <Line label="Reason the clerk gave" hint="" button="Record rejection" busy={busy}
                onSave={(why) => void act({ action: "returned", why })} />
        )}

        {mode === "court" && (
          <CourtDate c={c} busy={busy} onSave={(at, place) => void act({ action: "court", at, place })} />
        )}

        {mode === "serve" && (<>
          <p className="stepwhy" style={{ marginTop: 0 }}>
            Court is {longWhen(c.courtAt!)}. The sheriff must serve the tenant at least two days before.
          </p>
          <p className="steplab">Print and take to the {f.county} County Sheriff’s Office</p>
          <ul className="evlist">
            <li>The issued summons with the complaint: {named === 1 ? "one set for the tenant" : `one set for each of the ${named} tenants`}, and one for the sheriff to return</li>
            <li>{named === 1 ? "A stamped envelope addressed to the tenant" : "A stamped envelope addressed to each tenant"}</li>
            <li>${money(FEES.service * named)}{named > 1 ? `, which is $${money(FEES.service)} for each tenant` : ""}.{" "}
              {f.county === "Pasquotank"
                ? "Certified check or money order to The Pasquotank County Sheriff’s Office, or cash in person. 200 East Colonial Ave, Elizabeth City."
                : "Call the office first to confirm how it can be paid."}</li>
          </ul>
          <Dated label="Date the sheriff received the papers" button="Save" busy={busy} max={today}
                 onSave={(on) => void act({ action: "served", on })} />
        </>)}

        {mode === "served" && <Served c={c} busy={busy} act={act} today={today} named={named} />}

        {mode === "result" && (step.tab === "waiting" ? (<>
          <Facts rows={[["When", longWhen(c.courtAt!)], ["Where", c.courtPlace ?? `${f.county} County`]]} />
          <p className="steplab">Bring to court</p>
          <ul className="evlist">
            <li>{f.signer || "The signer"}, who knows the facts first-hand</li>
            {f.lease === "written" && <li>The signed lease{f.ground === "breach" ? ", with the default clause marked" : ""}</li>}
            {f.demandOn && <li>A copy of the demand of {sayDay(f.demandOn)}, and how it was given</li>}
            <li>The sheriff’s return of service</li>
            <li>The rent ledger, up to date that morning</li>
          </ul>
          {c.servedHow === "posted" && (
            <p className="stepwhy">
              The papers were posted. Unless the tenant comes to court, the magistrate can return the home but not
              award the rent owed. You can ask for the rent claim to be split off and served later.
            </p>
          )}
          {f.ground === "rent" && (
            <p className="stepwhy">
              If the tenant pays all the rent and the court costs before judgment, this case ends. Partial payments can
              also affect it, so check with a lawyer before accepting one.
            </p>
          )}
        </>) : <Result c={c} busy={busy} act={act} today={today} onMoved={() => setMode("court")} />)}

        {mode === "writ" && (<>
          {step.tab === "waiting" ? (
            <p className="stepwhy" style={{ marginTop: 0 }}>
              The tenant has 10 days to appeal. The writ can be requested from {step.due && sayDay(step.due)}.
            </p>
          ) : (<>
            <p className="stepwhy" style={{ marginTop: 0 }}>
              Check with the clerk that no appeal was filed. Then file the writ below. The clerk’s fee was
              ${money(FEES.writ)} and the sheriff’s ${money(FEES.writSheriff)} at the last check; confirm both.
              {judgmentIsOld(c, today) && " The judgment is over 30 days old, so the clerk needs the extra request as well."}
            </p>
            <Dated label="Date requested" button="Record request" busy={busy} max={today}
                   onSave={(on) => void act({ action: "writ", on })} />
          </>)}
        </>)}

        {mode === "appealed" && (
          <Dated label="Date of the appeal" button="Record appeal" busy={busy} max={today}
                 onSave={(on) => void act({ action: "appeal", on })} />
        )}

        {mode === "appeal" && (<>
          <p className="stepwhy" style={{ marginTop: 0 }}>
            The case is heard again in District Court. Have a lawyer handle this part. While it is pending the tenant
            may stay by paying rent to the clerk. If the landlord wins, record when the writ is requested.
          </p>
          <Dated label="Date the writ was requested" button="Record request" busy={busy} max={today}
                 onSave={(on) => void act({ action: "writ", on })} />
        </>)}

        {mode === "lockout" && (<>
          <p className="stepwhy" style={{ marginTop: 0 }}>
            The sheriff sets the time and must be there. Do not change the locks, remove belongings or cut off
            utilities before then.
          </p>
          <LockoutDate c={c} busy={busy} onSave={(at) => void act({ action: "lockout", at })} />
          <Dated label="Date the home was returned" button="Confirm lockout" busy={busy} max={today}
                 onSave={(on) => void act({ action: "possession", on })} />
        </>)}

        {mode === "home" && (<>
          <p className="stepwhy" style={{ marginTop: 0 }}>
            {f.homeOwner === "tenant"
              ? "The tenant owns the home. It cannot be removed or sold like ordinary belongings. After 21 days the landlord may claim a lien. Speak to a lawyer before touching it."
              : "The tenant has 7 days to collect belongings, and must be let in to do so."}
            {holdUntil(c) && today < holdUntil(c)! ? ` That runs until ${sayDay(holdUntil(c)!)}.` : ""}
          </p>
          <div className="stepacts">
            <button type="button" className={step.tab === "you" ? "btn pri" : "btn"} disabled={busy}
                    onClick={() => void act({ action: "close", why: "Home returned to the landlord" })}>Close case</button>
          </div>
        </>)}

        {mode === "close" && <CloseCase filed={Boolean(c.filedOn) && !c.judgmentOn} busy={busy}
                                        onSave={(why) => void act({ action: "close", why })} />}
        {c.status === "closed" && c.closedWhy && <p className="stepwhy">{c.closedWhy}</p>}

        <nav className="stepelse" aria-label="Other steps">
          {mode !== (step.need ?? "rest") && (
            <button type="button" className="linkbtn" onClick={() => { setProblem(null); setMode(step.need ?? "rest"); }}>Back</button>
          )}
          {c.status === "preparing" && mode !== "facts" && mode !== "approve" && (
            <button type="button" className="linkbtn" onClick={() => setMode("facts")}>Edit details</button>
          )}
          {c.status === "preparing" && c.approvedAt && (
            <button type="button" className="linkbtn" disabled={busy} onClick={() => void act({ action: "unapprove" })}>Withdraw approval</button>
          )}
          {c.status === "filed" && c.courtAt && mode !== "court" && (
            <button type="button" className="linkbtn" onClick={() => setMode("court")}>Change court date</button>
          )}
          {c.status === "judgment" && mode !== "appealed" && (
            <button type="button" className="linkbtn" onClick={() => setMode("appealed")}>Tenant appealed</button>
          )}
          {undo && (
            <button type="button" className="linkbtn" disabled={busy} onClick={() => void act({ action: "back" })}>
              {c.status === "closed" ? "Reopen case" : "Undo last step"}
            </button>
          )}
          {c.status !== "closed" && c.status !== "possession" && mode !== "close" && (
            <button type="button" className="linkbtn" onClick={() => setMode("close")}>Close case</button>
          )}
        </nav>
      </section>

      <section className="jpsec">
        <h3>Court forms</h3>
        <p className="jpsmall">The answers come from the case details. Read every line before signing. No lawyer has reviewed them.</p>
        <div className="evforms">{forms.map((x) => <FormRow key={x.id} form={x} />)}</div>
      </section>

      {c.status !== "preparing" && (
        <section className="jpsec">
          <h3>Case details</h3>
          <Facts rows={[
            ["Filed", c.filedOn ? sayDay(c.filedOn) : ""], ["Envelope", c.envelope ?? ""],
            ["Court", c.courtAt ? longWhen(c.courtAt) : ""],
            ["Papers to the sheriff", c.serviceOn ? sayDay(c.serviceOn) : ""],
            ["Served", c.servedOn ? `${sayDay(c.servedOn)}, ${c.servedHow === "posted" ? "posted on the door" : "in person"}` : ""], ["Judgment", c.judgmentOn ? sayDay(c.judgmentOn) : ""],
            ["Amount awarded", c.moneyCents ? `$${money(c.moneyCents)}` : ""],
            ["Writ requested", c.writOn ? sayDay(c.writOn) : ""], ["Home returned", c.possessionOn ? sayDay(c.possessionOn) : ""],
          ]} />
        </section>
      )}

      {past && (past.notices.length > 0 || past.noticesFailed) && (
        <section className="jpsec">
          <h3>Court notices</h3>
          {past.noticesFailed ? <p className="jpsmall">The court’s notices could not be read.</p> : (
            <ul className="jplines">
              {past.notices.map((n) => (
                <li key={n.id}>{[n.status, n.filing].filter(Boolean).join(": ") || "Notice"}
                  {n.url && <> <a className="evcopy" href={n.url} target="_blank" rel="noreferrer">Stamped copy</a></>}
                  <small>{longWhen(n.at)}</small></li>
              ))}
            </ul>
          )}
        </section>
      )}

      <section className="jpsec">
        <h3>History</h3>
        {pastBad && <p className="jpsmall">The history could not be read. Check your connection.</p>}
        <ul className="jplog">
          {past?.events.map((e) => (
            <li key={e.id}>{e.body}<small>{[longWhen(e.at), e.who].filter(Boolean).join(", ")}</small></li>
          ))}
        </ul>
        <Note busy={busy} onSave={(note) => act({ action: "note", note })} />
      </section>
    </div>
  );
}

const Facts = ({ rows }: { rows: [string, string][] }) => (
  <dl className="evfacts">
    {rows.filter(([, v]) => v).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
  </dl>
);

export const Checks = ({ list }: { list: string[] }) => (list.length ? (
  <div className="jptwin evcheck"><p><strong>Check before filing</strong></p>
    <ul className="evlist">{list.map((x) => <li key={x}>{x}</li>)}</ul></div>
) : null);

function FormRow({ form }: { form: CourtForm }) {
  return (
    <div className="evform">
      <div className="evformtop">
        <div><strong>{form.title}</strong><span className="pickwhy">{form.number}. {form.note}</span></div>
        <a className="btn" href={BLANK[form.id]} target="_blank" rel="noreferrer">Official form</a>
      </div>
      <details>
        <summary>Answers for this form</summary>
        <dl className="evfacts">
          {form.answers.map((a) => (
            <div key={a.ask}><dt>{a.ask}</dt><dd className={a.put ? "" : "blank"}>{a.put || "Blank"}</dd></div>
          ))}
        </dl>
      </details>
    </div>
  );
}

function Dated({ label, button, busy, max, extra, onSave }: {
  label: string; button: string; busy: boolean; max: string;
  extra?: { label: string; hint: string; key: string }; onSave: (on: string, extra: string) => void;
}) {
  const [on, setOn] = useState(""), [x, setX] = useState("");
  return (<>
    <label className="steplab">{label}
      <input type="date" value={on} max={max} onChange={(e) => setOn(e.target.value)} />
    </label>
    {extra && (
      <label className="steplab">{extra.label} <span className="opt">{extra.hint}</span>
        <input value={x} inputMode="numeric" onChange={(e) => setX(e.target.value)} />
      </label>
    )}
    <div className="stepacts">
      <button type="button" className="btn pri" disabled={busy || !on} onClick={() => onSave(on, x)}>{button}</button>
    </div>
  </>);
}

function Line({ label, hint, button, busy, onSave }: {
  label: string; hint: string; button: string; busy: boolean; onSave: (v: string) => void;
}) {
  const [v, setV] = useState("");
  return (<>
    <label className="steplab" style={{ marginTop: 0 }}>{label} <span className="opt">{hint}</span>
      <input value={v} onChange={(e) => setV(e.target.value)} />
    </label>
    <div className="stepacts">
      <button type="button" className="btn pri" disabled={busy || !v.trim()} onClick={() => onSave(v)}>{button}</button>
    </div>
  </>);
}

const clock = (iso: string) => new Date(iso).toLocaleTimeString("en-GB",
  { timeZone: "America/New_York", hour: "2-digit", minute: "2-digit" });

/** A day and a time, typed as they are in North Carolina. */
function When({ at, usual, children }: { at: string | null; usual: string; children: (iso: string | null) => ReactNode }) {
  const [day, setDay] = useState(at ? nyDay(at) : "");
  const [time, setTime] = useState(at ? clock(at) : usual);
  return (<>
    <div className="evpair">
      <label className="steplab">Date<input type="date" value={day} onChange={(e) => setDay(e.target.value)} /></label>
      <label className="steplab">Time<input type="time" value={time} onChange={(e) => setTime(e.target.value)} /></label>
    </div>
    {children(day && time ? toInstant(day, time) : null)}
  </>);
}

function CourtDate({ c, busy, onSave }: { c: CaseRow; busy: boolean; onSave: (at: string, place: string) => void }) {
  const [place, setPlace] = useState(c.courtPlace ?? "");
  return (<>
    <p className="stepwhy" style={{ marginTop: 0 }}>
      It is on the issued summons. It can also be looked up by case number under Search Hearings on
      the <a href={PORTAL} target="_blank" rel="noreferrer">courts’ public portal</a>, without a login.
      If neither shows it, call the clerk.
    </p>
    <When at={c.courtAt} usual="">{(iso) => (<>
      <label className="steplab">Courtroom and address <span className="opt">(optional)</span>
        <input value={place} onChange={(e) => setPlace(e.target.value)} />
      </label>
      <div className="stepacts">
        <button type="button" className="btn pri" disabled={busy || !iso} onClick={() => iso && onSave(iso, place)}>Save court date</button>
      </div>
    </>)}</When>
  </>);
}

function LockoutDate({ c, busy, onSave }: { c: CaseRow; busy: boolean; onSave: (at: string) => void }) {
  if (c.lockoutAt) return <Facts rows={[["Lockout", longWhen(c.lockoutAt)]]} />;
  return (<>
    <p className="steplab">When the sheriff calls with a time</p>
    <When at={null} usual="">{(iso) => (
      <div className="stepacts">
        <button type="button" className="btn" disabled={busy || !iso} onClick={() => iso && onSave(iso)}>Save lockout time</button>
      </div>
    )}</When>
  </>);
}

function Result({ c, busy, act, today, onMoved }: {
  c: CaseRow; busy: boolean; act: Act; today: string; onMoved: () => void;
}) {
  const [how, setHow] = useState<"" | "won" | "lost">("");
  const [on, setOn] = useState(nyDay(c.courtAt!));
  const [amount, setAmount] = useState(money(claimTotal(c.facts)));
  if (!how) {
    return (
      <div className="stepacts" style={{ marginTop: 0 }}>
        <button type="button" className="btn pri" onClick={() => setHow("won")}>Judgment for the landlord</button>
        <button type="button" className="btn" onClick={() => setHow("lost")}>Dismissed or tenant won</button>
        <button type="button" className="btn" onClick={onMoved}>Continued to a new date</button>
      </div>
    );
  }
  if (how === "lost") {
    return (<>
      <p className="stepwhy" style={{ marginTop: 0 }}>The landlord has 10 days to appeal to District Court. Speak to a lawyer first if you want to.</p>
      <CloseCase filed={false} first="Dismissed or judgment for the tenant" busy={busy}
                 onSave={(why) => void act({ action: "close", why })} />
    </>);
  }
  return (<>
    <label className="steplab" style={{ marginTop: 0 }}>Date of judgment
      <input type="date" value={on} max={today} onChange={(e) => setOn(e.target.value)} /></label>
    <label className="steplab">Amount awarded <span className="opt">Empty for possession only</span>
      <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} /></label>
    <div className="stepacts">
      <button type="button" className="btn pri" disabled={busy || !on}
              onClick={() => void act({ action: "judgment", on, money: amount })}>Record judgment</button>
      <button type="button" className="btn" onClick={() => setHow("")}>Back</button>
    </div>
  </>);
}

function Served({ c, busy, act, today, named }: {
  c: CaseRow; busy: boolean; act: Act; today: string; named: number;
}) {
  const [on, setOn] = useState(""), [how, setHow] = useState<"" | "person" | "posted">("");
  return (<>
    <p className="stepwhy" style={{ marginTop: 0 }}>
      The papers went to the sheriff on {sayDay(c.serviceOn!)}. The sheriff’s return says when and how
      {named > 1 ? " each tenant was" : " the tenant was"} served. If they could not be served, call the clerk about a new date.
    </p>
    <div className="quick" style={{ marginTop: ".7rem" }}>
      {([["person", "In person"], ["posted", "Posted on the door and mailed"]] as const).map(([v, say]) => (
        <button key={v} type="button" className={`daybtn${how === v ? " on" : ""}`} aria-pressed={how === v} onClick={() => setHow(v)}>{say}</button>
      ))}
    </div>
    {named > 1 && <p className="stepwhy">If any tenant was only posted, choose posted.</p>}
    <label className="steplab">Date served
      <input type="date" value={on} max={today} onChange={(e) => setOn(e.target.value)} /></label>
    <div className="stepacts">
      <button type="button" className="btn pri" disabled={busy || !on || !how}
              onClick={() => void act({ action: "delivered", on, how })}>Record service</button>
    </div>
  </>);
}

const WHYS = ["Tenant paid in full", "Tenant moved out", "Payment plan agreed", "Started by mistake"];
function CloseCase({ filed, first, busy, onSave }: {
  filed: boolean; first?: string; busy: boolean; onSave: (why: string) => void;
}) {
  const [why, setWhy] = useState(first ?? "");
  return (<>
    {filed && (
      <p className="stepwhy" style={{ marginTop: 0 }}>
        The court case stays open until it is dismissed. File the Voluntary Dismissal below, or tell the magistrate at the hearing.
      </p>
    )}
    <div className="quick">
      {[...(first ? [first] : []), ...WHYS].map((w) => (
        <button key={w} type="button" className={`daybtn${why === w ? " on" : ""}`} onClick={() => setWhy(w)}>{w}</button>
      ))}
    </div>
    <label className="steplab">Reason<input value={why} onChange={(e) => setWhy(e.target.value)} /></label>
    <div className="stepacts">
      <button type="button" className="btn pri" disabled={busy || why.trim().length < 3} onClick={() => onSave(why)}>Close case</button>
    </div>
  </>);
}

function Note({ busy, onSave }: { busy: boolean; onSave: (v: string) => Promise<boolean> }) {
  const [v, setV] = useState("");
  return (
    <form className="jpnote" onSubmit={async (e) => {
      e.preventDefault();
      if (v.trim() && await onSave(v)) setV("");
    }}>
      <input value={v} aria-label="Add a note" placeholder="Add a note" onChange={(e) => setV(e.target.value)} />
      <button className="btn" disabled={busy || !v.trim()}>Add note</button>
    </form>
  );
}

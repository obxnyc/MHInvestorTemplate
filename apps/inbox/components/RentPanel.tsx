"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  DEMAND_METHODS, addDays, demandWording, dollars, fileFrom, first, shortDay, splitEvenly,
} from "@/lib/collections";
import { reasonWords } from "@/lib/returns";
import { prettyPhone } from "@/lib/format";
import type { RentDesk, RentRow } from "@/app/api/collections/route";
import { change } from "@/components/CollectionsDesk";
import ReturnCard from "@/components/ReturnCard";

type Item = { at: string; kind: string; body: string; who: string | null };
type Mode = "rest" | "demand" | "plan" | "text" | "end";
type Pay = { amount: string; dueOn: string };

const when = (at: string) => new Date(at).toLocaleString("en-US", {
  timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit",
});
const plain = (c: number) => (c / 100).toFixed(2);

/** One tenant, opened. The box at the top holds the one next step. */
export default function RentPanel(
  { t, desk, reload, onBack, next, onOpen }: {
    t: RentRow; desk: RentDesk; reload: () => Promise<void>; onBack: () => void;
    next: { id: number; name: string } | null; onOpen: (id: number) => void;
  },
) {
  const [story, setStory] = useState<{ items: Item[]; thread: string | null } | null>(null);
  const [lost, setLost] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>("rest");
  const [said, setSaid] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");

  const look = useCallback(async () => {
    const res = await fetch(`/api/collections?id=${t.rmTenantId}`, { cache: "no-store" }).catch(() => null);
    const out = await res?.json().catch(() => null);
    if (!res?.ok || !out?.items) { setLost(out?.error ?? "The history could not be read."); return; }
    setLost(null); setStory(out);
  }, [t.rmTenantId]);
  useEffect(() => { void look(); }, [look]);

  async function act(body: Record<string, unknown>): Promise<boolean> {
    setBusy(true); setProblem(null); setSaid(null);
    const r = await change({ id: t.rmTenantId, ...body });
    if (r.ok) { await Promise.all([reload(), look()]); setMode("rest"); setSaid(r.said); } else setProblem(r.said);
    setBusy(false);
    return r.ok;
  }
  const go = (m: Mode) => { setProblem(null); setSaid(null); setMode(m); };
  const their = first(t.name);
  /* What the step above already has a button for, so it is not offered twice. */
  const offers = {
    plan: ["plan", "demand", "file", "call"].includes(t.step.act),
    demand: t.step.act === "demand" || (t.step.act === "call" && !t.demand),
  };
  const heading = { rest: t.step.say, demand: `${desk.policy.demandDays}-day demand for rent`, plan: "Payment plan", text: `Text ${their}`, end: "End the payment plan" }[mode];

  return (
    <article className="jobpanel">
      <header className="jphead">
        <button type="button" className="chevron" onClick={onBack} aria-label="Back to the list">&lsaquo;</button>
        <div className="jpname">
          <h2>{t.name}</h2>
          <p>{t.place ?? "No address on file"}{t.phone && <> · <a href={`tel:${t.phone}`}>{prettyPhone(t.phone)}</a></>}</p>
        </div>
      </header>

      <dl className="rentsums">
        <div><dt>Balance</dt><dd>{dollars(t.balanceCents)}</dd></div>
        <div><dt>Past due</dt><dd>{dollars(t.lateCents)}</dd></div>
        <div><dt>Coming due</dt><dd>{dollars(t.upcomingCents)}</dd></div>
      </dl>

      <section className={`stepbox t-${mode === "rest" ? (t.step.tab === "paid" ? "done" : t.step.tab) : "you"}`} aria-live="polite">
        {said && <p className="stepsaid" role="status">✓ {said}</p>}
        <h3>{heading}{(mode === "demand" || mode === "plan") && <span className="unsaved">Not saved yet</span>}</h3>
        {problem && <p className="err" role="alert">{problem}</p>}
        {!desk.canEdit ? <p className="stepwhy">You have view-only access.</p> : <>
          {mode === "rest" && t.step.act === "returned" && t.returned.filter((r) => !r.settled && r.books === "standing").map((r) => (
            <ReturnCard key={r.txn} r={r} desk={desk} busy={busy} act={act} />
          ))}
          {mode === "rest" && t.step.act === "plan" && t.offer && (
            <>
              <p className="stepwhy">They wrote: &ldquo;{t.offer.from}&rdquo;</p>
              <div className="stepacts">
                <button type="button" className="btn pri" disabled={busy} onClick={() => void act({
                  action: "plan", payments: [{ amount: plain(t.offer!.cents), dueOn: t.offer!.dueOn }], messageId: t.offer!.messageId,
                })}>Record {dollars(t.offer.cents)} on {shortDay(t.offer.dueOn)}</button>
                <button type="button" className="btn" onClick={() => go("plan")}>Something else was agreed</button>
              </div>
            </>
          )}
          {mode === "rest" && t.step.act === "demand" && (
            <div className="stepacts">
              <button type="button" className="btn pri" onClick={() => go("demand")}>Prepare the demand</button>
              <button type="button" className="btn" onClick={() => go("plan")}>Set up a payment plan</button>
            </div>
          )}
          {mode === "rest" && t.step.act === "file" && t.demand && (
            <>
              <p className="stepwhy">The demand was given {shortDay(t.demand.servedOn)} and its {desk.policy.demandDays} days have run.{t.plan?.state === "on_track" ? "" : " Taking a payment now can affect the case."}</p>
              <div className="stepacts"><button type="button" className="btn" onClick={() => go("plan")}>Set up a payment plan</button></div>
            </>
          )}
          {mode === "rest" && t.step.act === "call" && (
            <div className="stepacts">
              {t.phone && <a className="btn pri" href={`tel:${t.phone}`}>Call {their}</a>}
              <button type="button" className="btn" onClick={() => go("plan")}>Set a new plan</button>
              {!t.demand && t.lateSince && <button type="button" className="btn" onClick={() => go("demand")}>Prepare the demand</button>}
            </div>
          )}
          {mode === "demand" && <DemandForm t={t} desk={desk} busy={busy} onSave={(b) => void act({ action: "demand", ...b })} />}
          {mode === "plan" && <PlanForm t={t} today={desk.today} busy={busy} onSave={(b) => void act({ action: "plan", ...b })} />}
          {mode === "text" && <TextForm why={!desk.settings.sending ? "Rent texts are switched off, so nothing can be sent yet." : t.quiet ? `This tenant cannot be texted: ${t.quiet.toLowerCase()}.` : null}
                                        busy={busy} onSend={(body) => void act({ action: "text", body })} />}
          {mode === "end" && (
            <div className="stepacts"><button type="button" className="btn pri" disabled={busy} onClick={() => void act({ action: "end-plan" })}>End the plan</button></div>
          )}
          {mode === "rest" && next && t.step.tab !== "you" && (
            <div className="stepacts"><button type="button" className="btn pri" onClick={() => onOpen(next.id)}>Next: {next.name}</button></div>
          )}
          <nav className="stepelse" aria-label="Other things you can do">
            {mode !== "rest" && <button type="button" className="linkbtn" onClick={() => go("rest")}>Back</button>}
            {mode === "rest" && <>
              {t.balanceCents >= 100 && !offers.plan && <button type="button" className="linkbtn" onClick={() => go("plan")}>{t.plan ? "Change the payment plan" : "Set up a payment plan"}</button>}
              {t.plan && t.plan.state !== "done" && <button type="button" className="linkbtn" onClick={() => go("end")}>End the plan</button>}
              {t.lateSince && !t.evictionOpen && !offers.demand && <button type="button" className="linkbtn" onClick={() => go("demand")}>{t.demand ? "Give another demand" : "Prepare the demand"}</button>}
              <button type="button" className="linkbtn" onClick={() => go("text")}>Text {their}</button>
              <button type="button" className="linkbtn" disabled={busy} onClick={() => void act({ action: "texts", off: !t.held })}>
                {t.held ? "Turn rent texts on" : "Turn rent texts off"}
              </button>
            </>}
          </nav>
        </>}
      </section>

      {t.plan && (
        <section className="jpsec">
          <h3>{t.planSize > 1 ? "Payment plan" : "Agreed payment"}</h3>
          <ul className="planlist">
            {t.plan.items.map((i) => (
              <li key={i.id} className={i.state}>
                <span>{shortDay(i.dueOn)}</span><b>{dollars(i.amountCents)}</b>
                <span>{i.state === "kept" ? "Paid" : i.state === "missed" ? "Missed" : "Due"}
                  {i.state !== "kept" && i.paidCents > 0 ? `, ${dollars(i.paidCents)} received` : ""}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {t.demand && (
        <section className="jpsec">
          <h3>Demand for rent</h3>
          <p className="jpwords">{dollars(t.demand.amountCents)}. {DEMAND_METHODS[t.demand.method]} on {shortDay(t.demand.servedOn)}{t.demand.by ? ` by ${t.demand.by}` : ""}.
            An eviction can be filed from {shortDay(fileFrom(t.demand.servedOn, desk.policy))}.</p>
          <details><summary>Read the demand</summary><p className="jpwords">{t.demand.body}</p></details>
          {desk.canEdit && <button type="button" className="linkbtn" disabled={busy} onClick={() => void act({ action: "void-demand" })}>This was recorded by mistake</button>}
        </section>
      )}

      {t.returned.length > 0 && (
        <section className="jpsec">
          <h3>Returned payments</h3>
          <ul className="jplines">
            {t.returned.map((r) => (
              <li key={r.txn}>{dollars(r.cents)} paid {shortDay(r.paidOn)}. {reasonWords(r.code, r.reason)}.
                <small>{r.settled ? `Dealt with: ${r.settled}` : r.reversedOn
                  ? `Reversed in Rent Manager ${shortDay(r.reversedOn)}${r.feeCents ? ` with a ${dollars(r.feeCents)} fee` : ". No NSF fee found"}`
                  : r.books === "standing" ? "Still shows as paid in Rent Manager" : r.booksWhy ?? "Not checked yet"}</small></li>
            ))}
          </ul>
        </section>
      )}

      {t.charges.length > 0 && (
        <section className="jpsec">
          <h3>Unpaid charges</h3>
          <ul className="jplines">
            {[...t.charges].sort((a, b) => (a.due ?? "").localeCompare(b.due ?? "")).map((c, i) => (
              <li key={i}>{dollars(c.cents)}<small>{c.due ? `Due ${shortDay(c.due)}` : "No date in Rent Manager"}</small></li>
            ))}
          </ul>
        </section>
      )}

      <section className="jpsec">
        <h3>History</h3>
        {desk.canEdit && (
          <form className="jpnote" onSubmit={async (e) => { e.preventDefault(); if (await act({ action: "note", body: note })) setNote(""); }}>
            <input value={note} placeholder="Add a note, such as what was said on a call" aria-label="Note" onChange={(e) => setNote(e.target.value)} />
            <button className="btn" disabled={busy || !note.trim()}>Save note</button>
          </form>
        )}
        {story?.thread && <Link className="linkbtn" href={`/c/${story.thread}`}>Open the conversation</Link>}
        {lost ? <p className="err">{lost}</p> : !story ? <p className="jpsmall">Loading…</p> : story.items.length ? (
          <ul className="jplog">
            {story.items.map((i, n) => (
              <li key={n}><small>{when(i.at)} · {i.kind === "heard" ? their : i.who ?? "Automatic"}</small>{i.body}</li>
            ))}
          </ul>
        ) : <p className="jpsmall">No texts, calls or notes yet.</p>}
      </section>
    </article>
  );
}

function DemandForm({ t, desk, busy, onSave }: { t: RentRow; desk: RentDesk; busy: boolean; onSave: (b: Record<string, unknown>) => void }) {
  const [amount, setAmount] = useState(plain(t.lateCents));
  const [on, setOn] = useState(desk.today);
  const [method, setMethod] = useState("hand");
  const [typed, setTyped] = useState<string | null>(null);
  const cents = Math.round(Number(amount.replace(/[$,]/g, "")) * 100);
  const body = typed ?? demandWording({ name: t.name, place: t.place, amountCents: cents || 0, on: on || desk.today }, desk.policy);
  const print = () => {
    const w = window.open("", "_blank");
    if (!w) return;
    w.document.title = `Demand for rent - ${t.name}`;
    const pre = w.document.createElement("pre");
    pre.style.cssText = "font:12pt/1.6 Georgia,serif;white-space:pre-wrap;margin:1in";
    pre.textContent = body;
    w.document.body.append(pre);
    w.print();
  };
  return (
    <>
      <p className="stepwhy">Print it and give it to the tenant, then record the day here. The {desk.policy.demandDays} days count from that day.</p>
      <label className="steplab">Rent owed <span className="opt">(rent only, no fees)</span>
        <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
      </label>
      <label className="steplab">Wording
        <textarea rows={12} value={body} onChange={(e) => setTyped(e.target.value)} />
      </label>
      <div className="stepacts"><button type="button" className="btn" onClick={print}>Print</button></div>
      <label className="steplab">Day it was given
        <input type="date" value={on} max={desk.today} onChange={(e) => setOn(e.target.value)} />
      </label>
      <label className="steplab">How it was given
        <select value={method} onChange={(e) => setMethod(e.target.value)}>
          {Object.entries(DEMAND_METHODS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </label>
      <div className="stepacts">
        <button type="button" className="btn pri" disabled={busy || !(cents > 0) || !on}
                onClick={() => onSave({ servedOn: on, method, amount, body })}>Record that it was given</button>
      </div>
    </>
  );
}

const EVERY: [string, number][] = [["Every week", 7], ["Every two weeks", 14], ["Every four weeks", 28]];

function PlanForm({ t, today, busy, onSave }: { t: RentRow; today: string; busy: boolean; onSave: (b: Record<string, unknown>) => void }) {
  const [count, setCount] = useState(1);
  const [every, setEvery] = useState(14);
  const [start, setStart] = useState(addDays(today, 7));
  const build = (n: number, d: number, from: string): Pay[] =>
    splitEvenly(t.balanceCents, n, from, d).map((p) => ({ amount: plain(p.amountCents), dueOn: p.dueOn }));
  const [pays, setPays] = useState<Pay[]>(() => build(1, 14, addDays(today, 7)));
  const [note, setNote] = useState("");
  const again = (n: number, d: number, from: string) => { setCount(n); setEvery(d); setStart(from); if (from) setPays(build(n, d, from)); };
  const total = pays.reduce((s, p) => s + (Math.round(Number(p.amount.replace(/[$,]/g, "")) * 100) || 0), 0);
  const edit = (i: number, p: Partial<Pay>) => setPays(pays.map((x, n) => (n === i ? { ...x, ...p } : x)));
  return (
    <>
      <div className="planask">
        <label className="steplab">Payments
          <select value={count} onChange={(e) => again(Number(e.target.value), every, start)}>
            {[1, 2, 3, 4, 5, 6, 8, 10, 12].map((n) => <option key={n} value={n}>{n === 1 ? "One payment" : `${n} payments`}</option>)}
          </select>
        </label>
        {count > 1 && <label className="steplab">How often
          <select value={every} onChange={(e) => again(count, Number(e.target.value), start)}>
            {EVERY.map(([l, n]) => <option key={n} value={n}>{l}</option>)}
          </select>
        </label>}
        {count > 1 && <label className="steplab">First payment
          <input type="date" value={start} min={today} onChange={(e) => again(count, every, e.target.value)} />
        </label>}
      </div>
      <ol className="planedit">
        {pays.map((p, i) => (
          <li key={i}>
            <input inputMode="decimal" value={p.amount} aria-label={`Payment ${i + 1} amount`} onChange={(e) => edit(i, { amount: e.target.value })} />
            <input type="date" value={p.dueOn} min={today} aria-label={`Payment ${i + 1} date`} onChange={(e) => edit(i, { dueOn: e.target.value })} />
          </li>
        ))}
      </ol>
      <p className="stepwhy">
        Total {dollars(total)} of {dollars(t.balanceCents)} owed.
        {total < t.balanceCents ? ` ${dollars(t.balanceCents - total)} is not covered.` : ""} New rent is due as usual on top of this.
      </p>
      <label className="steplab">Note <span className="opt">(optional)</span>
        <input value={note} onChange={(e) => setNote(e.target.value)} />
      </label>
      <div className="stepacts">
        <button type="button" className="btn pri" disabled={busy || !total} onClick={() => onSave({ payments: pays, note })}>
          {count > 1 ? "Save payment plan" : "Save agreed payment"}
        </button>
      </div>
    </>
  );
}

function TextForm({ why, busy, onSend }: { why: string | null; busy: boolean; onSend: (body: string) => void }) {
  const [body, setBody] = useState("");
  return why ? <p className="stepwhy">{why}</p> : (
    <>
      <label className="steplab">Message<textarea rows={4} value={body} onChange={(e) => setBody(e.target.value)} /></label>
      <div className="stepacts"><button type="button" className="btn pri" disabled={busy || !body.trim()} onClick={() => onSend(body)}>Send text</button></div>
    </>
  );
}

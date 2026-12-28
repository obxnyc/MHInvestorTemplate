"use client";
import { useCallback, useEffect, useState } from "react";
import { DEFAULT_WORDING, REMINDERS, REMINDER_LABEL, fill, type Reminder } from "@/lib/collections";
import type { RentDesk } from "@/app/api/collections/route";
import { change } from "@/components/CollectionsDesk";

type Drafts = {
  drafts: { key: string; rmTenantId: number; name: string; kind: Reminder; body: string }[];
  skipped: { rmTenantId: number; name: string; kind: Reminder; why: string }[];
};
const HOURS = [8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18];
const clock = (h: number) => `${h % 12 || 12}${h < 12 ? "am" : "pm"}`;

/** What goes out today, the words, and the switch. */
export default function RentTexts({ desk, reload, onBack }: { desk: RentDesk; reload: () => Promise<void>; onBack: () => void }) {
  const [day, setDay] = useState<Drafts | null>(null);
  const [lost, setLost] = useState<string | null>(null);
  const [off, setOff] = useState<Set<string>>(new Set());
  const [said, setSaid] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const s = desk.settings;
  const look = useCallback(async () => {
    const res = await fetch("/api/collections?drafts=1", { cache: "no-store" }).catch(() => null);
    const out = await res?.json().catch(() => null);
    if (!res?.ok || !out?.drafts) { setLost(out?.error ?? "Today's texts could not be read."); return; }
    setLost(null); setDay(out);
  }, []);
  useEffect(() => { void look(); }, [look]);
  const act = async (body: Record<string, unknown>) => {
    setBusy(true); setSaid(null); setProblem(null);
    const r = await change(body);
    if (r.ok) { await Promise.all([reload(), look()]); setSaid(r.said); } else setProblem(r.said);
    setBusy(false);
    return r.ok;
  };
  const going = (day?.drafts ?? []).filter((d) => !off.has(d.key));

  return (
    <article className="jobpanel">
      <header className="jphead">
        <button type="button" className="chevron" onClick={onBack} aria-label="Back to the list">&lsaquo;</button>
        <div className="jpname"><h2>Rent texts</h2><p>{s.sending ? (s.autoSend ? `Sent automatically at ${clock(s.sendHour)}` : "Sent when you press Send") : "Switched off"}</p></div>
      </header>
      {said && <p className="stepsaid" role="status">✓ {said}</p>}
      {problem && <p className="err" role="alert">{problem}</p>}

      <section className={`stepbox t-${going.length && s.sending ? "you" : "waiting"}`}>
        <h3>Today</h3>
        {lost ? <p className="err">{lost}</p> : !day ? <p className="stepwhy">Loading…</p> : <>
          {!s.sending && <p className="stepwhy">Rent texts are switched off. {day.drafts.length ? "These are the texts that would go today." : "Nobody would get a text today."}</p>}
          {s.sending && !day.drafts.length && <p className="stepwhy">No texts are due today.</p>}
          <ul className="textlist">
            {day.drafts.map((d) => (
              <li key={d.key}>
                <label>
                  <input type="checkbox" checked={!off.has(d.key)} disabled={!s.sending}
                         onChange={() => setOff((o) => { const n = new Set(o); if (!n.delete(d.key)) n.add(d.key); return n; })} />
                  <span><b>{d.name}</b><small>{REMINDER_LABEL[d.kind]}</small>{d.body}</span>
                </label>
              </li>
            ))}
          </ul>
          {s.sending && desk.canEdit && going.length > 0 && (
            <div className="stepacts"><button type="button" className="btn pri" disabled={busy}
                    onClick={() => void act({ action: "send-reminders", keys: going.map((d) => d.key) })}>Send {going.length} {going.length === 1 ? "text" : "texts"}</button></div>
          )}
          {day.skipped.length > 0 && (
            <details><summary>{day.skipped.length} left out</summary>
              <ul className="jplines">{day.skipped.map((x) => <li key={`${x.rmTenantId}${x.kind}`}>{x.name}<small>{x.why}</small></li>)}</ul></details>
          )}
        </>}
      </section>
      {desk.noPhone > 0 && <p className="jpsmall">{desk.noPhone} current {desk.noPhone === 1 ? "tenant has" : "tenants have"} no mobile number on file, so they get no texts.</p>}

      <section className="jpsec">
        <h3>What each text says</h3>
        {REMINDERS.map((k) => <Words key={k} k={k} desk={desk} busy={busy} act={act} />)}
      </section>

      <section className="jpsec">
        <h3>Sending</h3>
        <div className="retmodes">
          {([["off", "Off", "No rent text is sent."], ["press", "I press Send", "The day's texts wait here for you."],
            ["auto", "Automatic", "The day's texts go at the time below. People who paid, opted out or are on a plan are left out."]] as const).map(([id, label, says]) => (
            <label key={id}>
              <input type="radio" name="sending" disabled={!desk.isAdmin || busy}
                     checked={(s.sending ? (s.autoSend ? "auto" : "press") : "off") === id}
                     onChange={() => void act({ action: "settings", sending: id !== "off", autoSend: id === "auto" })} />
              <span><b>{label}</b><small>{says}</small></span>
            </label>
          ))}
        </div>
        <label className="steplab">Time of day
          <select value={s.sendHour} disabled={!desk.isAdmin || busy} onChange={(e) => void act({ action: "settings", sendHour: Number(e.target.value) })}>
            {HOURS.map((h) => <option key={h} value={h}>{clock(h)}</option>)}
          </select>
        </label>
        {!desk.isAdmin && <p className="jpsmall">Only an admin can change these.</p>}
      </section>
    </article>
  );
}

function Words({ k, desk, busy, act }: { k: Reminder; desk: RentDesk; busy: boolean; act: (b: Record<string, unknown>) => Promise<boolean> }) {
  const now = desk.settings.wording[k] || DEFAULT_WORDING[k];
  const [text, setText] = useState<string | null>(null);
  const on = desk.settings.enabled.includes(k);
  return (
    <div className="wordrow">
      <label className="wordtick">
        <input type="checkbox" checked={on} disabled={!desk.isAdmin || busy} onChange={() => void act({
          action: "settings", enabled: on ? desk.settings.enabled.filter((x) => x !== k) : [...desk.settings.enabled, k],
        })} /> <b>{REMINDER_LABEL[k]}</b>
      </label>
      {text === null ? <>
        <p className="jpwords">{fill(now, "Dana Whitlock", 125000, desk.today)}</p>
        {desk.isAdmin && <button type="button" className="linkbtn" onClick={() => setText(now)}>Edit wording</button>}
      </> : <>
        <textarea className="wrongbox" rows={5} value={text} aria-label={REMINDER_LABEL[k]} onChange={(e) => setText(e.target.value)} />
        <p className="jpsmall">{"{first}, {amount} and {date} are filled in for each tenant."}</p>
        <div className="stepacts">
          <button type="button" className="btn pri" disabled={busy} onClick={async () => { if (await act({ action: "settings", wording: { [k]: text } })) setText(null); }}>Save wording</button>
          <button type="button" className="btn" onClick={() => setText(null)}>Cancel</button>
        </div>
      </>}
    </div>
  );
}

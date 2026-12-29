"use client";
import { useState } from "react";
import { clock, longDay, windowSaid, type Window } from "@/lib/visit-talk";

export default function ChooseWindow(
  { token, place, windows, chosen }: { token: string; place: string; windows: Window[]; chosen: string | null },
) {
  const [pick, setPick] = useState<Window | null>(null);
  const [done, setDone] = useState(chosen);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send() {
    if (!pick) return;
    setBusy(true); setError(null);
    const res = await fetch(`/api/visit/${token}`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ from: pick.from }),
    }).catch(() => null);
    const out = await res?.json().catch(() => ({})) ?? {};
    setBusy(false);
    if (!res?.ok) { setError(out.error ?? "That did not send. Please try again."); return; }
    setDone(windowSaid(pick.from, pick.to)); setPick(null);
  }

  if (done) {
    return (
      <>
        <h1>Thank you</h1>
        <p className="lede">You asked for <b>{done}</b> at {place}.</p>
        <p>This is not confirmed yet. We will text you as soon as it is.</p>
        <button type="button" className="linkbtn" onClick={() => setDone(null)}>Choose a different time</button>
      </>
    );
  }
  const days = [...new Set(windows.map((w) => longDay(w.from)))];
  return (
    <>
      <h1>Choose a time</h1>
      <p className="lede">For your repair at {place}. We will arrive within the window you choose.</p>
      {days.map((d) => (
        <fieldset key={d} className="visitday">
          <legend>{d}</legend>
          {windows.filter((w) => longDay(w.from) === d).map((w) => (
            <button key={w.from} type="button" aria-pressed={pick?.from === w.from}
                    className={`btn${pick?.from === w.from ? " pri" : ""}`} onClick={() => setPick(w)}>
              {clock(w.from)} to {clock(w.to)}
            </button>
          ))}
        </fieldset>
      ))}
      {error && <p className="err" role="alert">{error}</p>}
      <div className="visitsend">
        <button type="button" className="btn pri" disabled={!pick || busy} onClick={() => void send()}>
          {busy ? "Sending…" : pick ? `Request ${windowSaid(pick.from, pick.to)}` : "Choose a window above"}
        </button>
      </div>
    </>
  );
}

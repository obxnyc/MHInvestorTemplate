"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import ChooseWindow from "@/components/ChooseWindow";
import type { Window } from "@/lib/visit-talk";

/** What the tenant sees first. `ask` has a visit to answer about; the rest have
 *  none, because it was cancelled. */
export type VisitView = "ask" | "yes" | "why" | "gone" | "other" | "window";

/**
 * A visit, answered with a thumb.
 *
 * One question on a screen, in short words. Cancelling takes a second press,
 * which is also the reason for it, so a wrong first tap changes nothing and
 * says so. Nothing is answered by opening the page.
 */
export default function VisitAnswer(
  { token, start, visit, when, who, place, windows, chosen, office }: {
    token: string; start: VisitView; visit: string | null; when: string | null; who: string; place: string;
    windows: Window[]; chosen: string | null; office: { tel: string; said: string } | null;
  },
) {
  const router = useRouter();
  const [view, setView] = useState<VisitView>(start);
  /** Still on the schedule until a reason is pressed. */
  const [on, setOn] = useState(Boolean(visit));
  const [sure, setSure] = useState(start === "yes");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  /* A double tap lands its second half on whatever the next screen put under
     the thumb, and there it would cancel the visit. */
  const drawn = useRef(0);
  useEffect(() => { drawn.current = Date.now(); }, [view]);

  async function send(answer: "yes" | "gone" | "window" | "other") {
    if (Date.now() - drawn.current < 700) return;
    setBusy(answer); setError(null);
    const res = await fetch(`/api/visit/${token}`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ answer, visit: on ? visit : null }),
    }).catch(() => null);
    const out = await res?.json().catch(() => ({})) ?? {};
    setBusy(null);
    if (!res?.ok) {
      setError(out.error ?? "That did not send. Please try again.");
      if (res?.status === 409) router.refresh();
      return;
    }
    if (answer === "yes") setSure(true); else setOn(false);
    setView(answer);
    window.scrollTo(0, 0);
  }
  const big = (answer: "yes" | "gone" | "window" | "other", label: string, cls = "") => (
    <button type="button" className={`btn visitbig ${cls}`} disabled={busy !== null} onClick={() => void send(answer)}>
      {busy === answer ? "Sending…" : label}
    </button>
  );
  const help = office && (
    <p className="visithelp">Need help? Call us: <a href={`tel:${office.tel}`}>{office.said}</a></p>
  );
  const wrong = error && <p className="err" role="alert">{error}</p>;

  if (view === "window") {
    return (
      <>
        {!chosen && <p className="visitdone">✓ Your old visit is cancelled.</p>}
        <ChooseWindow token={token} place={place} windows={windows} chosen={chosen} />
        {help}
      </>
    );
  }
  if (view === "yes") {
    return (
      <>
        <p className="visitdone">✓ You are all set</p>
        <h1>{who} will come {when}</h1>
        <p className="lede">{place}. Please have someone home. You can close this page.</p>
        <button type="button" className="linkbtn" onClick={() => setView("why")}>I need to cancel or change the time</button>
        {help}
      </>
    );
  }
  if (view === "gone" || view === "other") {
    return (
      <>
        <p className="visitdone">✓ Your visit is cancelled</p>
        <h1>{view === "gone" ? "Thank you for telling us" : "We will contact you"}</h1>
        <p className="lede">{view === "gone" ? "Nobody will come. We will close your request."
          : "Nobody will come yet. Our office will call or text you."}</p>
        {wrong}
        {big("window", "I still need the repair")}
        {help}
      </>
    );
  }
  if (view === "why") {
    return (
      <>
        <h1>{on ? "Why do you want to cancel?" : "Why did you cancel?"}</h1>
        {on && <p className="lede">Your visit is <b>not cancelled yet</b>. Tap one to cancel it.</p>}
        {wrong}
        {big("gone", "The problem is fixed")}
        {big("window", "I need another time")}
        {big("other", "Something else")}
        {on && <button type="button" className="btn visitbig pri" disabled={busy !== null}
                       onClick={() => { setError(null); setView(sure ? "yes" : "ask"); }}>Go back, keep my visit</button>}
        {help}
      </>
    );
  }
  return (
    <>
      <h1>Can we come {when}?</h1>
      <p className="lede">{who} will come to {place} for your repair.</p>
      {wrong}
      {big("yes", "Yes, come at this time", "pri")}
      <button type="button" className="btn visitbig" disabled={busy !== null}
              onClick={() => { setError(null); setView("why"); }}>Cancel or change the time</button>
      {help}
    </>
  );
}

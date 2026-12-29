"use client";
import { useState } from "react";
import { visitSaid } from "@/lib/visit-talk";
import { DayTime, toInstant } from "@/components/JobPeople";

/**
 * What came of calling the tenant: one press, by whoever made the call.
 *
 * The same buttons for the person going and for the office, so a visit is
 * confirmed the same way whoever picks up the phone.
 */
export default function TenantCall(
  { name, tel, phone, from, to, busy, onSave }: {
    name: string; tel: string | null; phone: string | null;
    /** The visit on the schedule, or null when a new time is still wanted. */
    from: string | null; to: string | null; busy: boolean;
    onSave: (b: { result: string; seen: string | null; when?: string }) => void;
  },
) {
  const [ask, setAsk] = useState<"time" | "cancel" | null>(null);
  const [day, setDay] = useState("");
  const [time, setTime] = useState("09:00");
  const when = toInstant(day, time);
  const save = (result: string, at?: string) => onSave({ result, seen: from, ...(at ? { when: at } : {}) });
  const back = <button type="button" className="btn" disabled={busy} onClick={() => setAsk(null)}>Go back</button>;

  if (ask === "time") {
    return (
      <div className="tcall">
        <p className="steplab">What time did you agree with {name}?</p>
        <DayTime day={day} time={time} onDay={setDay} onTime={setTime} />
        <div className="tcallacts">
          <button type="button" className="btn pri" disabled={busy || !when} onClick={() => save("time", when!)}>
            {busy ? "Saving…" : when ? `Save ${visitSaid(when)}` : "Select a day"}
          </button>
          {back}
        </div>
      </div>
    );
  }
  if (ask === "cancel") {
    return (
      <div className="tcall">
        <p className="steplab">Is the problem fixed?</p>
        <div className="tcallacts">
          <button type="button" className="btn" disabled={busy} onClick={() => save("gone")}>Yes, it is fixed. Cancel the visit</button>
          <button type="button" className="btn" disabled={busy} onClick={() => save("other")}>No, but they want to cancel</button>
          {back}
        </div>
      </div>
    );
  }
  return (
    <div className="tcall">
      {tel && <a className="btn pri tcalltel" href={`tel:${tel}`}>Call {name} · {phone}</a>}
      <p className="steplab">After the call, tap what they said:</p>
      <div className="tcallacts">
        {from && <button type="button" className="btn" disabled={busy} onClick={() => save("yes")}>They confirmed the time</button>}
        <button type="button" className="btn" disabled={busy} onClick={() => setAsk("time")}>
          {from ? "They need another time" : "We agreed on a time"}
        </button>
        <button type="button" className="btn" disabled={busy} onClick={() => setAsk("cancel")}>They want to cancel</button>
        <button type="button" className="btn" disabled={busy} onClick={() => save("none")}>No answer</button>
      </div>
      {from && <p className="jpsmall">The visit is {visitSaid(from, to)}.</p>}
    </div>
  );
}

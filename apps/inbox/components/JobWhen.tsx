"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { DayTime, toInstant } from "@/components/JobPeople";

/** "When are you going?", answered by the person going, from their own link.
 *  The office sees it on the repair and is told. */
export default function JobWhen(
  { token, jobId, going }: { token: string; jobId: string; going: string | null },
) {
  const router = useRouter();
  const [changing, setChanging] = useState(false);
  const [day, setDay] = useState("");
  const [time, setTime] = useState("09:00");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const when = toInstant(day, time);

  if (going && !changing) {
    return (
      <p className="jobwhen">
        You&rsquo;re going <b>{new Date(going).toLocaleString("en-US", {
          timeZone: "America/New_York", weekday: "long", month: "short", day: "numeric",
          hour: "numeric", minute: "2-digit" })}</b>{" "}
        <button type="button" className="linkbtn" onClick={() => setChanging(true)}>Change</button>
      </p>
    );
  }

  async function save() {
    setBusy(true); setError(null);
    const res = await fetch(`/api/jobs/link/${token}/schedule`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jobId, when }),
    }).catch(() => null);
    const out = await res?.json().catch(() => ({})) ?? {};
    setBusy(false);
    if (!res?.ok) { setError(out.error ?? "That did not save. Try again."); return; }
    setChanging(false);
    router.refresh();
  }

  return (
    <div className="jobwhen">
      <p className="steplab">When are you going?</p>
      <DayTime day={day} time={time} onDay={setDay} onTime={setTime} />
      {error && <p className="err">{error}</p>}
      <div className="stepacts">
        <button type="button" className="btn pri" disabled={busy || !when} onClick={() => void save()}>
          {busy ? "Saving…" : "Tell the office"}
        </button>
      </div>
    </div>
  );
}

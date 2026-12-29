"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { windowSaid } from "@/lib/visit-talk";

/** The window a tenant asked for, on the page of the person going. */
export default function WindowAnswer(
  { token, jobId, from, to }: { token: string; jobId: string; from: string; to: string },
) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function answer(ok: boolean) {
    setBusy(true); setError(null);
    const res = await fetch(`/api/jobs/link/${token}/window`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ jobId, ok, from }),
    }).catch(() => null);
    const out = await res?.json().catch(() => ({})) ?? {};
    setBusy(false);
    if (!res?.ok) { setError(out.error ?? "That did not save. Try again."); return; }
    router.refresh();
  }
  return (
    <div className="jobwhen">
      <p className="steplab">The tenant asked for this window</p>
      <p><b>{windowSaid(from, to)}</b></p>
      {error && <p className="err" role="alert">{error}</p>}
      <div className="stepacts">
        <button type="button" className="btn pri" disabled={busy} onClick={() => void answer(true)}>
          {busy ? "Saving…" : "Confirm"}
        </button>
        <button type="button" className="btn" disabled={busy} onClick={() => void answer(false)}>Decline</button>
      </div>
    </div>
  );
}

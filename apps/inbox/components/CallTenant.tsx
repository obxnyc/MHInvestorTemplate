"use client";
import { useState } from "react";

/** Call the tenant on the company number: this phone rings, press 1. */
export default function CallTenant(
  { at, jobId, name, main = false }: {
    at: string; jobId: string; name: string;
    /** The thing to do next, rather than one of several. */
    main?: boolean;
  },
) {
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  async function call() {
    setBusy(true); setSaid(null); setError(null);
    const res = await fetch(at, { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jobId }) }).catch(() => null);
    const out = await res?.json().catch(() => ({})) ?? {};
    setBusy(false);
    if (!res?.ok) setError(out.error ?? "The call did not start. Please try again.");
    else setSaid(out.said);
  }
  return (
    <div className="callco">
      <button type="button" className={`btn${main ? " pri" : ""} tcalltel`} disabled={busy} onClick={() => void call()}>
        {busy ? "Calling…" : `Call ${name}`}
      </button>
      {said ? <p className="stepsaid" role="status">{said}</p>
        : <p className="jpsmall">Your phone rings first. {name === "the tenant" ? "The tenant" : name} sees the company number.</p>}
      {error && <p className="err" role="alert">{error}</p>}
    </div>
  );
}

"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import TenantCall from "@/components/TenantCall";
import CallTenant from "@/components/CallTenant";

/** The call buttons, on the page of the person going. */
export default function CalledFromLink(
  { token, jobId, canCall, ...call }: { token: string; jobId: string; name: string; canCall: boolean;
    from: string | null; to: string | null },
) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="jobwhen callbox">
      <p><b>{call.from ? `${call.name} has not confirmed this visit.` : `${call.name} needs a new time.`}</b> Please call.</p>
      {said && <p className="stepsaid" role="status">✓ {said}</p>}
      {error && <p className="err" role="alert">{error}</p>}
      <TenantCall key={call.from ?? "none"} {...call} busy={busy}
                  call={canCall ? <CallTenant at={`/api/jobs/link/${token}/call`} jobId={jobId} name={call.name} main /> : null}
                  onSave={async (b) => {
        setBusy(true); setError(null); setSaid(null);
        const res = await fetch(`/api/jobs/link/${token}/called`, {
          method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ jobId, ...b }),
        }).catch(() => null);
        const out = await res?.json().catch(() => ({})) ?? {};
        setBusy(false);
        if (!res?.ok) { setError(out.error ?? "That did not save. Try again."); return; }
        setSaid(out.said);
        router.refresh();
      }} />
    </div>
  );
}

"use client";
import { useRef, useState } from "react";

/** A note or a photo for the office while the work is still going on. */
export default function JobUpdate({ token, jobId }: { token: string; jobId: string }) {
  const file = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [count, setCount] = useState(0);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  async function send() {
    setBusy(true); setError(null);
    const form = new FormData();
    form.set("jobId", jobId);
    form.set("note", note.trim());
    for (const f of file.current?.files ?? []) form.append("photos", f);
    const res = await fetch(`/api/jobs/link/${token}/note`, { method: "POST", body: form }).catch(() => null);
    const out = await res?.json().catch(() => ({})) ?? {};
    setBusy(false);
    if (!res?.ok) { setError(out.error ?? "That did not send. Try again."); return; }
    setNote(""); setCount(0); setOpen(false); setSent(true);
  }

  if (!open) {
    return (
      <div className="jobdone">
        {sent && <p className="stepsaid" role="status">✓ Sent to the office.</p>}
        <button type="button" className="mini jobup" onClick={() => { setOpen(true); setSent(false); }}>
          Send a note or photo
        </button>
      </div>
    );
  }
  return (
    <div className="jobdone">
      {error && <p className="err" role="alert">{error}</p>}
      <textarea rows={2} value={note} autoFocus aria-label="Note for the office"
                onChange={(e) => setNote(e.target.value)} placeholder="Note for the office" />
      <label className="shotbtn">
        <input ref={file} type="file" accept="image/*" multiple
               onChange={(e) => setCount(e.target.files?.length ?? 0)} />
        <span>{count ? `${count} photo${count === 1 ? "" : "s"} ready` : "Add photos"}</span>
      </label>
      <div className="jobacts">
        <button type="button" className="mini" disabled={busy} onClick={() => setOpen(false)}>Cancel</button>
        <button type="button" className="mini primary" disabled={busy || (!note.trim() && !count)}
                onClick={() => void send()}>{busy ? "Sending…" : "Send"}</button>
      </div>
    </div>
  );
}

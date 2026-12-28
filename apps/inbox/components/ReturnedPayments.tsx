"use client";
import { useRef, useState } from "react";
import { timeAgo } from "@/lib/format";
import { dollars, shortDay } from "@/lib/collections";
import { reasonWords } from "@/lib/returns";
import type { ReturnRow } from "@/lib/collections-sync";
import type { RentDesk } from "@/app/api/collections/route";
import { change } from "@/components/CollectionsDesk";

const MODES: [string, string, string][] = [
  ["off", "Show me only", "The app finds them. You enter the reversal and the fee in Rent Manager."],
  ["press", "Enter when I press", "Each one has a button that enters the reversal and the fee in Rent Manager."],
  ["auto", "Enter automatically", "The app enters each one within the hour. Anything it is not sure of waits for you."],
];

/** Every payment the bank sent back, and whether Rent Manager knows. */
export default function ReturnedPayments({ desk, reload, onBack, onOpen }: {
  desk: RentDesk; reload: () => Promise<void>; onBack: () => void; onOpen: (id: number) => void;
}) {
  const [said, setSaid] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [fee, setFee] = useState((desk.settings.nsfFeeCents / 100).toFixed(2));
  const pick = useRef<HTMLInputElement>(null);
  const act = async (body: Record<string, unknown>) => {
    setBusy(true); setSaid(null); setProblem(null);
    const r = await change(body);
    if (r.ok) { await reload(); setSaid(r.said); } else setProblem(r.said);
    setBusy(false);
  };
  const upload = async (files: FileList | null) => {
    if (!files?.length) return;
    setBusy(true); setSaid(null); setProblem(null);
    const form = new FormData();
    for (const f of files) form.append("file", f);
    const res = await fetch("/api/collections/report", { method: "POST", body: form }).catch(() => null);
    const out = await res?.json().catch(() => null);
    if (res?.ok) { await reload(); setSaid(out.said); } else setProblem(out?.error ?? "The report could not be read.");
    if (pick.current) pick.current.value = "";
    setBusy(false);
  };
  const mine = desk.rows.flatMap((t) => t.returned.map((r) => ({ r, t }))).sort((a, b) => b.r.paidOn.localeCompare(a.r.paidOn));
  const open = mine.filter(({ r }) => !r.settled && r.books !== "reversed"), done = mine.filter(({ r }) => r.settled || r.books === "reversed");
  const line = (r: ReturnRow) => `${dollars(r.cents)} paid ${shortDay(r.paidOn)}. ${reasonWords(r.code, r.reason)}.`;

  return (
    <article className="jobpanel">
      <header className="jphead">
        <button type="button" className="chevron" onClick={onBack} aria-label="Back to the list">&lsaquo;</button>
        <div className="jpname"><h2>Returned payments</h2>
          <p>{desk.report ? `Last Zego report ${timeAgo(desk.report.at)}.` : "No Zego report has been read yet."}</p></div>
      </header>
      {said && <p className="stepsaid" role="status">✓ {said}</p>}
      {problem && <p className="err" role="alert">{problem}</p>}
      {desk.report?.problems.map((p) => <p key={p} className="err">{p}</p>)}

      {desk.unmatched.length > 0 && (
        <section className="stepbox t-you">
          <h3>Choose the tenant</h3>
          {desk.unmatched.map((r) => (
            <div key={r.txn} className="retcard">
              <p className="stepwhy"><b>{r.resident}</b>{r.property ? `, ${r.property}` : ""}. {line(r)}</p>
              {desk.canEdit && <Who desk={desk} busy={busy} onPick={(id) => void act({ action: "return-tenant", txn: r.txn, id })} />}
            </div>
          ))}
        </section>
      )}

      <section className="jpsec">
        <h3>Not in Rent Manager yet</h3>
        {open.length ? <ul className="jplines">{open.map(({ r, t }) => (
          <li key={r.txn}><button type="button" className="linkbtn" onClick={() => onOpen(t.rmTenantId)}>{t.name}</button> {line(r)}
            <small>{r.books === "standing" ? "Still shows as paid" : r.booksWhy ?? "Not checked yet"}</small></li>
        ))}</ul> : <p className="jpsmall">Every returned payment the app has read is in Rent Manager.</p>}
      </section>

      {done.length > 0 && (
        <section className="jpsec">
          <h3>Dealt with</h3>
          <ul className="jplines">{done.slice(0, 40).map(({ r, t }) => (
            <li key={r.txn}>{t.name}. {line(r)}
              <small>{r.settled ?? `Reversed ${shortDay(r.reversedOn!)}${r.feeCents ? ` with a ${dollars(r.feeCents)} fee` : ". No NSF fee found"}`}</small></li>
          ))}</ul>
        </section>
      )}

      {desk.canEdit && (
        <section className="jpsec">
          <h3>Add a report</h3>
          <p className="jpsmall">Zego&rsquo;s &ldquo;Void, Return and Reversal Summary Report&rdquo;. Adding one twice changes nothing.</p>
          <input ref={pick} type="file" className="visuallyhidden" id="zegofile" accept=".xlsx" multiple disabled={busy}
                 onChange={(e) => void upload(e.target.files)} />
          <label htmlFor="zegofile" className="btn">{busy ? "Working…" : "Choose files"}</label>
        </section>
      )}

      <section className="jpsec">
        <h3>When a payment comes back</h3>
        <div className="retmodes">
          {MODES.map(([id, label, says]) => (
            <label key={id}>
              <input type="radio" name="returns" checked={desk.settings.returnsMode === id} disabled={!desk.isAdmin || busy}
                     onChange={() => void act({ action: "settings", returnsMode: id })} />
              <span><b>{label}</b><small>{says}</small></span>
            </label>
          ))}
        </div>
        <form className="jpnote" onSubmit={(e) => { e.preventDefault(); void act({ action: "settings", nsfFee: fee }); }}>
          <label className="steplab" htmlFor="nsffee">NSF fee <span className="opt">(up to $35, for insufficient funds or no bank account)</span></label>
          <input id="nsffee" inputMode="decimal" value={fee} disabled={!desk.isAdmin} onChange={(e) => setFee(e.target.value)} />
          {desk.isAdmin && <button className="btn" disabled={busy}>Save fee</button>}
        </form>
      </section>
    </article>
  );
}

function Who({ desk, busy, onPick }: { desk: RentDesk; busy: boolean; onPick: (id: number) => void }) {
  const [id, setId] = useState("");
  const people = desk.people;
  return (
    <div className="stepacts">
      <select value={id} aria-label="Tenant" onChange={(e) => setId(e.target.value)}>
        <option value="">Choose a tenant</option>
        {people.map((p) => <option key={p.id} value={p.id}>{p.name}{p.place ? `, ${p.place}` : ""}</option>)}
      </select>
      <button type="button" className="btn pri" disabled={busy || !id} onClick={() => onPick(Number(id))}>Match</button>
    </div>
  );
}

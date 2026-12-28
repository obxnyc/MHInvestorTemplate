"use client";
import { useState } from "react";
import type { Problem } from "@/lib/split";
import type { Trade } from "@/components/MaintenanceDesk";

/** One box per problem. Each becomes its own ticket, with its own person,
 *  day and message; the home and the conversation are the same for all. */
export default function SplitJob(
  { start, trades, busy, onSplit }: {
    start: Problem[]; trades: Trade[]; busy: boolean; onSplit: (parts: Problem[]) => void;
  },
) {
  const [parts, setParts] = useState(start);
  const set = (i: number, p: Partial<Problem>) =>
    setParts((all) => all.map((x, k) => (k === i ? { ...x, ...p } : x)));
  const named = parts.filter((p) => p.title.trim().length >= 3);

  return (
    <>
      <p className="stepwhy">Each one gets its own ticket at the same home, so different people can go.</p>
      {parts.map((p, i) => (
        <fieldset key={i} className="splitpart">
          <legend>Problem {i + 1}</legend>
          <label className="steplab">What is wrong?
            <input value={p.title} maxLength={120} placeholder="Ceiling has wet spots"
                   onChange={(e) => set(i, { title: e.target.value })} />
          </label>
          <label className="steplab">Details <span className="opt">(optional)</span>
            <textarea rows={2} value={p.words} onChange={(e) => set(i, { words: e.target.value })} />
          </label>
          <label className="steplab">Kind of work
            <select value={p.tradeId ?? ""} onChange={(e) => set(i, { tradeId: e.target.value || null })}>
              <option value="">Not sure</option>
              {trades.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
            </select>
          </label>
          {parts.length > 2 && (
            <button type="button" className="linkbtn"
                    onClick={() => setParts((all) => all.filter((_, k) => k !== i))}>Remove this one</button>
          )}
        </fieldset>
      ))}
      <div className="stepacts">
        <button type="button" className="btn pri" disabled={busy || named.length < 2}
                onClick={() => onSplit(named)}>
          {busy ? "Splitting…" : `Split into ${Math.max(named.length, 2)} jobs`}
        </button>
        {parts.length < 5 && (
          <button type="button" className="btn"
                  onClick={() => setParts((all) => [...all, { title: "", words: "", tradeId: null }])}>
            Add another problem
          </button>
        )}
      </div>
    </>
  );
}

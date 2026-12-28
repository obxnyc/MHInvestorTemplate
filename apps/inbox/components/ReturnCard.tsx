"use client";
import { useState } from "react";
import { dollars, shortDay } from "@/lib/collections";
import { feeFor, reasonWords } from "@/lib/returns";
import type { ReturnRow } from "@/lib/collections-sync";
import type { RentDesk } from "@/app/api/collections/route";

/** One payment the bank sent back that Rent Manager still counts as paid. */
export default function ReturnCard({ r, desk, busy, act }: {
  r: ReturnRow; desk: RentDesk; busy: boolean; act: (b: Record<string, unknown>) => Promise<boolean>;
}) {
  const [other, setOther] = useState(false);
  const [how, setHow] = useState("");
  const fee = feeFor(r, desk.settings.nsfFeeCents), on = desk.settings.returnsMode !== "off";
  return (
    <div className="retcard">
      <p className="stepwhy">
        {dollars(r.cents)} paid {shortDay(r.paidOn)} was returned: {reasonWords(r.code, r.reason).toLowerCase()}. Rent Manager still counts it as paid.
      </p>
      {r.problem && <p className="err">{r.problem}</p>}
      {!on && !r.enteredAt && <p className="stepwhy">Reverse it in Rent Manager{fee ? ` and add the ${dollars(fee)} NSF fee` : ", with no NSF fee"}. This clears by itself once Rent Manager shows it.</p>}
      {other ? (
        <>
          <label className="steplab">How was it dealt with?<input value={how} onChange={(e) => setHow(e.target.value)} /></label>
          <div className="stepacts">
            <button type="button" className="btn pri" disabled={busy || how.trim().length < 3} onClick={() => void act({ action: "return-settle", txn: r.txn, how })}>Save</button>
            <button type="button" className="btn" onClick={() => setOther(false)}>Back</button>
          </div>
        </>
      ) : (
        <div className="stepacts">
          {on && !r.enteredAt && (
            <button type="button" className="btn pri" disabled={busy} onClick={() => void act({ action: "return-enter", txn: r.txn })}>
              Reverse it{fee ? ` and add the ${dollars(fee)} fee` : ", with no fee"}
            </button>
          )}
          <button type="button" className="btn" onClick={() => setOther(true)}>Dealt with another way</button>
        </div>
      )}
    </div>
  );
}

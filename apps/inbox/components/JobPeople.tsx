"use client";
import { useState } from "react";
import { wallToUtc } from "@/lib/office-hours";
import { ZONE } from "@/lib/zone";
import type { DeskVendor, Offer } from "@/lib/desk";
import type { StaffPerson, Trade } from "@/components/MaintenanceDesk";

/** "contact:id" or "staff:id": one value, so a pick cannot be half of each. */
export type Pick = string;

/**
 * Who is going.
 *
 * The people who do this kind of work are listed first with the reason each
 * is offered. Anybody else is one press further, and somebody not on file is
 * added here rather than on another screen. Adding never hides the people
 * already on file: pressed by mistake, picking one of them closes it.
 */
export function PersonPick(
  { offers, vendors, staff, trades, tradeId, value, onChange, onAdded }: {
    offers: Offer[]; vendors: DeskVendor[]; staff: StaffPerson[]; trades: Trade[];
    tradeId: string; value: Pick; onChange: (v: Pick) => void;
    /** Left out where somebody may not add people. Resolves once the new person is in the list. */
    onAdded?: () => Promise<void>;
  },
) {
  const [more, setMore] = useState(false);
  const [adding, setAdding] = useState(false);
  const offered = new Set(offers.map((o) => o.vendor.id));
  const rest = vendors.filter((v) => !offered.has(v.id));
  const label = trades.find((t) => t.id === tradeId)?.label;
  const everyone = more || (!offers.length);

  const row = (key: Pick, name: string, sub: string) => (
    <label key={key} className={`pickrow${value === key ? " on" : ""}`}>
      <input type="radio" name="who" checked={value === key} onChange={() => onChange(key)}
             onClick={() => setAdding(false)} />
      <span className="pickname">{name}</span>
      {sub && <span className="pickwhy">{sub}</span>}
    </label>
  );
  const about = (v: DeskVendor, why: string) =>
    [v.employee ? "Employee" : v.company && v.company !== v.name ? v.company : null, why,
      v.canText ? null : "no mobile number"].filter(Boolean).join(", ");

  return (
    <div className="picks">
      {offers.map((o) => row(`contact:${o.vendor.id}`, o.vendor.name, about(o.vendor, o.why)))}
      {!offers.length && label && (
        <p className="pickhint">No vendor on file for {label.toLowerCase()}.</p>
      )}
      {/* Our own people, and whoever is chosen, are always on show. */}
      {rest.filter((v) => everyone || v.employee || value === `contact:${v.id}`).map((v) => row(`contact:${v.id}`, v.name,
        about(v, v.trades.map((t) => trades.find((x) => x.id === t)?.label).filter(Boolean).join(", "))))}
      {everyone && staff.map((s) => row(`staff:${s.id}`, s.name, s.sub))}

      {!everyone && (rest.length > 0 || staff.length > 0) && (
        <div className="pickmore">
          <button type="button" className="linkbtn" onClick={() => setMore(true)}>Show all</button>
        </div>
      )}
      {onAdded && (adding ? (
        <AddPerson trades={trades} tradeId={tradeId} onCancel={() => setAdding(false)}
                   onSaved={async (id) => {
                     await onAdded();
                     onChange(`contact:${id}`);
                     setAdding(false);
                   }} />
      ) : (
        <div className="pickmore">
          <button type="button" className="linkbtn" onClick={() => setAdding(true)}>
            + Add employee or vendor
          </button>
        </div>
      ))}
    </div>
  );
}

/** One of ours, or an outside company. */
export function Kind(
  { value, onChange }: { value: boolean | null; onChange: (employee: boolean) => void },
) {
  return (
    <fieldset className="kindpick">
      <legend>Employee or vendor?</legend>
      {([[true, "Employee", "Works for you. Not asked for invoices."],
         [false, "Vendor", "Outside company. Can send invoices."]] as const).map(([v, name, why]) => (
        <label key={name} className={`pickrow${value === v ? " on" : ""}`}>
          <input type="radio" name="kind" checked={value === v} onChange={() => onChange(v)} />
          <span className="pickname">{name}</span>
          <span className="pickwhy">{why}</span>
        </label>
      ))}
    </fieldset>
  );
}

function AddPerson(
  { trades, tradeId, onSaved, onCancel }: {
    trades: Trade[]; tradeId: string;
    onSaved: (id: string) => Promise<void>; onCancel: () => void;
  },
) {
  const [name, setName] = useState("");
  /* Asked, not assumed: an employee must never be asked for an invoice. */
  const [employee, setEmployee] = useState<boolean | null>(null);
  const [company, setCompany] = useState("");
  const [phone, setPhone] = useState("");
  const [trade, setTrade] = useState(tradeId);
  const [first, setFirst] = useState(true);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function save() {
    setBusy(true); setProblem(null);
    const res = await fetch("/api/people/vendor", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ fullName: name, employee, company: employee ? "" : company, phone, preferred: first,
                             trades: trade ? [trade] : [], markets: [] }),
    }).catch(() => null);
    const out = await res?.json().catch(() => ({})) ?? {};
    if (!res?.ok || !out.id) {
      setBusy(false); setProblem(out.error ?? "That did not save. Try again."); return;
    }
    await onSaved(out.id);
  }

  return (
    <div className="addwho">
      <div className="addhead">
        <b>New person</b>
        <button type="button" className="linkbtn" disabled={busy} onClick={onCancel}>
          Back to the people list
        </button>
      </div>
      <Kind value={employee} onChange={setEmployee} />
      <label>Name
        <input value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      {!employee && (
        <label>Company <span className="opt">(optional)</span>
          <input value={company} onChange={(e) => setCompany(e.target.value)} />
        </label>
      )}
      <label>Mobile number <span className="opt">(needed to text them)</span>
        <input type="tel" value={phone} placeholder="(252) 555-0142"
               onChange={(e) => setPhone(e.target.value)} />
      </label>
      <label>Trade
        <select value={trade} onChange={(e) => setTrade(e.target.value)}>
          <option value="">Choose…</option>
          {trades.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
        </select>
      </label>
      <label className="tickline">
        <input type="checkbox" checked={first} onChange={(e) => setFirst(e.target.checked)} />
        Preferred for this trade
      </label>
      {problem && <p className="err">{problem}</p>}
      <div className="stepacts">
        <button type="button" className="btn pri" disabled={busy || !name.trim() || !trade || employee === null}
                onClick={() => void save()}>{busy ? "Saving…" : "Save"}</button>
        <button type="button" className="btn" disabled={busy} onClick={onCancel}>Cancel</button>
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------- the day */

export const dayOf = (iso: string | number) =>
  new Date(iso).toLocaleDateString("en-CA", { timeZone: ZONE });

/** The day and time as typed, read as the clock on the wall in North
 *  Carolina whatever the computer's own zone is. */
export const toInstant = (day: string, time: string) =>
  (day ? wallToUtc(day, time || "09:00", ZONE)?.toISOString() ?? null : null);

const TIMES = Array.from({ length: 23 }, (_, i) => {
  const mins = 7 * 60 + i * 30;
  const h = Math.floor(mins / 60), m = mins % 60;
  return {
    value: `${String(h).padStart(2, "0")}:${m ? "30" : "00"}`,
    label: `${h % 12 || 12}:${m ? "30" : "00"} ${h < 12 ? "AM" : "PM"}`,
  };
});

export function DayTime(
  { day, time, onDay, onTime }:
  { day: string; time: string; onDay: (v: string) => void; onTime: (v: string) => void },
) {
  const today = dayOf(Date.now()), tomorrow = dayOf(Date.now() + 864e5);
  return (
    <div className="daytime">
      <button type="button" className={`daybtn${day === today ? " on" : ""}`}
              onClick={() => {
                onDay(today);
                /* Nine this morning is no use at three in the afternoon. */
                const ahead = (t: string) => Date.parse(toInstant(today, t) ?? "") > Date.now();
                if (!ahead(time)) onTime(TIMES.find((t) => ahead(t.value))?.value ?? time);
              }}>Today</button>
      <button type="button" className={`daybtn${day === tomorrow ? " on" : ""}`}
              onClick={() => onDay(tomorrow)}>Tomorrow</button>
      <input type="date" value={day} aria-label="Day" onChange={(e) => onDay(e.target.value)} />
      <select value={time} aria-label="Time" onChange={(e) => onTime(e.target.value)}>
        {TIMES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
      </select>
    </div>
  );
}

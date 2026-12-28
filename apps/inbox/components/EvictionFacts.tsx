"use client";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  COUNTIES, emptyDefendant, fileFrom, gaps, nyDay, sayDay, toCents, type Defendant, type Facts, type Party,
} from "@/lib/evictions";
import { money } from "@/lib/court-forms";
import type { CaseRow } from "@/lib/evictions-data";
import { Checks } from "@/components/EvictionPanel";

const SCRA = "https://scra.dmdc.osd.mil/scra/";
/** How a demand can be given, in the rent screen's own words. */
const METHODS = [["hand", "Handed to the tenant"], ["posted", "Posted on the door"], ["mail", "Mailed"], ["text", "Text message"]];

/**
 * The answers every court form is filled from, asked once.
 *
 * What the office already has on file arrives filled in. What is still missing
 * is listed at the bottom beside Save, and shrinks as it is typed.
 */
export default function EvictionFacts({ c, busy, onSave }: {
  c: CaseRow; busy: boolean; onSave: (f: Facts) => Promise<boolean>;
}) {
  const [f, setF] = useState<Facts>(c.facts);
  const [bad, setBad] = useState<string[]>([]);
  const saved = JSON.stringify(c.facts);
  useEffect(() => { setF(JSON.parse(saved) as Facts); }, [saved]);
  const dirty = JSON.stringify(f) !== saved;

  const put = (p: Partial<Facts>) => setF((was) => ({ ...was, ...p }));
  const land = (p: Partial<Party>) => put({ plaintiff: { ...f.plaintiff, ...p } });
  const one = (i: number, p: Partial<Defendant>) =>
    put({ defendants: f.defendants.map((d, j) => (j === i ? { ...d, ...p } : d)) });

  const today = nyDay(Date.now());
  const from = f.ground === "ended" ? null : fileFrom(f);
  const list = useMemo(() => gaps(f, from && from.safe > today ? from.safe : today), [f, from, today]);
  const stops = list.filter((g) => g.level === "stop");
  const amount = (key: string) => (ok: boolean) =>
    setBad((was) => (ok ? was.filter((x) => x !== key) : [...new Set([...was, key])]));

  return (
    <form className="evfactsform" onSubmit={(e) => { e.preventDefault(); void onSave(f); }}>
      <Part title="Tenants">
        {f.defendants.map((d, i) => (
          <div key={i} className="evwho">
            <Text label={i ? "Second tenant’s full name" : "Full name"} value={d.name} on={(name) => one(i, { name })} />
            <div className="evpair">
              <Text label="Street address and lot" value={d.street} on={(street) => one(i, { street })} />
              <Text label="City, state and ZIP" value={d.city} on={(city) => one(i, { city })} />
            </div>
            <Text label="Phone" opt="(optional)" value={d.phone} on={(phone) => one(i, { phone })} />
            <Pick label="Is this person on active military duty?" value={d.military}
                  on={(v) => one(i, { military: v as Defendant["military"] })}
                  options={[["", "Not checked yet"], ["no", "No"], ["yes", "Yes"], ["unknown", "Could not be determined"]]} />
            <Text label="How do you know?" opt="Such as: SCRA website search on this date" value={d.militaryFacts}
                  on={(militaryFacts) => one(i, { militaryFacts })} />
          </div>
        ))}
        <p className="stepwhy">
          The signer swears to the military answer. Look each tenant up on
          the <a href={SCRA} target="_blank" rel="noreferrer">Defense Department’s SCRA website</a>.
        </p>
        {f.defendants.length < 2
          ? <button type="button" className="linkbtn" onClick={() => put({ defendants: [...f.defendants,
              { ...emptyDefendant(), street: f.defendants[0].street, city: f.defendants[0].city, county: f.defendants[0].county }] })}>
              Add second tenant</button>
          : <button type="button" className="linkbtn" onClick={() => put({ defendants: f.defendants.slice(0, 1) })}>
              Remove second tenant</button>}
      </Part>

      <Part title="Home">
        <Text label="Address and lot" value={f.premises} on={(premises) => put({ premises })} />
        <Pick label="County" value={f.county} on={(county) => put({ county })}
              options={[["", "Choose the county"], ...[...new Set([...COUNTIES, f.county])].filter(Boolean).map((x) => [x, x] as [string, string])]} />
        <Pick label="Who owns the home itself?" value={f.homeOwner}
              on={(v) => put({ homeOwner: v as Facts["homeOwner"] })}
              options={[["", "Choose"], ["landlord", "The landlord. The tenant rents the home"], ["tenant", "The tenant. Only the lot is rented"]]} />
        <Pick label="Type of housing" value={f.housing} on={(v) => put({ housing: v as Facts["housing"] })}
              options={[["conventional", "Conventional"], ["public", "Public housing"], ["section8", "Section 8"]]} />
        <Pick label="Does a federal program or federally backed mortgage cover it?" value={f.federal}
              hint="Such as Section 8, tax credits, or a loan backed by Fannie Mae, Freddie Mac, FHA, VA or USDA. If so, the notice is 30 days."
              on={(v) => put({ federal: v as Facts["federal"] })}
              options={[["", "Choose"], ["no", "No"], ["yes", "Yes"], ["unsure", "Not sure"]]} />
      </Part>

      <Part title="Lease and reason">
        <Pick label="Type of lease" value={f.lease} on={(v) => put({ lease: v as Facts["lease"] })}
              options={[["", "Choose"], ["written", "Written"], ["oral", "Oral"]]} />
        <Pick label="Reason" value={f.ground} on={(v) => put({ ground: v as Facts["ground"],
                ...(v === "breach" && !f.breach ? { breach: "Failure to pay rent" } : {}) })}
              hint={f.ground === "rent" ? "The tenant can end this case by paying all the rent and court costs before judgment."
                : f.ground === "breach" ? "Only if the written lease says it can be ended for unpaid rent. Have a lawyer confirm the wording." : ""}
              options={[["", "Choose"], ["rent", "Unpaid rent, after a demand and 10 days"],
                ["breach", "Unpaid rent, under a default clause in the lease"], ["ended", "The lease ended and the tenant stayed"]]} />
        {f.ground === "breach" && <Text label="What the tenant did" value={f.breach} on={(breach) => put({ breach })} />}
        <Day label="Date the lease ended" opt={f.ground === "ended" ? "" : "(if it has)"} value={f.leaseEndsOn} on={(leaseEndsOn) => put({ leaseEndsOn })} />
      </Part>

      <Part title="Rent">
        <div className="evpair">
          <Dollars label="Rent" value={f.rentCents} on={(rentCents) => put({ rentCents })} ok={amount("rent")} />
          <Pick label="Per" value={f.per} on={(v) => put({ per: v as Facts["per"] })} options={[["month", "Month"], ["week", "Week"]]} />
        </div>
        <div className="evpair">
          <Dollars label="Rent past due" value={f.pastDueCents} on={(pastDueCents) => put({ pastDueCents })} ok={amount("due")} />
          <Day label="Date it was due" value={f.rentDueOn} on={(rentDueOn) => put({ rentDueOn })} />
        </div>
        {f.ground !== "ended" && (
          <div className="evpair">
            <Day label="Date of the demand for rent" value={f.demandOn} on={(demandOn) => put({ demandOn })} />
            <Pick label="How it was given" value={f.demandMethod} on={(demandMethod) => put({ demandMethod })}
                  options={[["", "Choose"], ...METHODS as [string, string][]]} />
          </div>
        )}
        {from && <p className="stepwhy">The case can be filed from {sayDay(from.safe)}.</p>}
        <div className="evpair">
          <Dollars label="Property damage claimed" opt="(optional)" value={f.damageCents} on={(damageCents) => put({ damageCents })} ok={amount("damage")} />
          <Text label="Description of the damage" opt="(optional)" value={f.damage} on={(damage) => put({ damage })} />
        </div>
      </Part>

      <Part title="Landlord and signer">
        <Text label="Landlord’s exact legal name" opt="The owner of the home or lot, including LLC" value={f.plaintiff.name} on={(name) => land({ name })} />
        <div className="evpair">
          <Text label="Street address" value={f.plaintiff.street} on={(street) => land({ street })} />
          <Text label="City, state and ZIP" value={f.plaintiff.city} on={(city) => land({ city })} />
        </div>
        <div className="evpair">
          <Text label="County" value={f.plaintiff.county} on={(county) => land({ county })} />
          <Text label="Phone" value={f.plaintiff.phone} on={(phone) => land({ phone })} />
        </div>
        <Text label="Person signing" value={f.signer} on={(signer) => put({ signer })} />
        <div className="evpair">
          <Text label="Signer’s street address" value={f.signerStreet} on={(signerStreet) => put({ signerStreet })} />
          <Text label="City, state and ZIP" value={f.signerCity} on={(signerCity) => put({ signerCity })} />
        </div>
        <label className="evtick">
          <input type="checkbox" checked={f.signerKnows} onChange={(e) => put({ signerKnows: e.target.checked })} />
          <span>This person manages the home, knows the facts first-hand and can testify in court.</span>
        </label>
      </Part>

      {stops.length > 0 && (
        <div className="evmissing">
          <strong>{stops.length} still needed</strong>
          <ul className="evlist">{stops.map((g) => <li key={g.say}>{g.say}</li>)}</ul>
        </div>
      )}
      <Checks list={list.filter((g) => g.level === "check").map((g) => g.say)} />

      <div className="stepacts evsave">
        <button className="btn pri" disabled={busy || !dirty || bad.length > 0}>{busy ? "Saving…" : "Save details"}</button>
        {bad.length > 0 ? <span className="unsaved">Enter amounts in dollars, such as 1,250.00</span>
          : dirty && <span className="unsaved">Not saved yet</span>}
      </div>
    </form>
  );
}

const Part = ({ title, children }: { title: string; children: ReactNode }) => (
  <fieldset className="evpart"><legend>{title}</legend>{children}</fieldset>
);
const Text = ({ label, opt, value, on }: { label: string; opt?: string; value: string; on: (v: string) => void }) => (
  <label className="steplab">{label} {opt && <span className="opt">{opt}</span>}
    <input value={value} onChange={(e) => on(e.target.value)} /></label>
);
const Day = ({ label, opt, value, on }: { label: string; opt?: string; value: string; on: (v: string) => void }) => (
  <label className="steplab">{label} {opt && <span className="opt">{opt}</span>}
    <input type="date" value={value} onChange={(e) => on(e.target.value)} /></label>
);
const Pick = ({ label, hint, value, options, on }: {
  label: string; hint?: string; value: string; options: [string, string][]; on: (v: string) => void;
}) => (
  <label className="steplab">{label}
    <select value={value} onChange={(e) => on(e.target.value)}>
      {options.map(([v, say]) => <option key={v} value={v}>{say}</option>)}
    </select>
    {hint && <span className="stepwhy">{hint}</span>}
  </label>
);
/** Kept as typed until it is an amount, so "12." on the way to "12.50" is not
 *  taken away. */
function Dollars({ label, opt, value, on, ok }: {
  label: string; opt?: string; value: number | null; on: (v: number | null) => void; ok: (good: boolean) => void;
}) {
  const [v, setV] = useState(money(value));
  return (
    <label className="steplab">{label} {opt && <span className="opt">{opt}</span>}
      <input inputMode="decimal" value={v} onChange={(e) => {
        setV(e.target.value);
        const cents = toCents(e.target.value);
        ok(cents !== undefined);
        if (cents !== undefined) on(cents);
      }} />
    </label>
  );
}

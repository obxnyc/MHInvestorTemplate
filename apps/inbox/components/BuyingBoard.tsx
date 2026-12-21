"use client";

import { useCallback, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import BackLink from "@/components/BackLink";
import { money } from "@/lib/prices";
import {
  STAGES, TOUCHES, byNext, dueFor, mailingOf, nameOf, owed, soldOn, stageSaid,
  touchSaid, type Due, type Row, type Stage,
} from "@/lib/buying";

type Filters = {
  county: string; q: string; strong: boolean; oos: boolean; min: number; stage: string;
};

type Detail = {
  sites: string[];
  why: { use: boolean; owner: boolean; legal: boolean; subdivision: boolean };
  touches: { id: number; kind: string; body: string | null; at: string; who: string | null }[];
};

const DUE_SAID: Record<Due, string> = {
  overdue: "Overdue", today: "Today", soon: "This week", later: "Later", none: "",
};

const DUE_TONE: Record<Due, string> = {
  overdue: "warn", today: "warn", soon: "", later: "gray", none: "gray",
};

const day = (iso: string) =>
  new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

/** Acres and assessed value, said only where the county gave one. */
function figures(r: Row): { label: string; value: string }[] {
  const out: { label: string; value: string }[] = [];
  const o = r.owner;
  if (o.parcels) out.push({ label: "Parcels", value: String(o.parcels) });
  if (o.acres) out.push({ label: "Acres", value: o.acres.toFixed(1) });
  if (o.assessedValue) {
    // `money` takes cents, and the county's figure is dollars.
    out.push({ label: "Assessed", value: money(Math.round(o.assessedValue * 100)) });
  }
  if (o.counties) out.push({ label: "County", value: o.counties });
  const since = soldOn(o.earliestSale);
  // Absent is its own answer and is said as one, rather than left off the
  // card where it reads as a field nobody filled in.
  out.push({ label: "Bought", value: since ?? "Not on the record" });
  return out;
}

export default function BuyingBoard(
  { working, browsing, total, counties, today, page, perPage, filters, problems, canEdit }:
  {
    working: Row[]; browsing: Row[]; total: number | null; counties: string[];
    today: string; page: number; perPage: number; filters: Filters; problems: string[];
    canEdit: boolean;
  },
) {
  const router = useRouter();
  const [, start] = useTransition();
  const [open, setOpen] = useState<string | null>(null);
  const [detail, setDetail] = useState<Record<string, Detail | "reading" | string>>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  /** Nothing on screen changes until the server says it took it. */
  const call = useCallback(async (method: "PATCH" | "POST", body: Record<string, unknown>) => {
    setProblem(null);
    setBusy(String(body.key ?? ""));
    const res = await fetch("/api/buying", {
      method, headers: { "content-type": "application/json" }, body: JSON.stringify(body),
    }).catch(() => null);
    const out = (await res?.json().catch(() => ({}))) ?? {};
    setBusy(null);
    if (!res || !res.ok) {
      setProblem(out.error ?? "That didn't save. Try again.");
      return false;
    }
    // A touch that went in while the date beside it did not is said, because
    // reporting it as a failure gets the same call logged twice.
    if (out.leadError) setProblem(`Logged, but the follow-up date didn't save: ${out.leadError}`);
    start(() => router.refresh());
    return true;
  }, [router]);

  const look = useCallback(async (key: string) => {
    if (detail[key] && detail[key] !== "reading") return;
    setDetail((d) => ({ ...d, [key]: "reading" }));
    const res = await fetch(`/api/buying?key=${encodeURIComponent(key)}`).catch(() => null);
    const out = (await res?.json().catch(() => ({}))) ?? {};
    setDetail((d) => ({
      ...d,
      // A read that failed says so. An empty log and a log that could not be
      // read look identical, and only one of them means nobody has rung.
      [key]: !res || !res.ok ? (out.error ?? "Could not read this owner.") : (out as Detail),
    }));
  }, [detail]);

  const toggle = (key: string) => {
    const next = open === key ? null : key;
    setOpen(next);
    if (next) void look(next);
  };

  const go = (patch: Partial<Record<keyof Filters | "page", string>>) => {
    const p = new URLSearchParams();
    const now: Record<string, string> = {
      county: filters.county, q: filters.q, stage: filters.stage,
      strong: filters.strong ? "1" : "", oos: filters.oos ? "1" : "",
      min: filters.min ? String(filters.min) : "", page: page ? String(page) : "",
    };
    // A filter changing resets the page. Page 4 of a list that just became 12
    // rows long is an empty screen that looks like no results.
    for (const [k, v] of Object.entries({ ...now, page: "", ...patch })) if (v) p.set(k, v);
    router.push(`/buying${p.toString() ? `?${p}` : ""}`);
  };

  const sorted = byNext(working, today);
  const due = owed(working, today);
  const pages = total === null ? 0 : Math.ceil(total / perPage);

  return (
    <main className="wrap">
      <BackLink />
      <h1>Buying</h1>

      <p className="leadsay">
        {working.length
          ? `${working.length} being worked`
          : "Nothing being worked yet"}
        {due ? ` · ${due} to call back` : ""}
        {total !== null ? ` · ${total.toLocaleString("en-US")} owners on the county list` : ""}
      </p>

      {problems.map((p) => <p key={p} className="leadbad">{p}</p>)}
      {problem ? <p className="leadbad">{problem}</p> : null}

      {/* Said once, at the top, because it decides whether a call is worth
          making: not one of these addresses has been checked by anybody here. */}
      <p className="leadquiet">
        Owners and addresses come from county parcel records that were loaded in
        bulk and have never been checked against the register. Confirm the name
        and the address before posting anything.
      </p>

      {sorted.length ? (
        <>
          <h2 className="buyhead">Being worked</h2>
          <div className="chipset buyfilter">
            <button type="button" className={`chip${!filters.stage ? " on" : ""}`}
                    onClick={() => go({ stage: "" })}>All stages</button>
            {STAGES.map((s) => (
              <button key={s.key} type="button"
                      className={`chip${filters.stage === s.key ? " on" : ""}`}
                      onClick={() => go({ stage: s.key })}>{s.said}</button>
            ))}
          </div>
          <ul className="leadlist">
            {sorted.map((r) => (
              <Card key={r.owner.key} r={r} today={today} open={open === r.owner.key}
                    detail={detail[r.owner.key]} busy={busy === r.owner.key}
                    canEdit={canEdit}
                    onToggle={() => toggle(r.owner.key)} onCall={call} />
            ))}
          </ul>
        </>
      ) : null}

      {working.length && !sorted.length ? (
        <p className="leadnone">
          Nothing at {stageSaid(filters.stage).toLowerCase()}. {working.length} are being
          worked at other stages.
        </p>
      ) : null}

      <h2 className="buyhead">The county list</h2>

      <form className="rowform" onSubmit={(e) => {
        e.preventDefault();
        go({ q: String(new FormData(e.currentTarget).get("q") ?? "") });
      }}>
        <label>
          Owner name
          <input name="q" defaultValue={filters.q} placeholder="part of a name" />
        </label>
        <div className="three">
          <label>
            County
            <select value={filters.county} onChange={(e) => go({ county: e.target.value })}>
              <option value="">Everywhere</option>
              {counties.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </label>
          <label>
            Parcels, at least
            <input name="min" type="number" min={0} defaultValue={filters.min || ""}
                   onBlur={(e) => go({ min: e.target.value })} />
          </label>
        </div>
        <div className="chipset">
          <button type="submit" className="btn pri">Search</button>
          <button type="button" className={`chip${filters.strong ? " on" : ""}`}
                  onClick={() => go({ strong: filters.strong ? "" : "1" })}>
            Likely a park
          </button>
          <button type="button" className={`chip${filters.oos ? " on" : ""}`}
                  onClick={() => go({ oos: filters.oos ? "" : "1" })}>
            Owner out of state
          </button>
        </div>
      </form>

      {!browsing.length ? (
        <p className="leadnone">No owner on the county list matches that.</p>
      ) : (
        <ul className="leadlist">
          {browsing.map((r) => (
            <Card key={r.owner.key} r={r} today={today} open={open === r.owner.key}
                  detail={detail[r.owner.key]} busy={busy === r.owner.key}
                  canEdit={canEdit}
                  onToggle={() => toggle(r.owner.key)} onCall={call} />
          ))}
        </ul>
      )}

      {pages > 1 ? (
        <p className="buypages">
          <button type="button" className="btn" disabled={page <= 0}
                  onClick={() => go({ page: String(page - 1) })}>Back</button>
          <span>Page {page + 1} of {pages.toLocaleString("en-US")}</span>
          <button type="button" className="btn" disabled={page + 1 >= pages}
                  onClick={() => go({ page: String(page + 1) })}>Next</button>
        </p>
      ) : null}
    </main>
  );
}

function Card(
  { r, today, open, detail, busy, canEdit, onToggle, onCall }:
  {
    r: Row; today: string; open: boolean; detail: Detail | "reading" | string | undefined;
    busy: boolean; canEdit: boolean;
    onToggle: () => void;
    onCall: (m: "PATCH" | "POST", b: Record<string, unknown>) => Promise<boolean>;
  },
) {
  const key = r.owner.key;
  const lead = r.lead;
  // The one function the sort and the count also read, so the card cannot
  // flag a park Overdue that the heading beside it is not counting.
  const d = dueFor(lead, today);
  const post = mailingOf(r.owner);

  return (
    <li className="lead">
      <div className="leadhead">
        <button type="button" className="buyname" aria-expanded={open} onClick={onToggle}>
          <span className="leadwho">{nameOf(r.owner)}</span>
        </button>
        {lead ? <span className="pill gray">{stageSaid(lead.stage)}</span> : null}
        {d !== "none" ? <span className={`pill ${DUE_TONE[d]}`}>{DUE_SAID[d]}</span> : null}
        {r.owner.strong ? <span className="pill ok">Likely a park</span> : null}
        {r.owner.outOfState ? <span className="pill gray">Out of state</span> : null}
        <button type="button" className="buystar" disabled={busy || !canEdit}
                aria-pressed={Boolean(lead?.starred)}
                aria-label={lead?.starred ? "Starred" : "Star this owner"}
                onClick={() => onCall("PATCH", { key, starred: !lead?.starred })}>
          {lead?.starred ? "★" : "☆"}
        </button>
      </div>

      <dl className="leadsaid">
        {figures(r).map((f) => (
          <div key={f.label} className="leadbit">
            <dt>{f.label}</dt>
            <dd>{f.value}</dd>
          </div>
        ))}
      </dl>

      {post.length ? <p className="buypost">{post.join(" · ")}</p> : null}

      {lead?.phone || lead?.email ? (
        <p className="leadtel buytel">
          {lead.phone ? <a href={`tel:${lead.phone}`}>{lead.phone}</a> : null}
          {lead.phone && lead.email ? " · " : ""}
          {lead.email ? <a href={`mailto:${lead.email}`}>{lead.email}</a> : null}
        </p>
      ) : null}

      {lead?.notes && !open ? <p className="buynote">{lead.notes.split("\n")[0]}</p> : null}

      <p className="buyacts">
        <button type="button" className="btn" onClick={onToggle}>
          {open ? "Close" : lead ? "Open" : "Look at this one"}
        </button>
        {!lead && canEdit ? (
          <button type="button" className="btn pri" disabled={busy}
                  onClick={() => onCall("PATCH", { key, stage: "researching" })}>
            Start working this
          </button>
        ) : null}
        {r.touches ? (
          <span className="leadwait">
            {r.touches} {r.touches === 1 ? "contact" : "contacts"}
            {r.lastTouch ? `, last ${day(r.lastTouch)}` : ""}
          </span>
        ) : null}
      </p>

      {open ? (
        <Panel r={r} detail={detail} busy={busy} canEdit={canEdit} onCall={onCall} />
      ) : null}
    </li>
  );
}

function Panel(
  { r, detail, busy, canEdit, onCall }:
  {
    r: Row; detail: Detail | "reading" | string | undefined; busy: boolean;
    canEdit: boolean;
    onCall: (m: "PATCH" | "POST", b: Record<string, unknown>) => Promise<boolean>;
  },
) {
  const key = r.owner.key;
  const lead = r.lead;
  const [notes, setNotes] = useState(lead?.notes ?? "");
  const [phone, setPhone] = useState(lead?.phone ?? "");
  const [email, setEmail] = useState(lead?.email ?? "");
  const [kind, setKind] = useState<string>("call");
  const [said, setSaid] = useState("");
  const [next, setNext] = useState("");

  return (
    <div className="buypanel">
      {canEdit ? (
      <>
      <div className="rowform">
        <div className="three">
          <label>
            Stage
            <select value={lead?.stage ?? "new"} disabled={busy}
                    onChange={(e) => onCall("PATCH", { key, stage: e.target.value as Stage })}>
              {STAGES.map((s) => <option key={s.key} value={s.key}>{s.said}</option>)}
            </select>
          </label>
          <label>
            Call back on
            <input type="date" value={lead?.nextTouch ?? ""} disabled={busy}
                   onChange={(e) => onCall("PATCH", { key, nextTouch: e.target.value })} />
          </label>
        </div>
        <div className="three">
          <label>
            Phone
            <input value={phone} onChange={(e) => setPhone(e.target.value)}
                   onBlur={() => phone !== (lead?.phone ?? "") && onCall("PATCH", { key, phone })} />
          </label>
          <label>
            Email
            <input value={email} onChange={(e) => setEmail(e.target.value)}
                   onBlur={() => email !== (lead?.email ?? "") && onCall("PATCH", { key, email })} />
          </label>
        </div>
        <label>
          Notes
          <textarea rows={3} value={notes} onChange={(e) => setNotes(e.target.value)}
                    onBlur={() => notes !== (lead?.notes ?? "") && onCall("PATCH", { key, notes })} />
        </label>
      </div>

      <div className="rowform">
        <div className="three">
          <label>
            What happened
            <select value={kind} onChange={(e) => setKind(e.target.value)}>
              {TOUCHES.map((t) => <option key={t.key} value={t.key}>{t.said}</option>)}
            </select>
          </label>
          <label>
            Then call back on
            <input type="date" value={next} onChange={(e) => setNext(e.target.value)} />
          </label>
        </div>
        <label>
          What was said
          <textarea rows={2} value={said} onChange={(e) => setSaid(e.target.value)} />
        </label>
        <div className="chipset">
          <button type="button" className="btn pri" disabled={busy}
                  onClick={async () => {
                    const ok = await onCall("POST", {
                      key, kind, body: said, ...(next ? { nextTouch: next } : {}),
                    });
                    // Cleared only once the server says it took it.
                    if (ok) { setSaid(""); setNext(""); }
                  }}>
            Write it down
          </button>
        </div>
      </div>
      </>
      ) : null}

      {detail === "reading" ? <p className="leadquiet">Reading…</p> : null}
      {typeof detail === "string" && detail !== "reading"
        ? <p className="leadbad">{detail}</p> : null}

      {detail && typeof detail !== "string" ? (
        <>
          {detail.touches.length ? (
            <ul className="buylog">
              {detail.touches.map((t) => (
                <li key={t.id}>
                  <span className="tag">{touchSaid(t.kind)}</span>{" "}
                  <span className="buywhen">{day(t.at)}{t.who ? ` · ${t.who}` : ""}</span>
                  {t.body ? <span className="buysaid">{t.body}</span> : null}
                </li>
              ))}
            </ul>
          ) : <p className="leadquiet">Nothing written down yet.</p>}

          {detail.sites.length ? (
            <details className="buysites">
              <summary>{detail.sites.length} site {detail.sites.length === 1 ? "address" : "addresses"}</summary>
              <ul>{detail.sites.map((s) => <li key={s}>{s}</li>)}</ul>
            </details>
          ) : null}
        </>
      ) : null}
    </div>
  );
}

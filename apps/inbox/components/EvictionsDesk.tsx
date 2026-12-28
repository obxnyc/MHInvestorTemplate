"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { byDue, nextStep, sayDay, type Step } from "@/lib/evictions";
import { find } from "@/lib/find";
import type { EvictionDesk } from "@/app/api/evictions/route";
import type { Tenant } from "@/app/api/evictions/people/route";
import EvictionPanel from "@/components/EvictionPanel";

const TABS: { id: Step["tab"]; label: string; none: string }[] = [
  { id: "you", label: "Needs attention", none: "No case needs attention right now." },
  { id: "waiting", label: "In progress", none: "No cases are waiting on the court or the calendar." },
  { id: "done", label: "Closed", none: "No closed cases yet." },
];

/**
 * Every eviction, laid out like Maintenance: a list, and the open case with
 * its one next step at the top.
 */
export default function EvictionsDesk(
  { initialCase, tenant }: { initialCase: string | null; tenant: string | null },
) {
  const [desk, setDesk] = useState<EvictionDesk | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [tab, setTab] = useState<Step["tab"]>("you");
  const [open, setOpen] = useState<string | null>(initialCase);
  const [q, setQ] = useState("");
  const [starting, setStarting] = useState(Boolean(tenant));

  const load = useCallback(async () => {
    const res = await fetch("/api/evictions", { cache: "no-store" }).catch(() => null);
    const out = await res?.json().catch(() => null);
    if (!res?.ok || !out?.cases) {
      setProblem(out?.error ?? "The list could not be refreshed. Check your connection.");
      return;
    }
    setProblem(null);
    setDesk(out as EvictionDesk);
  }, []);
  useEffect(() => {
    void load();
    const seen = () => { if (!document.hidden) void load(); };
    document.addEventListener("visibilitychange", seen);
    return () => document.removeEventListener("visibilitychange", seen);
  }, [load]);

  useEffect(() => {
    const pop = () => setOpen(new URLSearchParams(window.location.search).get("case"));
    window.addEventListener("popstate", pop);
    return () => window.removeEventListener("popstate", pop);
  }, []);
  const choose = useCallback((id: string | null) => {
    setOpen(id);
    window.history.pushState({}, "", id ? `/evictions?case=${id}` : "/evictions");
  }, []);

  const rows = useMemo(() => (desk?.cases ?? [])
    .map((c) => ({ c, step: nextStep(c), who: c.facts.defendants.map((d) => d.name).filter(Boolean).join(" and ") }))
    .sort((a, b) => byDue(a.step, b.step)), [desk]);
  const openTab = rows.find((r) => r.c.id === open)?.step.tab;
  useEffect(() => { if (openTab) setTab(openTab); }, [open, openTab]);

  if (!desk) {
    return (
      <div className="desk">
        <div className="pagebar"><h1>Evictions</h1></div>
        <p className={problem ? "desknote bad" : "none"}>{problem ?? "Loading…"}</p>
      </div>
    );
  }

  const needle = q.trim();
  const { hits, close } = find(needle, rows, ({ c, who }) => ({
    place: [c.facts.premises], words: [who, c.caseNumber, c.facts.county] }));
  const kept = needle ? [...hits, ...close] : rows.filter((r) => r.step.tab === tab);
  const current = rows.find((r) => r.c.id === open) ?? null;

  return (
    <div className={`desk${open || starting ? " desk-open" : ""}`}>
      <div className="pagebar">
        <h1>Evictions</h1>
        <span className="sp" />
        <button className="btn pri" onClick={() => { choose(null); setStarting(true); }}>New case</button>
      </div>
      {problem && <p className="desknote bad">{problem}</p>}
      <div className="deskbody">
        <div className="desklist">
          <div className="desktabs" role="tablist" aria-label="Cases">
            {TABS.map((t) => (
              <button key={t.id} type="button" role="tab" aria-selected={!needle && tab === t.id}
                      className={!needle && tab === t.id ? "on" : ""}
                      onClick={() => { setTab(t.id); setQ(""); }}>
                {t.label}
                {t.id !== "done" && <span className="deskn">{rows.filter((r) => r.step.tab === t.id).length}</span>}
              </button>
            ))}
          </div>
          <div className="deskfind">
            <input type="search" value={q} placeholder="Search tenant, address or case number"
                   aria-label="Search cases" onChange={(e) => setQ(e.target.value)} />
          </div>
          <ul className="deskrows">
            {kept.map(({ c, step, who }) => (
              <li key={c.id}>
                <button type="button" className={`deskrow${c.id === open ? " on" : ""}`}
                        aria-current={c.id === open ? "true" : undefined}
                        onClick={() => { setStarting(false); choose(c.id); }}>
                  <span className="drtop"><span className="drtitle">{who || "Tenant not named yet"}</span></span>
                  <span className="drwhere">{c.facts.premises || "No address yet"}</span>
                  <span className="drfoot">
                    <span className={`drstep t-${step.tab}`}>{step.say}</span>
                    <span className="drwhen">
                      {step.tab === "done" && c.closedOn ? sayDay(c.closedOn) : step.due
                        ? `${step.need === "file" || step.need === "writ" || step.need === "home" ? "From" : "By"} ${sayDay(step.due)}` : ""}
                    </span>
                  </span>
                </button>
              </li>
            ))}
            {!kept.length && (
              <li className="none">{needle ? "Nothing matches that." : TABS.find((t) => t.id === tab)!.none}</li>
            )}
          </ul>
        </div>
        <div className="deskpane">
          {starting ? (
            <StartCase tenant={tenant} onBack={() => setStarting(false)}
                       onMade={async (id) => { await load(); setStarting(false); choose(id); }} />
          ) : current ? (
            <EvictionPanel key={current.c.id} c={current.c} step={current.step} owner={desk.owner}
                           reload={load} onBack={() => choose(null)} />
          ) : (
            <div className="deskempty">
              <h2>{open ? "That case is not on the list" : "Select a case"}</h2>
              <p>
                {open ? "Search the tenant’s name to find it."
                  : "Each case shows its next step and date. Nothing is sent to the court from here: you file the papers yourself."}
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/** Choose the tenant, then press Start. Coming from the rent screen the tenant
 *  is already chosen, and the press is still a person's. */
function StartCase({ tenant, onBack, onMade }: {
  tenant: string | null; onBack: () => void; onMade: (id: string) => Promise<void>;
}) {
  const [q, setQ] = useState("");
  const [people, setPeople] = useState<Tenant[]>([]);
  const [who, setWho] = useState<Tenant | null>(null);
  const [state, setState] = useState<"idle" | "looking" | "none">("idle");
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!tenant && q.trim().length < 2) { setPeople([]); setState("idle"); return; }
    const by = q.trim().length >= 2 ? `q=${encodeURIComponent(q.trim())}` : `tenant=${encodeURIComponent(tenant!)}`;
    let gone = false;
    setState("looking");
    const wait = setTimeout(async () => {
      const res = await fetch(`/api/evictions/people?${by}`).catch(() => null);
      const out = await res?.json().catch(() => null);
      if (gone) return;
      if (!res?.ok) { setProblem(out?.error ?? "Tenants could not be read. Check your connection."); setState("idle"); return; }
      setProblem(null);
      setPeople(out.people);
      if (by.startsWith("tenant=")) setWho(out.people[0] ?? null);
      setState(out.people.length ? "idle" : "none");
    }, 250);
    return () => { gone = true; clearTimeout(wait); };
  }, [q, tenant]);

  async function start() {
    if (!who) return;
    setBusy(true); setProblem(null);
    const res = await fetch("/api/evictions", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ contactId: who.id }),
    }).catch(() => null);
    const out = await res?.json().catch(() => null);
    if (!res?.ok) { setProblem(out?.error ?? "The case was not started. Try again."); setBusy(false); return; }
    await onMade(out.id);
  }

  return (
    <div className="jobpanel">
      <div className="jphead">
        <button type="button" className="chevron" onClick={onBack} aria-label="Back to the list">‹</button>
        <div className="jpname"><h2>New case</h2></div>
      </div>
      <section className="stepbox t-you">
        <h3>Who is the case about?</h3>
        <label className="steplab" style={{ marginTop: 0 }}>Tenant name or address
          <input type="search" value={q} autoFocus={!tenant}
                 onChange={(e) => { setQ(e.target.value); setWho(null); }} />
        </label>
        <div className="picks">
          {people.map((p) => (
            <label key={p.id} className={`pickrow${who?.id === p.id ? " on" : ""}`}>
              <input type="radio" name="tenant" checked={who?.id === p.id} onChange={() => setWho(p)} />
              <span className="pickname">{p.name}</span><span className="pickwhy">{p.where}</span>
            </label>
          ))}
          {state === "looking" && !people.length && <p className="pickhint">Searching…</p>}
          {state === "none" && <p className="pickhint">No tenant matches that.</p>}
        </div>
        {problem && <p className="desknote bad">{problem}</p>}
        <div className="stepacts">
          <button type="button" className="btn pri" disabled={!who || busy} onClick={() => void start()}>
            {busy ? "Starting…" : "Start case"}
          </button>
          <button type="button" className="btn" onClick={onBack}>Cancel</button>
        </div>
        <p className="stepwhy">This prepares the papers only. The tenant is not contacted and nothing is filed.</p>
      </section>
    </div>
  );
}

"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { timeAgo } from "@/lib/format";
import { dollars, shortDay, type Tab } from "@/lib/collections";
import { find } from "@/lib/find";
import type { RentDesk, RentRow } from "@/app/api/collections/route";
import RentPanel from "@/components/RentPanel";
import RentTexts from "@/components/RentTexts";
import ReturnedPayments from "@/components/ReturnedPayments";

export const TABS: { id: Tab; label: string; none: string }[] = [
  { id: "you", label: "Needs attention", none: "Nobody needs attention right now." },
  { id: "waiting", label: "In progress", none: "Nobody is on a plan or inside a notice period." },
  { id: "paid", label: "Paid", none: "Nobody has paid off a balance in the last five weeks." },
];
const EVERY = 60_000;

/** Send one change. Nothing on screen moves until the server says it took it. */
export async function change(body: Record<string, unknown>): Promise<{ ok: boolean; said: string }> {
  const res = await fetch("/api/collections", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  }).catch(() => null);
  const out = await res?.json().catch(() => null);
  return res?.ok ? { ok: true, said: out?.said ?? "Saved." } : { ok: false, said: out?.error ?? "That did not go through. Try again." };
}

/**
 * Late rent, run from one screen by one person: a list on the left with the
 * one next step for each tenant, and the open tenant on the right.
 */
export default function CollectionsDesk({ initial }: { initial: number | null }) {
  const [desk, setDesk] = useState<RentDesk | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("you");
  const [open, setOpen] = useState<number | null>(initial);
  const [side, setSide] = useState<"texts" | "returns" | null>(null);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await fetch("/api/collections", { cache: "no-store" }).catch(() => null);
    const out = await res?.json().catch(() => null);
    /* A failed read keeps what was on screen and says so. An empty list here
       would read as "nobody owes". */
    if (!res?.ok || !out?.rows) { setProblem(out?.error ?? "The list could not be refreshed. Check your connection."); return; }
    setProblem(null); setDesk(out as RentDesk);
  }, []);
  useEffect(() => {
    void load();
    const tick = setInterval(() => { if (!document.hidden) void load(); }, EVERY);
    const seen = () => { if (!document.hidden) void load(); };
    document.addEventListener("visibilitychange", seen);
    return () => { clearInterval(tick); document.removeEventListener("visibilitychange", seen); };
  }, [load]);

  useEffect(() => {
    const pop = () => { setSide(null); setOpen(Number(new URLSearchParams(window.location.search).get("tenant")) || null); };
    window.addEventListener("popstate", pop);
    return () => window.removeEventListener("popstate", pop);
  }, []);
  const choose = useCallback((id: number | null) => {
    setSide(null); setOpen(id);
    window.history.pushState({}, "", id ? `/collections?tenant=${id}` : "/collections");
  }, []);

  const rows = useMemo(() => [...(desk?.rows ?? [])].sort((a, b) =>
    a.step.rank - b.step.rank || b.balanceCents - a.balanceCents), [desk]);
  /* The list follows the open tenant when a step moves them to another tab. */
  const openTab = rows.find((r) => r.rmTenantId === open)?.step.tab;
  useEffect(() => { if (openTab) setTab(openTab); }, [open, openTab]);

  if (!desk) {
    return (
      <div className="desk">
        <div className="pagebar"><h1>Collections</h1></div>
        <p className={problem ? "desknote bad" : "none"}>{problem ?? "Loading…"}</p>
      </div>
    );
  }

  const needle = q.trim();
  const { hits, close } = find(needle, rows, (r: RentRow) => ({ place: [r.place], words: [r.name, r.step.say], phone: [r.phone] }));
  const groups = needle
    ? [{ head: "Found", rows: hits }, { head: "Close spellings", rows: close }].filter((g) => g.rows.length)
    : [{ head: null, rows: rows.filter((r) => r.step.tab === tab) }];
  const current = rows.find((r) => r.rmTenantId === open) ?? null;
  const next = rows.find((r) => r.step.tab === "you" && r.rmTenantId !== open) ?? null;
  const waiting = desk.unmatched.length + rows.filter((r) => r.step.act === "returned").length;
  const old = !desk.pull?.ok || Date.now() - Date.parse(desk.pull.at) > 2 * 3_600_000;
  const refresh = async () => {
    setBusy(true); setSaid(null);
    const r = await change({ action: "refresh" });
    if (r.ok) setSaid(r.said); else setProblem(r.said);
    await load();
    if (!r.ok) setProblem(r.said);
    setBusy(false);
  };

  return (
    <div className={`desk${open || side ? " desk-open" : ""}`}>
      <div className="pagebar">
        <h1>Collections</h1>
        <span className="sp" />
        <button type="button" className="btn" onClick={() => setSide("returns")}>
          Returned payments{waiting ? ` (${waiting})` : ""}
        </button>
        <button type="button" className="btn" onClick={() => setSide("texts")}>Rent texts</button>
      </div>
      {problem && <p className="desknote bad" role="alert">{problem}</p>}
      {said && <p className="desknote" role="status">✓ {said}</p>}
      <p className={`desknote${old ? " bad" : ""}`}>
        {desk.pull ? `Balances from Rent Manager, ${desk.pull.ok ? "read" : "last tried"} ${timeAgo(desk.pull.at)}.` : "Balances have not been read from Rent Manager yet."}
        {desk.pull && !desk.pull.ok ? " It did not answer, so these may be out of date." : ""}
        {desk.canEdit && <> <button type="button" className="linkbtn" disabled={busy} onClick={() => void refresh()}>{busy ? "Updating…" : "Update now"}</button></>}
      </p>

      <div className="deskbody">
        <div className="desklist">
          <div className="desktabs" role="tablist" aria-label="Tenants">
            {TABS.map((t) => (
              <button key={t.id} type="button" role="tab" aria-selected={!needle && tab === t.id}
                      className={!needle && tab === t.id ? "on" : ""} onClick={() => { setTab(t.id); setQ(""); }}>
                {t.label}
                {t.id !== "paid" && <span className="deskn">{rows.filter((r) => r.step.tab === t.id).length}</span>}
              </button>
            ))}
          </div>
          <div className="deskfind">
            <input type="search" value={q} placeholder="Search tenant or address" aria-label="Search tenants"
                   onChange={(e) => setQ(e.target.value)} />
          </div>
          <ul className="deskrows">
            {groups.flatMap((g) => [
              g.head && <li key={g.head} className="rowhead">{g.head} <span>{g.rows.length}</span></li>,
              ...g.rows.map((r) => (
                <li key={r.rmTenantId}>
                  <button type="button" className={`deskrow${r.rmTenantId === open && !side ? " on" : ""}`}
                          aria-current={r.rmTenantId === open ? "true" : undefined} onClick={() => choose(r.rmTenantId)}>
                    <span className="drtop">
                      <span className="drtitle">{r.name}</span>
                      <span className="drmoney">{dollars(r.balanceCents)}</span>
                    </span>
                    <span className="drwhere">{r.place ?? "No address on file"}</span>
                    <span className="drfoot">
                      <span className={`drstep t-${r.step.tab === "paid" ? "done" : r.step.tab}`}>{r.step.say}</span>
                      {r.lateSince && <span className="drwhen">Late since {shortDay(r.lateSince)}</span>}
                    </span>
                  </button>
                </li>
              )),
            ])}
            {!groups.some((g) => g.rows.length) && (
              <li className="none">{needle ? "Nothing matches that." : TABS.find((t) => t.id === tab)!.none}</li>
            )}
            {!needle && tab === "you" && desk.past.count > 0 && (
              <li className="none">
                {desk.past.count} past {desk.past.count === 1 ? "tenant still owes" : "tenants still owe"} {dollars(desk.past.cents)}. They are in Rent Manager, not on this list.
              </li>
            )}
          </ul>
        </div>

        <div className="deskpane">
          {side === "texts" ? <RentTexts desk={desk} reload={load} onBack={() => setSide(null)} />
            : side === "returns" ? <ReturnedPayments desk={desk} reload={load} onBack={() => setSide(null)} onOpen={choose} />
              : current ? (
                <RentPanel key={current.rmTenantId} t={current} desk={desk} reload={load} onBack={() => choose(null)}
                           next={next ? { id: next.rmTenantId, name: next.name } : null} onOpen={choose} />
              ) : (
                <div className="deskempty">
                  <h2>{open ? "That tenant owes nothing right now" : "Select a tenant"}</h2>
                  <p>{open ? "They are not on the list, so there is nothing to follow up." : "The next step and the full history open here."}</p>
                  {next && <button type="button" className="btn pri" onClick={() => choose(next.rmTenantId)}>Start with {next.name}</button>}
                </div>
              )}
        </div>
      </div>
    </div>
  );
}

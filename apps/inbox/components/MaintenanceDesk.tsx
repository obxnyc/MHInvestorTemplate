"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { timeAgo } from "@/lib/format";
import {
  deskOrder, jobTitle, jobWords, nextStep, ORDERS, tradeFromText, urgencyOf,
  type DeskVendor, type Order, type Step,
} from "@/lib/desk";
import { find } from "@/lib/find";
import type { DeskRow } from "@/app/api/maintenance/route";
import NewJob from "@/components/NewJob";
import JobPanel from "@/components/JobPanel";

export type Trade = { id: string; label: string };
export type StaffPerson = { id: string; name: string; sub: string };
export type Desk = {
  jobs: DeskRow[]; trades: Trade[]; vendors: DeskVendor[];
  staff: StaffPerson[]; canEdit: boolean;
  /** Whether costs, invoices and message threads are shown. */
  office: boolean;
  /** Who I am on a work order, for maintenance staff. */
  me: string | null;
};

export const TABS: { id: Step["tab"]; label: string; none: string }[] = [
  { id: "you", label: "Needs attention", none: "Nothing needs attention right now." },
  { id: "waiting", label: "In progress", none: "No work orders are in progress." },
  { id: "done", label: "Completed", none: "No completed work orders yet." },
];

/** Refreshed this often, and whenever the window is looked at again. */
const EVERY = 45_000;
const ORDER_KEY = "maintenance-order";

/**
 * Every repair, run from one screen by one person.
 *
 * A list on the left and the open one on the right. Each row says the single
 * next thing to do, and the open one puts that thing in a box at the top. The
 * tabs are who has to move: you, or somebody else.
 */
export default function MaintenanceDesk({ initialJob }: { initialJob: string | null }) {
  const [desk, setDesk] = useState<Desk | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [tab, setTab] = useState<Step["tab"]>("you");
  const [open, setOpen] = useState<string | null>(initialJob);
  const [trade, setTrade] = useState("");
  const [q, setQ] = useState("");
  const [order, setOrder] = useState<Order>("newest");
  const [mineOnly, setMineOnly] = useState(false);
  const [making, setMaking] = useState(false);

  /* The order somebody picked is still picked tomorrow. */
  useEffect(() => {
    try {
      const was = ORDERS.find((o) => o.id === localStorage.getItem(ORDER_KEY));
      if (was) setOrder(was.id);
    } catch { /* no storage: the usual order */ }
  }, []);
  const reorder = (how: Order) => {
    setOrder(how);
    try { localStorage.setItem(ORDER_KEY, how); } catch { /* this visit only */ }
  };

  const load = useCallback(async () => {
    const res = await fetch("/api/maintenance", { cache: "no-store" }).catch(() => null);
    const out = await res?.json().catch(() => null);
    /* A failed read keeps what was on screen and says so. An empty list here
       would read as "nothing to do". */
    if (!res?.ok || !out?.jobs) {
      setProblem(out?.error ?? "The list could not be refreshed. Check your connection.");
      return;
    }
    setProblem(null);
    setDesk(out as Desk);
  }, []);

  useEffect(() => {
    void load();
    const tick = setInterval(() => { if (!document.hidden) void load(); }, EVERY);
    const seen = () => { if (!document.hidden) void load(); };
    document.addEventListener("visibilitychange", seen);
    return () => { clearInterval(tick); document.removeEventListener("visibilitychange", seen); };
  }, [load]);

  /* The address bar follows the open job, so a link can be sent to somebody
     and a phone's back button returns to the list. */
  useEffect(() => {
    const pop = () => setOpen(new URLSearchParams(window.location.search).get("job"));
    window.addEventListener("popstate", pop);
    return () => window.removeEventListener("popstate", pop);
  }, []);
  const choose = useCallback((id: string | null) => {
    setOpen(id);
    window.history.pushState({}, "", id ? `/jobs?job=${id}` : "/jobs");
  }, []);

  const rows = useMemo(() => {
    const now = Date.now();
    return (desk?.jobs ?? []).map((job) => ({ job, step: nextStep(job, now) }))
      .sort((a, b) => deskOrder(order, now)(a.job, b.job));
  }, [desk, order]);

  /* THE LIST FOLLOWS THE OPEN JOB. A repair saved as in progress used to drop
     out of Needs attention with nothing to show where it had gone. Only when the
     job is opened or moves, so a tab pressed by hand stays pressed. */
  const openTab = rows.find((r) => r.job.id === open)?.step.tab;
  useEffect(() => { if (openTab) setTab(openTab); }, [open, openTab]);

  if (!desk) {
    return (
      <div className="desk">
        <div className="pagebar"><h1>Maintenance</h1></div>
        <p className={problem ? "desknote bad" : "none"}>{problem ?? "Loading…"}</p>
      </div>
    );
  }

  const tradeOf = (j: DeskRow) => j.tradeId ?? tradeFromText(j.summary, j.detail);
  const isMine = (j: DeskRow) => Boolean(desk.me)
    && [j.vendorId, j.staffId, ...j.helpers.map((h) => h.id)].includes(desk.me);
  const needle = q.trim();
  const kind = new Map(desk.trades.map((t) => [t.id, t.label]));
  const { hits: kept, close } = find(needle,
    rows.filter((r) => (!trade || tradeOf(r.job) === trade) && (!mineOnly || isMine(r.job))), ({ job: j }) => ({
      place: [j.where],
      words: [jobTitle(j.summary, j.detail), jobWords(j.summary, j.detail), j.tenant?.name, j.who, ...j.helpers.map((h) => h.name),
        j.finding, j.where ? null : j.placeHint, tradeOf(j), kind.get(tradeOf(j) ?? "")],
      phone: [j.tenant?.phone],
    }));
  /* Searching looks everywhere: somebody typing a name does not know which
     tab it is on, which is the reason they are typing. */
  /* A combined duplicate is found by searching, and is not a finished repair. */
  const groups: { head: string | null; rows: typeof rows }[] = needle
    ? [
        { head: "Open", rows: kept.filter((r) => r.step.tab !== "done") },
        { head: "Completed", rows: kept.filter((r) => r.step.tab === "done") },
        { head: "Close spellings", rows: close },
      ].filter((g) => g.rows.length)
    : [{ head: null, rows: kept.filter((r) => r.step.tab === tab && !r.job.duplicate) }];
  const none = !groups.some((g) => g.rows.length);
  const count = (id: Step["tab"]) => kept.filter((r) => r.step.tab === id).length;
  const used = new Set(rows.map((r) => tradeOf(r.job)).filter(Boolean));
  const current = rows.find((r) => r.job.id === open) ?? null;
  const following = rows.find((r) => r.step.tab === "you" && r.job.id !== open) ?? null;

  return (
    <div className={`desk${open ? " desk-open" : ""}`}>
      <div className="pagebar">
        <h1>Maintenance</h1>
        <span className="sp" />
        {desk.canEdit && (
          <button className="btn pri" onClick={() => setMaking(true)}>New work order</button>
        )}
      </div>

      {making && (
        <NewJob trades={desk.trades} onClose={() => setMaking(false)} onMade={() => void load()}
                open={rows.filter((r) => r.step.tab !== "done" && r.job.status !== "done").map(({ job }) => ({
                  id: job.id, unitId: job.unitId, title: jobTitle(job.summary, job.detail) }))}
                onOpen={choose} />
      )}
      {problem && <p className="desknote bad">{problem}</p>}

      <div className="deskbody">
        <div className="desklist">
          <div className="desktabs" role="tablist" aria-label="Repairs">
            {TABS.map((t) => (
              <button key={t.id} type="button" role="tab" aria-selected={!needle && tab === t.id}
                      className={!needle && tab === t.id ? "on" : ""}
                      onClick={() => { setTab(t.id); setQ(""); }}>
                {t.label}
                {t.id !== "done" && <span className="deskn">{count(t.id)}</span>}
              </button>
            ))}
          </div>
          <div className="deskfind">
            <input type="search" value={q} placeholder="Search address, tenant or problem"
                   aria-label="Search repairs" onChange={(e) => setQ(e.target.value)} />
            <select value={order} aria-label="Order" onChange={(e) => reorder(e.target.value as Order)}>
              {ORDERS.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
            </select>
            <select value={trade} aria-label="Trade" onChange={(e) => setTrade(e.target.value)}>
              <option value="">All trades</option>
              {desk.trades.filter((t) => used.has(t.id) || t.id === trade).map((t) => (
                <option key={t.id} value={t.id}>{t.label}</option>
              ))}
            </select>
            {desk.me && (
              <label className="deskmine">
                <input type="checkbox" checked={mineOnly} onChange={(e) => setMineOnly(e.target.checked)} />
                Assigned to me
              </label>
            )}
          </div>

          <ul className="deskrows">
            {groups.flatMap((g) => [
              g.head && (
                <li key={g.head} className="rowhead">{g.head} <span>{g.rows.length}</span></li>
              ),
              ...g.rows.map(({ job, step }) => (
              <li key={job.id}>
                <button type="button" className={`deskrow${job.id === open ? " on" : ""}`}
                        aria-current={job.id === open ? "true" : undefined}
                        onClick={() => choose(job.id)}>
                  <span className="drtop">
                    <span className="drtitle">{jobTitle(job.summary, job.detail)}</span>
                    {step.tab !== "done" && urgencyOf(job) <= 2 && (
                      <span className={`drflag u${urgencyOf(job)}`}>
                        {urgencyOf(job) === 1 ? "Emergency" : "Urgent"}
                      </span>
                    )}
                  </span>
                  <span className="drwhere">
                    {[job.where, job.tenant?.name].filter(Boolean).join(" · ") || "No address yet"}
                  </span>
                  <span className="drfoot">
                    <span className={`drstep t-${step.tab}`}>{step.say}{step.tab !== "done" && job.helpers.length > 0
                      && `, with ${job.helpers.map((h) => h.name).join(", ")}`}</span>
                    <span className="drwhen">
                      {timeAgo(step.tab === "done" ? job.completedAt ?? job.createdAt : job.createdAt)}
                    </span>
                  </span>
                </button>
              </li>
              )),
            ])}
            {none && (
              <li className="none">
                {needle || trade || mineOnly ? "Nothing matches that." : TABS.find((t) => t.id === tab)!.none}
              </li>
            )}
          </ul>
        </div>

        <div className="deskpane">
          {current ? (
            <JobPanel key={current.job.id} job={current.job} step={current.step} desk={desk}
                      reload={load} onBack={() => choose(null)}
                      onOpen={(id) => choose(id)}
                      nextUp={following ? {
                        id: following.job.id,
                        title: jobTitle(following.job.summary, following.job.detail),
                      } : null} />
          ) : (
            <div className="deskempty">
              <h2>{open ? "That work order is not on the list" : "Select a work order"}</h2>
              <p>
                {open
                  ? "It may have been completed some time ago. Search the address to find others there."
                  : "Each one shows its next step. Emergencies are always listed first."}
              </p>
              {following && !open && (
                <button className="btn pri" onClick={() => choose(following.job.id)}>
                  Open the first one
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

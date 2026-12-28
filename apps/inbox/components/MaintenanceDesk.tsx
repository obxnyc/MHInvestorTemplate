"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { timeAgo } from "@/lib/format";
import {
  byDesk, jobTitle, nextStep, tradeFromText, urgencyOf, type DeskVendor, type Step,
} from "@/lib/desk";
import type { DeskRow } from "@/app/api/maintenance/route";
import NewJob from "@/components/NewJob";
import JobPanel from "@/components/JobPanel";

export type Trade = { id: string; label: string };
export type StaffPerson = { id: string; name: string; sub: string };
export type Desk = {
  jobs: DeskRow[]; trades: Trade[]; vendors: DeskVendor[];
  staff: StaffPerson[]; canEdit: boolean;
};

export const TABS: { id: Step["tab"]; label: string; none: string }[] = [
  { id: "you", label: "Needs you", none: "Nothing needs you right now." },
  { id: "waiting", label: "Under way", none: "Nobody is out on a repair at the moment." },
  { id: "done", label: "Finished", none: "No finished repairs yet." },
];

/** Refreshed this often, and whenever the window is looked at again. */
const EVERY = 45_000;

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
  const [making, setMaking] = useState(false);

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
      .sort((a, b) => (a.step.tab === "done" && b.step.tab === "done"
        ? (b.job.completedAt ?? "").localeCompare(a.job.completedAt ?? "")
        : byDesk(now)(a.job, b.job)));
  }, [desk]);

  /* THE LIST FOLLOWS THE OPEN JOB. A repair saved as under way used to drop
     out of Needs you with nothing to show where it had gone. Only when the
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
  const needle = q.trim().toLowerCase();
  const matches = (j: DeskRow) =>
    (!trade || tradeOf(j) === trade)
    && (!needle || [jobTitle(j.summary, j.detail), j.where, j.tenant?.name, j.who, j.detail]
      .some((x) => x?.toLowerCase().includes(needle)));

  const kept = rows.filter((r) => matches(r.job));
  /* Searching looks everywhere: somebody typing a name does not know which
     tab it is on, which is the reason they are typing. */
  const shown = needle ? kept : kept.filter((r) => r.step.tab === tab);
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
          <button className="btn pri" onClick={() => setMaking(true)}>New job</button>
        )}
      </div>

      {making && (
        <NewJob trades={desk.trades} onClose={() => setMaking(false)} onMade={() => void load()} />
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
            <select value={trade} aria-label="Kind of work" onChange={(e) => setTrade(e.target.value)}>
              <option value="">All work</option>
              {desk.trades.filter((t) => used.has(t.id) || t.id === trade).map((t) => (
                <option key={t.id} value={t.id}>{t.label}</option>
              ))}
            </select>
          </div>

          <ul className="deskrows">
            {shown.map(({ job, step }) => (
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
                    <span className={`drstep t-${step.tab}`}>{step.say}</span>
                    <span className="drwhen">
                      {timeAgo(step.tab === "done" ? job.completedAt ?? job.createdAt : job.createdAt)}
                    </span>
                  </span>
                </button>
              </li>
            ))}
            {!shown.length && (
              <li className="none">
                {needle || trade ? "Nothing matches that." : TABS.find((t) => t.id === tab)!.none}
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
              <h2>{open ? "That repair is not on the list" : "Pick a repair to start"}</h2>
              <p>
                {open
                  ? "It may have been finished some time ago. Search for the address to find others there."
                  : "Each one shows the next thing to do. Work down Needs you from the top; the most urgent is first."}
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

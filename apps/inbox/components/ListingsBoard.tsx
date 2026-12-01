"use client";

import { useEffect, useMemo, useState } from "react";
import { CLASS_LABEL, UNIT_WORD, describeBox, type BuyBox } from "@/lib/buybox";
import { SOURCE_LABEL } from "@/lib/listings";

/**
 * Every listing the alert inbox has seen, newest first, the ones that fit a
 * buy box marked as such -- with the email ledger underneath, so "nothing
 * came in" and "the reader broke" are never the same blank screen.
 */

type Row = {
  id: string; url: string; source: string; title: string | null; asset_class: string | null;
  price: number | null; units: number | null; acres: number | null; address: string | null;
  city: string | null; state: string | null; occupancy: number | null; summary: string | null;
  broker_name: string | null; broker_firm: string | null; matched_boxes: string[]; match_note: string | null;
  status: string; alerted_at: string | null; alert_detail: string | null; times_seen: number;
  first_seen: string; last_seen: string;
};
type Email = { id: string; from_addr: string | null; subject: string | null; status: string; detail: string | null; listings: number; matched: number; created_at: string };

const STATUS: [string, string][] = [["new", "New"], ["watching", "Watching"], ["pursuing", "Pursuing"], ["pass", "Pass"]];
const money = (n: number | null) => (n == null ? "price not listed" : n >= 1e6 ? `$${(n / 1e6).toFixed(2).replace(/\.?0+$/, "")}M` : `$${Math.round(n / 1e3)}K`);
function ago(iso: string) {
  const m = (Date.now() - new Date(iso).getTime()) / 60000;
  if (m < 60) return `${Math.max(1, Math.round(m))} min ago`;
  if (m < 1440) return `${Math.round(m / 60)} h ago`;
  return `${Math.round(m / 1440)} d ago`;
}

async function call(url: string, method: string, body?: unknown) {
  const r = await fetch(url, { method, headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined, cache: "no-store" });
  const t = await r.text();
  try { return { ok: r.ok, j: JSON.parse(t) as Record<string, unknown> }; }
  catch { return { ok: false, j: { error: `The server answered ${r.status} and not with data.` } as Record<string, unknown> }; }
}

export default function ListingsBoard() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [emails, setEmails] = useState<Email[]>([]);
  const [boxes, setBoxes] = useState<BuyBox[]>([]);
  const [phones, setPhones] = useState<string[]>([]);
  const [alertsOn, setAlertsOn] = useState(true);
  const [textingReady, setTextingReady] = useState(false);
  const [admin, setAdmin] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [onlyMatches, setOnlyMatches] = useState(true);
  const [status, setStatus] = useState<string | null>(null);
  const [mode, setMode] = useState<null | "setup" | "paste">(null);

  async function load() {
    const { ok, j } = await call("/api/listings", "GET");
    if (!ok) { setErr(String(j.error)); return; }
    setRows(j.listings as Row[]); setEmails(j.emails as Email[]);
    setPhones(j.phones as string[]); setAlertsOn(Boolean(j.alertsOn));
    setTextingReady(Boolean(j.textingReady)); setAdmin(Boolean(j.admin));
    const bb = await call("/api/buy-boxes", "GET");
    if (bb.ok) setBoxes(bb.j.boxes as BuyBox[]);
  }
  useEffect(() => { load().catch((e) => setErr(String(e))); }, []);

  const byId = useMemo(() => new Map(boxes.map((b) => [b.id, b])), [boxes]);
  const list = useMemo(() => (rows ?? []).filter((r) =>
    (!onlyMatches || r.matched_boxes.length > 0) && (!status || r.status === status)), [rows, onlyMatches, status]);
  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    for (const r of rows ?? []) if (!onlyMatches || r.matched_boxes.length) c[r.status] = (c[r.status] ?? 0) + 1;
    return c;
  }, [rows, onlyMatches]);
  const lastEmail = emails[0];
  const broken = emails.slice(0, 5).filter((e) => e.status === "failed").length;

  async function setRowStatus(r: Row, s: string) {
    const { ok, j } = await call("/api/listings", "PATCH", { id: r.id, status: s });
    if (!ok) { setErr(String(j.error)); return; }
    setRows((all) => (all ?? []).map((x) => (x.id === r.id ? { ...x, status: s } : x)));
  }

  if (err && !rows) return <div className="pk-shell"><p className="pk-err">{err}</p></div>;

  return (
    <div className="pk-shell li-shell">
      <header className="pk-head">
        <div className="pk-title">
          <h1>Listings</h1>
          <p>
            {rows ? `${(rows ?? []).filter((r) => r.matched_boxes.length).length} fit a buy box, of ${rows.length} seen` : "Loading…"}
            {lastEmail ? ` · last alert ${ago(lastEmail.created_at)}` : " · no alert emails yet"}
            {!phones.length || !alertsOn || !textingReady ? " · texts are off" : ` · texting ${phones.length === 1 ? phones[0] : `${phones.length} numbers`}`}
          </p>
        </div>
        <button className="pk-export" onClick={() => setMode("paste")}>Paste a listing</button>
        <button className="pk-primary pk-big" onClick={() => setMode("setup")}>Alert setup</button>
      </header>
      {broken ? <p className="pk-err">{broken} of the last 5 alert emails could not be read. Open Alert setup to see why.</p> : null}

      <div className="pk-filters">
        <div className="pk-seg" role="group" aria-label="Which listings">
          <button className={onlyMatches ? "on" : ""} onClick={() => setOnlyMatches(true)}>Fits a buy box</button>
          <button className={!onlyMatches ? "on" : ""} onClick={() => setOnlyMatches(false)}>Everything seen</button>
        </div>
        <div className="pk-stages li-stat" role="group" aria-label="Status">
          <button className={!status ? "on" : ""} onClick={() => setStatus(null)}><span>All</span></button>
          {STATUS.map(([k, l]) => (
            <button key={k} className={status === k ? "on" : ""} onClick={() => setStatus(status === k ? null : k)}><span>{l}</span><b>{counts[k] ?? 0}</b></button>
          ))}
        </div>
      </div>

      <ul className="li-list" aria-label="Listings">
        {!rows ? <li className="pk-row pk-ghost" /> : null}
        {rows && !list.length ? (
          <li className="bk-empty">
            {rows.length ? <p>Nothing here with these filters.</p> : (
              <>
                <h2>No listings yet</h2>
                <p>Set up the alert inbox under <b>Alert setup</b>. It takes about five minutes, once. Or paste an alert email under <b>Paste a listing</b> to see how it reads.</p>
              </>
            )}
          </li>
        ) : null}
        {list.map((r) => {
          const u = UNIT_WORD[r.asset_class ?? ""] ?? "units";
          const fits = r.matched_boxes.map((id) => byId.get(id)).filter(Boolean) as BuyBox[];
          return (
            <li key={r.id} className={`li-card${fits.length ? " fit" : ""}${r.status === "pass" ? " passed" : ""}`}>
              <div className="li-top">
                <div className="li-main">
                  <a className="li-title" href={r.url} target="_blank" rel="noreferrer">{r.title ?? "Untitled listing"} ↗</a>
                  <span className="li-where">{[r.address, r.city, r.state].filter(Boolean).join(", ") || "Location not given"}</span>
                </div>
                <span className="li-src">{SOURCE_LABEL[r.source] ?? r.source}<br /><span className="pk-faint">{ago(r.first_seen)}{r.times_seen > 1 ? ` · seen ${r.times_seen}×` : ""}</span></span>
              </div>
              <div className="li-nums">
                <span><b>{money(r.price)}</b></span>
                {r.units != null ? <span><b>{r.units}</b> {u}</span> : null}
                {r.price != null && r.units ? <span><b>{money(r.price / r.units)}</b> per {u.replace(/s$/, "")}</span> : null}
                {r.acres != null ? <span><b>{r.acres}</b> ac</span> : null}
                {r.occupancy != null ? <span><b>{r.occupancy}%</b> occupied</span> : null}
                <span className="pk-faint">{CLASS_LABEL[r.asset_class ?? ""] ?? "kind not clear"}</span>
              </div>
              {r.summary ? <p className="li-sum">{r.summary}</p> : null}
              {fits.length ? (
                <p className="li-fit">Fits: {fits.map((b) => `${CLASS_LABEL[b.asset_class]}${b.area ? `, ${b.area}` : ""}`).join(" · ")}
                  {r.match_note && /not given/.test(r.match_note) ? <span className="pk-faint"> · {r.match_note}</span> : null}
                  {r.alerted_at ? <span className="pk-faint"> · {r.alert_detail ?? "texted"}</span> : null}</p>
              ) : null}
              {r.broker_name || r.broker_firm ? <p className="pk-faint li-broker">Listed by {[r.broker_name, r.broker_firm].filter(Boolean).join(", ")}</p> : null}
              <div className="li-acts">
                {STATUS.slice(1).map(([k, l]) => (
                  <button key={k} className={r.status === k ? "on" : ""} onClick={() => setRowStatus(r, r.status === k ? "new" : k)}>{l}</button>
                ))}
              </div>
            </li>
          );
        })}
      </ul>

      {mode === "setup" ? (
        <AlertSetup admin={admin} phones={phones} alertsOn={alertsOn} textingReady={textingReady} emails={emails} boxes={boxes}
          onClose={() => setMode(null)} onSaved={(p, on) => { setPhones(p); setAlertsOn(on); }} />
      ) : null}
      {mode === "paste" ? <PasteListing onClose={() => setMode(null)} onDone={() => load()} /> : null}
    </div>
  );
}

function Shell({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  return (
    <div className="bk-scrim" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="bk-modal wide" role="dialog" aria-label={title}>
        <div className="pk-panelhead"><div><h2>{title}</h2></div><button className="pk-x" onClick={onClose} aria-label="Close">×</button></div>
        <div className="pk-panelbody">{children}</div>
      </div>
    </div>
  );
}

function AlertSetup({ admin, phones, alertsOn, textingReady, emails, boxes, onClose, onSaved }: {
  admin: boolean; phones: string[]; alertsOn: boolean; textingReady: boolean; emails: Email[]; boxes: BuyBox[];
  onClose: () => void; onSaved: (p: string[], on: boolean) => void;
}) {
  const [p, setP] = useState(phones.join(", "));
  const [on, setOn] = useState(alertsOn);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  async function save() {
    setErr(null); setMsg(null);
    const { ok, j } = await call("/api/listings", "PUT", { phones: p.split(/[,;\n]/), alertsOn: on });
    if (!ok) { setErr(String(j.error)); return; }
    onSaved(j.phones as string[], Boolean(j.alertsOn)); setMsg("Saved.");
  }
  async function copyScript() {
    setErr(null);
    const { ok, j } = await call("/api/listings?script=1", "GET");
    if (!ok) { setErr(String(j.error)); return; }
    try { await navigator.clipboard.writeText(String(j.script)); setCopied(true); }
    catch { setErr("The browser would not copy. Try again from a desktop browser."); }
  }
  const active = boxes.filter((b) => b.active);

  return (
    <Shell title="Alert setup" onClose={onClose}>
      <section><h3>1 · Save searches on each site</h3>
        <p className="li-p">On Crexi, LoopNet, Zillow, Realtor.com and MobileHomeParkStore, save a search for what you buy and turn on <b>instant</b> email alerts (not daily). Use the Gmail address you&rsquo;ll connect below.</p>
      </section>
      <section><h3>2 · Connect that Gmail</h3>
        {admin ? (
          <>
            <ol className="li-steps">
              <li><button className="pk-export" onClick={copyScript}>{copied ? "Copied ✓" : "Copy the script"}</button></li>
              <li>Open <a href="https://script.google.com/home/projects/create" target="_blank" rel="noreferrer">script.google.com</a> while signed in to that Gmail. A new project opens.</li>
              <li>Select everything in the editor, paste over it, and press the save icon.</li>
              <li>In the function menu at the top choose <b>install</b>, press <b>Run</b>, and allow access when Google asks.</li>
            </ol>
            <p className="pk-faint">It checks the inbox every five minutes, sends new alerts here, and labels each one <b>deal-alerts-done</b>. To send any other email in, give it the label <b>deal-alerts</b>.</p>
          </>
        ) : <p className="pk-faint">An admin connects the Gmail: the script carries a key only admins can see.</p>}
      </section>
      <section><h3>3 · Who gets the texts</h3>
        <input id="li-phones" className="pk-search bl-subject" value={p} onChange={(e) => setP(e.target.value)} placeholder="Phone numbers, separated by commas" />
        <label className="bl-optout"><input id="li-on" type="checkbox" checked={on} onChange={(e) => setOn(e.target.checked)} /><span>Text me listings that fit a buy box</span></label>
        {!textingReady ? <p className="pk-err">Texting is not set up on this deployment, so nothing will be texted until it is.</p> : null}
        {err ? <p className="pk-err">{err}</p> : null}
        {msg ? <p className="bk-ok">{msg}</p> : null}
        <button className="pk-primary" onClick={save}>Save</button>
      </section>
      <section><h3>What gets texted</h3>
        {active.length ? <pre className="bl-preview">{active.map(describeBox).join("\n")}</pre>
          : <p className="pk-err">No buy boxes are in use, so nothing will match. Add them on the Buy boxes tab.</p>}
        <p className="pk-faint">A listing that leaves out a number (no price, no lot count) still matches, and the text says what was not given.</p>
      </section>
      <section><h3>Last alert emails</h3>
        {!emails.length ? <p className="pk-faint">None yet.</p> : (
          <ul className="li-ledger">
            {emails.map((e) => (
              <li key={e.id} className={`li-e-${e.status}`}>
                <span className="li-dot" />
                <span><b>{e.subject ?? "(no subject)"}</b>
                  <span className="pk-faint">{ago(e.created_at)} · {e.status === "read" ? `${e.listings} listings, ${e.matched} fit` : e.status === "none" ? (e.detail ?? "nothing in it") : `could not read: ${e.detail ?? "unknown"}`}</span></span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </Shell>
  );
}

function PasteListing({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [res, setRes] = useState<string | null>(null);
  return (
    <Shell title="Paste a listing" onClose={onClose}>
      <p className="li-p">Paste a whole alert email, a Facebook or Craigslist post, or a listing page&rsquo;s text with its link. It&rsquo;s read the same way the inbox is, and kept, but not texted.</p>
      <textarea id="li-paste" className="bk-text" rows={12} value={text} onChange={(e) => setText(e.target.value)} placeholder="Paste here" />
      {err ? <p className="pk-err">{err}</p> : null}
      {res ? <p className="bk-ok">{res}</p> : null}
      <button className="pk-primary" disabled={!text.trim() || busy} onClick={async () => {
        setBusy(true); setErr(null); setRes(null);
        const { ok, j } = await call("/api/listings/inbound", "POST", { paste: text });
        setBusy(false);
        if (!ok) { setErr(String(j.error)); return; }
        setRes(j.already ? "Already read this one." : `Read ${j.listings ?? 0} listing${j.listings === 1 ? "" : "s"}: ${j.new ?? 0} new, ${j.matched ?? 0} fit a buy box.`);
        onDone();
      }}>{busy ? "Reading…" : "Read it"}</button>
    </Shell>
  );
}

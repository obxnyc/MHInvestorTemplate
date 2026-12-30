"use client";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase-client";
import { TEMPLATES, TYPE_LABEL } from "@/lib/project-templates";
import { STAGE_LABEL, type Stage } from "@/lib/projects";
import { useLang } from "@/components/useLang";
import { LANG_NAME, LANGS } from "@/lib/say";
import { p } from "@/lib/say-projects";

type Row = {
  id: string; code: string; title: string; type: keyof typeof TYPE_LABEL; stage: Stage;
  crew: string | null; budget_cents: number | null; created_at: string;
  properties: { name: string | null; address: string | null } | null;
  units: { label: string | null } | null;
  done: number; total: number; skipped: number; notesWaiting: number; oldestNoteAt: string | null;
};

const minutesAgo = (iso: string) => Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
const waited = (m: number) => (m < 60 ? `${m} min` : m < 1440 ? `${Math.round(m / 60)} h` : `${Math.round(m / 1440)} d`);

export default function ProjectsBoard({ canStart }: { canStart: boolean }) {
  const [lang, setLang] = useLang();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [closed, setClosed] = useState(false);
  const [making, setMaking] = useState(false);
  const [crews, setCrews] = useState<string[]>([]);

  const load = useCallback(async () => {
    setFailed(null);
    try {
      const r = await fetch(`/api/projects${closed ? "?closed=1" : ""}`, { cache: "no-store" });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error ?? `status ${r.status}`);
      setRows(j.projects);
      setCrews(j.crews ?? []);
    } catch (e) {
      setFailed(e instanceof Error ? e.message : String(e));
    }
  }, [closed]);
  useEffect(() => { load(); }, [load]);

  return (
    <div className="pj">
      <div className="pjhead">
        <h1>{p(lang, "projects")}</h1>
        <div className="pjlang" role="group" aria-label="Language">
          {LANGS.map((l) => (
            <button key={l} type="button" className={l === lang ? "on" : ""} onClick={() => setLang(l)}>{LANG_NAME[l]}</button>
          ))}
        </div>
      </div>

      <div className="pjtabs">
        <button type="button" className={!closed ? "on" : ""} onClick={() => setClosed(false)}>Open</button>
        <button type="button" className={closed ? "on" : ""} onClick={() => setClosed(true)}>Closed</button>
        {canStart ? <button type="button" className="btn pri pjnew" onClick={() => setMaking(true)}>{p(lang, "newProject")}</button> : null}
      </div>

      {making ? <NewProject crews={crews} onDone={(id) => { setMaking(false); if (id) location.href = `/projects/${id}`; }} /> : null}

      {failed ? (
        <div className="pjalert" role="alert">{p(lang, "couldNotLoad")} ({failed}) <button type="button" className="btn" onClick={load}>{p(lang, "tryAgain")}</button></div>
      ) : rows === null ? (
        <p className="pjmuted">{p(lang, "loading")}</p>
      ) : rows.length === 0 ? (
        <p className="pjmuted">{p(lang, "noProjects")}</p>
      ) : (
        <ul className="pjlist">
          {rows.map((r) => {
            const pct = r.total ? Math.round((r.done / r.total) * 100) : 0;
            return (
              <li key={r.id}>
                <Link href={`/projects/${r.id}`} className="pjcard">
                  <div className="pjrow">
                    <span className="pjtitle">{r.title}</span>
                    <span className={`pjstage s-${r.stage}`}>{STAGE_LABEL[r.stage][lang]}</span>
                  </div>
                  <div className="pjsub">
                    {r.code} · {TYPE_LABEL[r.type][lang]}{r.crew ? ` · ${r.crew}` : ""}
                  </div>
                  <div className="pjmeter" aria-label={`${r.done} of ${r.total}`}><i style={{ width: `${pct}%` }} /></div>
                  <div className="pjsub">{r.done} / {r.total}{r.budget_cents !== null ? ` · $${(r.budget_cents / 100).toLocaleString()}` : ""}</div>
                  {r.notesWaiting ? (
                    <div className="pjalert">
                      {r.notesWaiting} {p(lang, "voiceNote").toLowerCase()} · {p(lang, "notAcknowledged").toLowerCase()}
                      {r.oldestNoteAt ? ` · ${waited(minutesAgo(r.oldestNoteAt))}` : ""}
                    </div>
                  ) : null}
                  {r.skipped ? <div className="pjwarn">{r.skipped} × {p(lang, "cantDo").toLowerCase()}</div> : null}
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

type Place = { id: string; name: string | null; address: string | null };
type Home = { id: string; label: string | null; property_id: string };

const OTHER = "__other__";

function NewProject({ crews, onDone }: { crews: string[]; onDone: (id: string | null) => void }) {
  const [places, setPlaces] = useState<Place[]>([]);
  const [homes, setHomes] = useState<Home[]>([]);
  const [propertyId, setPropertyId] = useState("");
  const [unitId, setUnitId] = useState("");
  const [template, setTemplate] = useState(TEMPLATES[0].id);
  const [crew, setCrew] = useState("");
  const [otherCrew, setOtherCrew] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const db = supabaseBrowser();
    db.from("properties").select("id, name, address").order("name").then(({ data }) => setPlaces(data ?? []));
  }, []);
  useEffect(() => {
    setUnitId("");
    if (!propertyId) { setHomes([]); return; }
    supabaseBrowser().from("units").select("id, label, property_id").eq("property_id", propertyId).order("label")
      .then(({ data }) => setHomes(data ?? []));
  }, [propertyId]);

  const sorted = useMemo(() => places.filter((x) => x.name || x.address), [places]);

  async function create() {
    setBusy(true); setError(null);
    try {
      const r = await fetch("/api/projects", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ propertyId, unitId: unitId || null, template, crew: crew === OTHER ? otherCrew : crew }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error ?? `status ${r.status}`);
      onDone(j.id);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  }

  return (
    <div className="pjform">
      <label htmlFor="pj-prop">Property
        <select id="pj-prop" value={propertyId} onChange={(e) => setPropertyId(e.target.value)}>
          <option value="">Choose…</option>
          {sorted.map((x) => <option key={x.id} value={x.id}>{x.name || x.address}</option>)}
        </select>
      </label>
      {homes.length ? (
        <label htmlFor="pj-unit">Home or lot
          <select id="pj-unit" value={unitId} onChange={(e) => setUnitId(e.target.value)}>
            <option value="">The whole property</option>
            {homes.map((h) => <option key={h.id} value={h.id}>{h.label}</option>)}
          </select>
        </label>
      ) : null}
      <label htmlFor="pj-tpl">Kind of project
        <select id="pj-tpl" value={template} onChange={(e) => setTemplate(e.target.value)}>
          {TEMPLATES.map((t) => <option key={t.id} value={t.id}>{TYPE_LABEL[t.type].en}: {t.en}</option>)}
        </select>
      </label>
      <label htmlFor="pj-crew">Crew
        <select id="pj-crew" value={crew} onChange={(e) => setCrew(e.target.value)}>
          <option value="">Not decided yet</option>
          {crews.map((c) => <option key={c} value={c}>{c}</option>)}
          <option value={OTHER}>Other…</option>
        </select>
      </label>
      {crew === OTHER ? (
        <label htmlFor="pj-crew-other">Crew name
          <input id="pj-crew-other" value={otherCrew} onChange={(e) => setOtherCrew(e.target.value)} placeholder="Luis's crew" />
        </label>
      ) : null}
      {error ? <p className="pjalert" role="alert">{error}</p> : null}
      <div className="pjformbtns">
        <button type="button" className="btn" onClick={() => onDone(null)} disabled={busy}>Cancel</button>
        <button type="button" className="btn pri" onClick={create} disabled={busy || !propertyId || (crew === OTHER && !otherCrew.trim())}>
          {busy ? "Starting…" : "Start project"}
        </button>
      </div>
    </div>
  );
}

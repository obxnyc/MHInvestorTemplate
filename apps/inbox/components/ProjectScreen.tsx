"use client";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase-client";
import { useLang } from "@/components/useLang";
import { LANG_NAME, LANGS, type Lang } from "@/lib/say";
import { p } from "@/lib/say-projects";
import { PHASE_LABEL, TYPE_LABEL, type Phase } from "@/lib/project-templates";
import { STAGE_LABEL, STAGES, type Stage } from "@/lib/projects";

/* ------------------------------------------------------------------ data */

type Item = {
  id: string; phase: Phase; sort: number; label_en: string; label_es: string;
  help_en: string | null; help_es: string | null; needs_photo: boolean;
  done_at: string | null; done_by: string | null; skipped_reason: string | null; note: string | null;
};
type Media = { id: string; item_id: string | null; room: string | null; stage: string; kind: "photo" | "video"; url: string | null; taken_by: string | null; taken_at: string };
type ScopeLine = { trade?: string; description?: string; qty?: number | null; unit?: string | null };
type Note = {
  id: string; kind: "voice" | "text"; room: string | null; transcript: string | null; lang: string | null;
  english: string | null; suggestion: { summary?: string; lines?: ScopeLine[] } | null; url: string | null;
  author: string | null; created_at: string; ack_by: string | null; ack_at: string | null; outcome: string | null;
};
type Room = { id: string; name: string; length_in: number | null; width_in: number | null; height_in: number | null };
type Data = {
  project: {
    id: string; code: string; title: string; type: keyof typeof TYPE_LABEL; stage: Stage; crew: string | null;
    budget_cents: number | null; key_location: string | null; key_confirmed_by: string | null; key_confirmed_at: string | null;
    properties: { name: string | null; address: string | null } | null; units: { label: string | null } | null;
  };
  items: Item[]; media: Media[]; notes: Note[]; scope: (ScopeLine & { id: string })[]; rooms: Room[];
  officePhone: string | null; names: Record<string, string>;
  me: { id: string; role: string; desk: boolean; scopes: boolean; approves: boolean };
};

const PHASES: Phase[] = ["pre", "during", "post"];
const MEDIA_STAGE: Record<Phase, string> = { pre: "before", during: "during", post: "after" };
const DEFAULT_ROOMS = ["Kitchen", "Living room", "Bath 1", "Bedroom 1", "Exterior"];

const label = (i: Item, lang: Lang) => (lang === "es" ? i.label_es : i.label_en);
const helpOf = (i: Item | null, lang: Lang) => (i ? (lang === "es" ? i.help_es : i.help_en) : null);
const when = (iso: string) => new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

async function send(url: string, method: string, body?: unknown) {
  const r = await fetch(url, {
    method, headers: body ? { "content-type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error ?? `status ${r.status}`);
  return j;
}

/** Straight from the phone to storage, then filed. Nothing is reported saved
 *  until the server has said it filed it. */
async function uploadFile(projectId: string, file: Blob, type: string): Promise<{ path: string; kind: string }> {
  const ticket = await send(`/api/projects/${projectId}/upload`, "POST", { type, bytes: file.size });
  const { error } = await supabaseBrowser().storage.from("attachments")
    .uploadToSignedUrl(ticket.path, ticket.token, file, { contentType: type });
  if (error) throw new Error(error.message);
  return { path: ticket.path, kind: ticket.kind };
}

/* ---------------------------------------------------------------- screen */

export default function ProjectScreen({ id }: { id: string }) {
  const [lang, setLang] = useLang();
  const [data, setData] = useState<Data | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [view, setView] = useState<"steps" | "overview" | null>(null);
  const [sheet, setSheet] = useState<null | "help" | "voice" | "camera">(null);
  const [toast, setToast] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const r = await fetch(`/api/projects/${id}`, { cache: "no-store" });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error ?? `status ${r.status}`);
      setData(j); setFailed(null);
    } catch (e) {
      setFailed(e instanceof Error ? e.message : String(e));
    }
  }, [id]);
  useEffect(() => { load(); }, [load]);

  // Whoever writes the scope sees the overview first; everybody else the next step.
  const shown = view ?? (data?.me.scopes ? "overview" : "steps");

  const ordered = useMemo(() => {
    const items = data?.items ?? [];
    return PHASES.flatMap((ph) => items.filter((i) => i.phase === ph).sort((a, b) => a.sort - b.sort));
  }, [data]);
  const current = ordered.find((i) => !i.done_at && !i.skipped_reason) ?? null;

  const flash = (s: string) => { setToast(s); setTimeout(() => setToast(null), 3500); };

  if (failed && !data) {
    return (
      <div className="pj"><p className="pjalert" role="alert">{p(lang, "couldNotLoad")} ({failed})</p>
        <button type="button" className="btn" onClick={load}>{p(lang, "tryAgain")}</button></div>
    );
  }
  if (!data) return <div className="pj"><p className="pjmuted">{p(lang, "loading")}</p></div>;

  const pr = data.project;
  return (
    <div className="pj pjscreen">
      <div className="pjhead">
        <div className="pjheadtext">
          <Link href="/projects" className="pjback">‹ {p(lang, "projects")}</Link>
          <h1>{pr.title}</h1>
          <div className="pjsub">{pr.code} · {TYPE_LABEL[pr.type][lang]}{pr.crew ? ` · ${pr.crew}` : ""}</div>
        </div>
        <div className="pjlang" role="group" aria-label="Language">
          {LANGS.map((l) => (
            <button key={l} type="button" className={l === lang ? "on" : ""} onClick={() => setLang(l)}>{LANG_NAME[l]}</button>
          ))}
        </div>
      </div>

      <div className="pjtrack">
        {PHASES.map((ph) => {
          const items = ordered.filter((i) => i.phase === ph);
          const done = items.length > 0 && items.every((i) => i.done_at || i.skipped_reason);
          const now = current?.phase === ph;
          return <span key={ph} className={now ? "now" : done ? "done" : ""}>{PHASE_LABEL[ph][lang]}</span>;
        })}
      </div>

      <KeyCard data={data} lang={lang} onSaved={load} />

      <div className="pjtabs">
        <button type="button" className={shown === "steps" ? "on" : ""} onClick={() => setView("steps")}>{p(lang, "stepByStep")}</button>
        <button type="button" className={shown === "overview" ? "on" : ""} onClick={() => setView("overview")}>{p(lang, "overview")}</button>
      </div>

      {shown === "steps"
        ? <StepView data={data} lang={lang} ordered={ordered} current={current} reload={load} flash={flash} openCamera={() => setSheet("camera")} />
        : <Overview data={data} lang={lang} ordered={ordered} reload={load} flash={flash} />}

      {toast ? <div className="pjtoast" role="status">{toast}</div> : null}

      <nav className="pjbar" aria-label="Tools">
        <button type="button" onClick={() => setSheet("camera")}><Icon name="cam" />{p(lang, "camera")}</button>
        <button type="button" onClick={() => setSheet("voice")}><Icon name="mic" />{p(lang, "voiceNote")}</button>
        <button type="button" onClick={() => setSheet("help")}><Icon name="help" />{p(lang, "help")}</button>
        {data.officePhone
          ? <a className="call" href={`tel:${data.officePhone}`}><Icon name="phone" />{p(lang, "callOffice")}</a>
          : <button type="button" className="call" onClick={() => flash(p(lang, "noOfficePhone"))}><Icon name="phone" />{p(lang, "callOffice")}</button>}
      </nav>

      {sheet ? <div className="pjscrim" onClick={() => setSheet(null)} /> : null}
      {sheet === "help" ? (
        <Sheet title={p(lang, "helpTitle")} lang={lang} onClose={() => setSheet(null)}>
          {current ? <p className="pjhelpstep">{label(current, lang)}</p> : null}
          <p>{helpOf(current, lang) ?? p(lang, "helpGeneral")}</p>
          {data.officePhone
            ? <a className="pjbig" href={`tel:${data.officePhone}`}>{p(lang, "callOffice")}</a>
            : <p className="pjmuted">{p(lang, "noOfficePhone")}</p>}
          <button type="button" className="pjbig2" onClick={() => setSheet("voice")}>{p(lang, "voiceNote")}</button>
        </Sheet>
      ) : null}
      {sheet === "camera" ? (
        <CameraSheet data={data} lang={lang} current={current} onClose={() => setSheet(null)}
                     onSaved={() => { setSheet(null); flash(p(lang, "uploaded")); load(); }} />
      ) : null}
      {sheet === "voice" ? (
        <VoiceSheet projectId={id} lang={lang} current={current} onClose={() => setSheet(null)}
                    onSent={() => { setSheet(null); flash(p(lang, "noteSent")); load(); }} />
      ) : null}
    </div>
  );
}

/* --------------------------------------------------------------- the key */

function KeyCard({ data, lang, onSaved }: { data: Data; lang: Lang; onSaved: () => void }) {
  const [editing, setEditing] = useState(false);
  const [where, setWhere] = useState(data.project.key_location ?? "");
  const [error, setError] = useState<string | null>(null);
  const pr = data.project;

  async function save() {
    try {
      await send(`/api/projects/${pr.id}`, "PATCH", { action: "key", keyLocation: where });
      setEditing(false); setError(null); onSaved();
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  }

  return (
    <div className="pjc pjkey">
      <div className="pjlbl">{p(lang, "key")}</div>
      {editing ? (
        <div className="pjinline">
          <input id="pj-key" aria-label={p(lang, "keyWhere")} value={where} onChange={(e) => setWhere(e.target.value)} />
          <button type="button" className="btn pri" onClick={save}>{p(lang, "save")}</button>
          <button type="button" className="btn" onClick={() => setEditing(false)}>{p(lang, "cancel")}</button>
        </div>
      ) : (
        <div className="pjrow">
          <span className="pjtitle">{pr.key_location || "—"}</span>
          <button type="button" className="btn" onClick={() => setEditing(true)}>{p(lang, "change")}</button>
        </div>
      )}
      <div className="pjsub">
        {pr.key_confirmed_at
          ? p(lang, "confirmedBy", { name: data.names[pr.key_confirmed_by ?? ""] ?? "—", when: when(pr.key_confirmed_at) })
          : p(lang, "notConfirmed")}
      </div>
      {error ? <p className="pjalert" role="alert">{error}</p> : null}
    </div>
  );
}

/* ------------------------------------------------------ one step at a time */

function StepView({ data, lang, ordered, current, reload, flash, openCamera }: {
  data: Data; lang: Lang; ordered: Item[]; current: Item | null;
  reload: () => void; flash: (s: string) => void; openCamera: () => void;
}) {
  const [why, setWhy] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!current) {
    return (
      <div className="pjc pjdone">
        <p className="pjtitle">{p(lang, "allDone")}</p>
        <p className="pjmuted">{p(lang, "allDoneBody")}</p>
      </div>
    );
  }
  const n = ordered.indexOf(current) + 1;
  const photos = data.media.filter((m) => m.item_id === current.id);
  const help = helpOf(current, lang);

  async function done() {
    if (current!.needs_photo && !photos.length) { setError(p(lang, "photoFirst")); return; }
    setBusy(true); setError(null);
    try {
      await send(`/api/projects/${data.project.id}/items/${current!.id}`, "PATCH", { done: true });
      reload();
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    setBusy(false);
  }
  async function cant() {
    setBusy(true); setError(null);
    try {
      await send(`/api/projects/${data.project.id}/items/${current!.id}`, "PATCH", { skippedReason: why });
      setWhy(null); flash(p(lang, "noteSent")); reload();
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    setBusy(false);
  }

  return (
    <div className="pjstep">
      <div className="pjstepn">
        <span>{PHASE_LABEL[current.phase][lang]} · {p(lang, "step", { n, total: ordered.length })}</span>
      </div>
      <div className="pjdots" aria-hidden="true">
        {ordered.map((i) => <i key={i.id} className={i.id === current.id ? "n" : i.done_at ? "d" : i.skipped_reason ? "s" : ""} />)}
      </div>
      <h2 className="pjinstr">{label(current, lang)}</h2>
      {help ? <p className="pjhow">{help}</p> : null}

      {current.needs_photo ? (
        <button type="button" className="pjshot" onClick={openCamera}>
          {photos.length ? (
            <span className="pjthumbs">
              {photos.slice(0, 4).map((m) => m.kind === "photo" && m.url
                // eslint-disable-next-line @next/next/no-img-element
                ? <img key={m.id} src={m.url} alt="" />
                : <span key={m.id} className="pjvid">▶</span>)}
            </span>
          ) : <Icon name="cam" big />}
          <span>{p(lang, "photosTaken", { n: photos.length })}</span>
        </button>
      ) : null}

      {error ? <p className="pjalert" role="alert">{error}</p> : null}

      <button type="button" className="pjbig pjyes" onClick={done} disabled={busy}><Icon name="check" />{p(lang, "doneNext")}</button>
      {why === null ? (
        <button type="button" className="pjlink" onClick={() => setWhy("")}>{p(lang, "cantDo")}</button>
      ) : (
        <div className="pjc">
          <label htmlFor="pj-why" className="pjlbl">{p(lang, "whyCant")}</label>
          <textarea id="pj-why" rows={3} value={why} onChange={(e) => setWhy(e.target.value)} />
          <div className="pjformbtns">
            <button type="button" className="btn" onClick={() => setWhy(null)}>{p(lang, "cancel")}</button>
            <button type="button" className="btn pri" onClick={cant} disabled={busy || why.trim().length < 3}>{p(lang, "send")}</button>
          </div>
        </div>
      )}
    </div>
  );
}

/* --------------------------------------------------------------- overview */

function Overview({ data, lang, ordered, reload, flash }: {
  data: Data; lang: Lang; ordered: Item[]; reload: () => void; flash: (s: string) => void;
}) {
  const pr = data.project;
  const waiting = data.notes.filter((n) => !n.ack_at);

  async function tick(i: Item) {
    try {
      await send(`/api/projects/${pr.id}/items/${i.id}`, "PATCH", { done: !i.done_at });
      reload();
    } catch (e) { flash(e instanceof Error ? e.message : String(e)); }
  }
  async function stage(s: Stage) {
    try { await send(`/api/projects/${pr.id}`, "PATCH", { action: "stage", stage: s }); reload(); }
    catch (e) { flash(e instanceof Error ? e.message : String(e)); }
  }

  const next = STAGES[STAGES.indexOf(pr.stage) + 1] as Stage | undefined;

  return (
    <div className="pjover">
      {data.me.desk ? (
        <section className="pjc">
          <div className="pjrow">
            <span><span className="pjlbl">Stage</span> <span className={`pjstage s-${pr.stage}`}>{STAGE_LABEL[pr.stage][lang]}</span></span>
            {next ? (
              <button type="button" className="btn pri" onClick={() => stage(next)}
                      disabled={next === "approved" && !data.me.approves}>
                {next === "approved" ? "Approve" : `Move to ${STAGE_LABEL[next].en}`}
              </button>
            ) : null}
          </div>
          {next === "approved" && !data.me.approves ? <p className="pjmuted">Only Cade or Sam can approve a project.</p> : null}
          <Budget data={data} reload={reload} flash={flash} />
          <div className="pjkv">
            <span>Property</span><b>{pr.properties?.name ?? pr.properties?.address ?? "—"}{pr.units?.label ? ` · ${pr.units.label}` : ""}</b>
          </div>
        </section>
      ) : null}

      {waiting.length ? (
        <p className="pjalert">{waiting.length} {p(lang, "voiceNote").toLowerCase()} · {p(lang, "notAcknowledged").toLowerCase()}</p>
      ) : null}

      <section>
        <h2>{p(lang, "notes")}</h2>
        {data.notes.length ? data.notes.map((n) => (
          <NoteCard key={n.id} note={n} data={data} lang={lang} reload={reload} flash={flash} />
        )) : <p className="pjmuted">—</p>}
      </section>

      <section>
        <h2>{p(lang, "checklist")}</h2>
        {PHASES.map((ph) => (
          <div key={ph} className="pjc">
            <div className="pjlbl">{PHASE_LABEL[ph][lang]}</div>
            {ordered.filter((i) => i.phase === ph).map((i) => (
              <div key={i.id} className="pjchk">
                <button type="button" className={`pjbox${i.done_at ? " y" : ""}`} onClick={() => tick(i)}
                        aria-label={label(i, lang)} aria-pressed={Boolean(i.done_at)}>{i.done_at ? "✓" : ""}</button>
                <div className="pjx">
                  <div className="pjt">{label(i, lang)}</div>
                  {i.done_at ? <div className="pjsub">{data.names[i.done_by ?? ""] ?? ""} · {when(i.done_at)}</div> : null}
                  {i.skipped_reason ? <div className="pjwarn">{p(lang, "cantDo")}: {i.skipped_reason}</div> : null}
                  {i.needs_photo ? <div className="pjsub">{p(lang, "photosTaken", { n: data.media.filter((m) => m.item_id === i.id).length })}</div> : null}
                </div>
              </div>
            ))}
          </div>
        ))}
      </section>

      <section>
        <h2>{p(lang, "scope")}</h2>
        {data.scope.length ? (
          <div className="pjc">
            {data.scope.map((s) => (
              <div key={s.id} className="pjscope"><b>{s.trade ?? "—"}</b> {s.description}{s.qty ? ` · ${s.qty}${s.unit ? ` ${s.unit}` : ""}` : ""}</div>
            ))}
          </div>
        ) : <p className="pjmuted">—</p>}
        {data.me.scopes ? <AddScope data={data} reload={reload} flash={flash} /> : null}
      </section>

      <section>
        <h2>{p(lang, "photos")}</h2>
        {data.media.length ? (
          <div className="pjgrid">
            {data.media.map((m) => (
              <a key={m.id} href={m.url ?? "#"} target="_blank" rel="noreferrer" className="pjtile">
                {m.kind === "photo" && m.url
                  // eslint-disable-next-line @next/next/no-img-element
                  ? <img src={m.url} alt={m.room ?? ""} loading="lazy" />
                  : <span className="pjvid">▶</span>}
                <span className="pjcap">{m.stage}{m.room ? ` · ${m.room}` : ""}</span>
              </a>
            ))}
          </div>
        ) : <p className="pjmuted">—</p>}
      </section>

      <Rooms data={data} lang={lang} reload={reload} flash={flash} />

      {data.me.desk ? <OfficePhone data={data} reload={reload} flash={flash} /> : null}
    </div>
  );
}

function NoteCard({ note, data, lang, reload, flash }: {
  note: Note; data: Data; lang: Lang; reload: () => void; flash: (s: string) => void;
}) {
  const [lines, setLines] = useState<ScopeLine[]>(note.suggestion?.lines ?? []);
  const [busy, setBusy] = useState(false);

  async function pick(outcome: "scope" | "note") {
    setBusy(true);
    try {
      await send(`/api/projects/${data.project.id}/notes/${note.id}`, "PATCH", { outcome, lines });
      reload();
    } catch (e) { flash(e instanceof Error ? e.message : String(e)); }
    setBusy(false);
  }

  return (
    <div className="pjc pjnote">
      <div className="pjrow">
        <span className="pjt">{data.names[note.author ?? ""] ?? "—"} · {when(note.created_at)}</span>
        {note.ack_at
          ? <span className="pjpill ok">{data.names[note.ack_by ?? ""] ?? ""} · {when(note.ack_at)}</span>
          : <span className="pjpill crit">{p(lang, "notAcknowledged")}</span>}
      </div>
      {note.url ? <audio controls preload="none" src={note.url} className="pjaudio" /> : null}
      {note.transcript ? <blockquote className="pjquote">{note.english ?? note.transcript}</blockquote>
        : <p className="pjmuted">{p(lang, "notWritten")}</p>}
      {note.english ? <p className="pjsub">Translated from Spanish. Said: “{note.transcript}”</p> : null}
      {note.suggestion?.summary ? <p className="pjsub">{note.suggestion.summary}</p> : null}

      {!note.ack_at && data.me.scopes ? (
        <>
          {lines.length ? (
            <div className="pjsugg">
              <div className="pjlbl">Suggested for the scope</div>
              {lines.map((l, k) => (
                <div key={k} className="pjsuggrow">
                  <input aria-label="Trade" value={l.trade ?? ""} onChange={(e) => setLines(lines.map((x, j) => j === k ? { ...x, trade: e.target.value } : x))} />
                  <input aria-label="Description" value={l.description ?? ""} onChange={(e) => setLines(lines.map((x, j) => j === k ? { ...x, description: e.target.value } : x))} />
                  <button type="button" className="btn" aria-label="Remove line" onClick={() => setLines(lines.filter((_, j) => j !== k))}>✕</button>
                </div>
              ))}
            </div>
          ) : null}
          <div className="pjformbtns">
            {lines.length ? <button type="button" className="btn pri" onClick={() => pick("scope")} disabled={busy}>Add to scope</button> : null}
            <button type="button" className="btn" onClick={() => pick("note")} disabled={busy}>Keep as note</button>
          </div>
        </>
      ) : note.outcome ? <p className="pjsub">{note.outcome === "scope" ? "Added to scope" : "Kept as a note"}</p> : null}
    </div>
  );
}

/** A line of the scope, typed. It used to come only out of a voice note. */
function AddScope({ data, reload, flash }: { data: Data; reload: () => void; flash: (s: string) => void }) {
  const [trade, setTrade] = useState(""), [what, setWhat] = useState("");
  const [qty, setQty] = useState(""), [unit, setUnit] = useState("");
  const [busy, setBusy] = useState(false);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await send(`/api/projects/${data.project.id}/scope`, "POST", { trade, description: what, qty, unit });
      setWhat(""); setQty(""); setUnit(""); reload();
    } catch (err) { flash(err instanceof Error ? err.message : String(err)); }
    setBusy(false);
  }

  return (
    <form className="pjc pjroomform" onSubmit={save}>
      <label htmlFor="pj-sw">Work needed<input id="pj-sw" value={what} required maxLength={500}
             onChange={(e) => setWhat(e.target.value)} placeholder="Replace the back steps" /></label>
      <label htmlFor="pj-st">Trade<input id="pj-st" value={trade} onChange={(e) => setTrade(e.target.value)} placeholder="Carpentry" /></label>
      <label htmlFor="pj-sq">Quantity<input id="pj-sq" inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} /></label>
      <label htmlFor="pj-su">Unit<input id="pj-su" value={unit} onChange={(e) => setUnit(e.target.value)} placeholder="sq ft" /></label>
      <button type="submit" className="btn pri" disabled={busy || !what.trim()}>{busy ? "Saving…" : "Add to scope"}</button>
    </form>
  );
}

function Rooms({ data, lang, reload, flash }: { data: Data; lang: Lang; reload: () => void; flash: (s: string) => void }) {
  const [name, setName] = useState("");
  const [l, setL] = useState(""); const [w, setW] = useState(""); const [h, setH] = useState("");
  const area = (r: Room) => (r.length_in && r.width_in ? Math.round((r.length_in * r.width_in) / 144) : null);

  async function save() {
    try {
      await send(`/api/projects/${data.project.id}/rooms`, "POST", { name, lengthIn: l, widthIn: w, heightIn: h });
      setName(""); setL(""); setW(""); setH(""); reload();
    } catch (e) { flash(e instanceof Error ? e.message : String(e)); }
  }

  return (
    <section>
      <h2>{p(lang, "measurements")}</h2>
      {data.rooms.length ? (
        <div className="pjc">
          {data.rooms.map((r) => (
            <div key={r.id} className="pjkv">
              <span>{r.name}</span>
              <b>{r.length_in ?? "—"} × {r.width_in ?? "—"} × {r.height_in ?? "—"} in{area(r) ? ` · ${area(r)} sq ft` : ""}</b>
            </div>
          ))}
        </div>
      ) : null}
      <div className="pjc pjroomform">
        <label htmlFor="pj-rn">{p(lang, "room")}<input id="pj-rn" value={name} onChange={(e) => setName(e.target.value)} placeholder="Kitchen" /></label>
        <label htmlFor="pj-rl">{p(lang, "length")}<input id="pj-rl" inputMode="decimal" value={l} onChange={(e) => setL(e.target.value)} /></label>
        <label htmlFor="pj-rw">{p(lang, "width")}<input id="pj-rw" inputMode="decimal" value={w} onChange={(e) => setW(e.target.value)} /></label>
        <label htmlFor="pj-rh">{p(lang, "ceiling")}<input id="pj-rh" inputMode="decimal" value={h} onChange={(e) => setH(e.target.value)} /></label>
        <button type="button" className="btn pri" onClick={save} disabled={!name.trim()}>{p(lang, "addRoom")}</button>
      </div>
    </section>
  );
}

/** Set once the walk-through says what the job is, not when it is started:
 *  a number typed before anybody has looked at the home is a guess. */
function Budget({ data, reload, flash }: { data: Data; reload: () => void; flash: (s: string) => void }) {
  const cents = data.project.budget_cents;
  const [v, setV] = useState(cents !== null ? String(cents / 100) : "");
  const [editing, setEditing] = useState(false);
  async function save() {
    try {
      await send(`/api/projects/${data.project.id}`, "PATCH", { action: "details", budgetDollars: v });
      setEditing(false); reload();
    } catch (e) { flash(e instanceof Error ? e.message : String(e)); }
  }
  return editing ? (
    <div className="pjinline">
      <label htmlFor="pj-budget" className="pjlbl">Budget ($)</label>
      <input id="pj-budget" inputMode="decimal" value={v} onChange={(e) => setV(e.target.value)} />
      <button type="button" className="btn pri" onClick={save}>Save</button>
      <button type="button" className="btn" onClick={() => setEditing(false)}>Cancel</button>
    </div>
  ) : (
    <div className="pjrow">
      <span className="pjt">Budget: {cents !== null ? `$${(cents / 100).toLocaleString()}` : "not set yet"}</span>
      <button type="button" className="btn" onClick={() => setEditing(true)}>{cents !== null ? "Change" : "Set budget"}</button>
    </div>
  );
}

function OfficePhone({ data, reload, flash }: { data: Data; reload: () => void; flash: (s: string) => void }) {
  const [v, setV] = useState(data.officePhone ?? "");
  async function save() {
    try { await send(`/api/projects/${data.project.id}`, "PATCH", { action: "officePhone", officePhone: v }); reload(); flash("Saved."); }
    catch (e) { flash(e instanceof Error ? e.message : String(e)); }
  }
  return (
    <section className="pjc">
      <label htmlFor="pj-office" className="pjlbl">The number Call office rings, on every project</label>
      <div className="pjinline">
        <input id="pj-office" inputMode="tel" value={v} onChange={(e) => setV(e.target.value)} placeholder="+12525551234" />
        <button type="button" className="btn pri" onClick={save}>Save</button>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ sheets */

function Sheet({ title, lang, onClose, children }: { title: string; lang: Lang; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="pjsheet" role="dialog" aria-label={title}>
      <div className="pjrow"><span className="pjtitle">{title}</span>
        <button type="button" className="btn" onClick={onClose}>{p(lang, "close")}</button></div>
      {children}
    </div>
  );
}

function CameraSheet({ data, lang, current, onClose, onSaved }: {
  data: Data; lang: Lang; current: Item | null; onClose: () => void; onSaved: () => void;
}) {
  const rooms = useMemo(() => Array.from(new Set([...data.rooms.map((r) => r.name), ...DEFAULT_ROOMS])), [data.rooms]);
  const [room, setRoom] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  async function picked(files: FileList | null) {
    if (!files?.length) return;
    setBusy(true); setError(null);
    try {
      for (const file of Array.from(files)) {
        const type = (file.type || "image/jpeg").split(";")[0];
        const up = await uploadFile(data.project.id, file, type);
        await send(`/api/projects/${data.project.id}/media`, "POST", {
          path: up.path, kind: up.kind, bytes: file.size, room,
          itemId: current?.id ?? null, stage: MEDIA_STAGE[current?.phase ?? "during"],
        });
      }
      onSaved();
    } catch (e) {
      setError(p(lang, "uploadFailed", { why: e instanceof Error ? e.message : String(e) }));
      setBusy(false);
    }
  }

  return (
    <Sheet title={p(lang, "camera")} lang={lang} onClose={onClose}>
      <div className="pjlbl">{p(lang, "whichRoom")}</div>
      <div className="pjchips">
        {rooms.map((r) => (
          <button key={r} type="button" className={room === r ? "on" : ""} onClick={() => setRoom(room === r ? null : r)}>{r}</button>
        ))}
      </div>
      <input ref={input} type="file" accept="image/*,video/*" capture="environment" multiple className="visuallyhidden"
             onChange={(e) => picked(e.target.files)} aria-label={p(lang, "camera")} />
      <button type="button" className="pjbig" onClick={() => input.current?.click()} disabled={busy}>
        <Icon name="cam" />{busy ? p(lang, "uploading") : p(lang, "camera")}
      </button>
      {error ? <p className="pjalert" role="alert">{error}</p> : null}
    </Sheet>
  );
}

type Recog = {
  lang: string; continuous: boolean; interimResults: boolean;
  onresult: ((e: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onerror: (() => void) | null; start: () => void; stop: () => void;
};

function VoiceSheet({ projectId, lang, current, onClose, onSent }: {
  projectId: string; lang: Lang; current: Item | null; onClose: () => void; onSent: () => void;
}) {
  const [recording, setRecording] = useState(false);
  const [text, setText] = useState("");
  const [heard, setHeard] = useState("");
  const [blob, setBlob] = useState<Blob | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const rec = useRef<MediaRecorder | null>(null);
  const recog = useRef<Recog | null>(null);
  const finals = useRef("");

  useEffect(() => () => { rec.current?.stop(); recog.current?.stop(); }, []);

  async function start() {
    setError(null); setBlob(null); finals.current = ""; setHeard("");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const type = ["audio/webm", "audio/mp4", "audio/ogg"].find((t) => MediaRecorder.isTypeSupported?.(t)) ?? "";
      const mr = new MediaRecorder(stream, type ? { mimeType: type } : undefined);
      const chunks: Blob[] = [];
      mr.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
      mr.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        setBlob(new Blob(chunks, { type: mr.mimeType || type || "audio/webm" }));
      };
      mr.start(); rec.current = mr;

      // The phone writes the words down while the person talks, where it can.
      const W = window as unknown as { SpeechRecognition?: new () => Recog; webkitSpeechRecognition?: new () => Recog };
      const R = W.SpeechRecognition ?? W.webkitSpeechRecognition;
      if (R) {
        const r = new R();
        r.lang = lang === "es" ? "es-US" : "en-US";
        r.continuous = true; r.interimResults = true;
        r.onresult = (e) => {
          let interim = "";
          for (let k = e.resultIndex; k < e.results.length; k++) {
            const res = e.results[k];
            if (res.isFinal) finals.current += `${res[0].transcript} `;
            else interim += res[0].transcript;
          }
          setHeard(`${finals.current}${interim}`.trim());
        };
        r.onerror = () => { /* the recording carries on; the office can listen */ };
        try { r.start(); recog.current = r; } catch { recog.current = null; }
      }
      setRecording(true);
    } catch {
      setError(p(lang, "noMic"));
    }
  }
  function stop() {
    rec.current?.stop(); recog.current?.stop();
    setRecording(false);
  }

  async function submit() {
    setBusy(true); setError(null);
    try {
      let audioPath: string | null = null;
      if (blob && blob.size) {
        const type = (blob.type || "audio/webm").split(";")[0];
        audioPath = (await uploadFile(projectId, blob, type)).path;
      }
      const transcript = [heard, text].map((s) => s.trim()).filter(Boolean).join("\n");
      await send(`/api/projects/${projectId}/notes`, "POST", {
        audioPath, transcript, lang, itemId: current?.id ?? null,
      });
      onSent();
    } catch (e) {
      setError(p(lang, "uploadFailed", { why: e instanceof Error ? e.message : String(e) }));
      setBusy(false);
    }
  }

  return (
    <Sheet title={p(lang, "voiceNote")} lang={lang} onClose={onClose}>
      <button type="button" className={`pjrec${recording ? " on" : ""}`} onClick={recording ? stop : start} disabled={busy}>
        <Icon name="mic" big />{recording ? p(lang, "tapToStop") : p(lang, "tapToTalk")}
      </button>
      {recording ? <p className="pjmuted">{p(lang, "listening")}</p> : null}
      {heard ? <blockquote className="pjquote">{heard}</blockquote> : null}
      {blob && !heard ? <p className="pjmuted">{p(lang, "notWritten")}</p> : null}
      <label htmlFor="pj-note" className="pjlbl">{p(lang, "orType")}</label>
      <textarea id="pj-note" rows={2} value={text} onChange={(e) => setText(e.target.value)} />
      {error ? <p className="pjalert" role="alert">{error}</p> : null}
      <button type="button" className="pjbig" onClick={submit} disabled={busy || recording || (!blob && !text.trim())}>
        {busy ? p(lang, "uploading") : p(lang, "sendNote")}
      </button>
    </Sheet>
  );
}

/* -------------------------------------------------------------------- icons */

function Icon({ name, big }: { name: "cam" | "mic" | "help" | "phone" | "check"; big?: boolean }) {
  const d: Record<typeof name, React.ReactNode> = {
    cam: <><path d="M4 8h3l2-3h6l2 3h3v11H4z" /><circle cx="12" cy="13" r="3.5" /></>,
    mic: <><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></>,
    help: <><circle cx="12" cy="12" r="9" /><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.3-1 .9-1 1.7M12 17h.01" /></>,
    phone: <path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a1 1 0 0 1-1 1A16 16 0 0 1 4 5a1 1 0 0 1 1-1z" />,
    check: <path d="m5 12 5 5 9-10" />,
  };
  return <svg className={`pjicon${big ? " big" : ""}`} viewBox="0 0 24 24" aria-hidden="true">{d[name]}</svg>;
}

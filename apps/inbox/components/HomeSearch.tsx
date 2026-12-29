"use client";
import { useEffect, useMemo, useState } from "react";
import { find } from "@/lib/find";

export type Home = { id: string; label: string };
const MOST = 8;

/**
 * Which home, by typing it.
 *
 * It was a list of three hundred homes to scroll. Typing into one of those
 * jumps to whatever starts with the letter, so "Tiff" landed on "The Retreat"
 * and looked chosen. Here nothing is chosen until it is pressed, and what was
 * chosen is shown as such with a way to change it.
 */
export default function HomeSearch(
  { id, value, onChange, none }: {
    id?: string; value: string; onChange: (unitId: string) => void;
    /** Offered beside the search where no home is a real answer. */
    none?: string;
  },
) {
  const [homes, setHomes] = useState<Home[] | null>(null);
  const [lost, setLost] = useState(false);
  const [q, setQ] = useState("");
  const [at, setAt] = useState(0);
  /** Pressed Change, so the box takes the cursor. */
  const [again, setAgain] = useState(false);

  useEffect(() => {
    let alive = true;
    fetch("/api/units").then(async (r) => {
      const out = await r.json();
      if (!r.ok || !out.units) throw new Error();
      if (alive) setHomes(out.units);
    }).catch(() => { if (alive) setLost(true); });
    return () => { alive = false; };
  }, []);

  const { shown, close, total } = useMemo(() => {
    if (!q.trim() || !homes) return { shown: [] as Home[], close: false, total: 0 };
    const r = find(q, homes, (h) => ({ place: [h.label] }));
    const list = r.hits.length ? r.hits : r.close;
    return { shown: list.slice(0, MOST), close: !r.hits.length, total: list.length };
  }, [q, homes]);

  const pick = (h: Home) => { onChange(h.id); setQ(""); setAt(0); };

  if (value) {
    return (
      <div className="homepicked">
        <span>{homes?.find((h) => h.id === value)?.label ?? (lost ? "Home selected" : "Loading…")}</span>
        <button type="button" className="linkbtn" onClick={() => { setAgain(true); onChange(""); }}>
          Change
        </button>
      </div>
    );
  }

  const list = `${id ?? "home"}-list`;
  return (
    <div className="homesearch">
      <input id={id} type="text" value={q} autoComplete="off" autoFocus={again}
             role="combobox" aria-expanded={shown.length > 0} aria-controls={list}
             aria-activedescendant={shown[at] ? `${list}-${at}` : undefined}
             aria-label={id ? undefined : "Address"}
             placeholder="Type an address, park or lot number"
             onChange={(e) => { setQ(e.target.value); setAt(0); }}
             onKeyDown={(e) => {
               if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                 e.preventDefault();
                 const step = e.key === "ArrowDown" ? 1 : -1;
                 setAt((n) => Math.min(Math.max(n + step, 0), Math.max(shown.length - 1, 0)));
               } else if (e.key === "Enter") {
                 // Never sends the form around it with the home unanswered.
                 e.preventDefault();
                 if (shown[at]) pick(shown[at]!);
               }
             }} />
      {lost && <p className="homehint">The list of homes could not be loaded. Close this and try again.</p>}
      {!lost && q.trim() && !homes && <p className="homehint">Loading homes…</p>}
      {close && shown.length > 0 && <p className="homehint">No exact match. Did you mean:</p>}
      {shown.length > 0 && (
        <ul id={list} role="listbox" aria-label="Matching homes">
          {shown.map((h, i) => (
            <li key={h.id} id={`${list}-${i}`} role="option" aria-selected={i === at}
                className={i === at ? "on" : ""} onClick={() => pick(h)}>{h.label}</li>
          ))}
        </ul>
      )}
      {total > MOST && <p className="homehint">{total - MOST} more. Add a lot or house number to narrow it.</p>}
      {homes && q.trim() && !shown.length && (
        <p className="homehint">No match. Check the number, or add the home under Properties first.</p>
      )}
      {none && !q.trim() && <p className="homehint">{none}</p>}
    </div>
  );
}

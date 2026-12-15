"use client";
import { useEffect, useRef, useState } from "react";

/**
 * Says so when a newer version of the app is live than the one in this tab.
 *
 * A tab keeps running the code it loaded until it is reloaded, so a fix that
 * has shipped is invisible in a tab opened before it -- and that looked, twice
 * in one afternoon, exactly like the fix not working (markups, then "vacant",
 * still in the email preview). The tab remembers which build it started on
 * and asks /api/whoami again every two minutes and whenever it is looked at.
 */
export default function NewVersion() {
  const first = useRef<string | null>(null);
  const [stale, setStale] = useState(false);
  useEffect(() => {
    let gone = false;
    const ask = async () => {
      try {
        const r = await fetch("/api/whoami", { cache: "no-store" });
        const { commit } = await r.json();
        if (gone || !commit || commit === "dev") return;
        if (first.current === null) first.current = commit;
        else if (commit !== first.current) setStale(true);
      } catch { /* offline for a moment: ask again next time */ }
    };
    void ask();
    const every = setInterval(ask, 120_000);
    const looked = () => { if (document.visibilityState === "visible") void ask(); };
    document.addEventListener("visibilitychange", looked);
    window.addEventListener("focus", looked);
    return () => { gone = true; clearInterval(every); document.removeEventListener("visibilitychange", looked); window.removeEventListener("focus", looked); };
  }, []);
  if (!stale) return null;
  return (
    <div className="newversion" role="status">
      <span>A newer version of the app is live. This tab is still running the old one.</span>
      <button type="button" className="btn pri" onClick={() => window.location.reload()}>Reload</button>
    </div>
  );
}

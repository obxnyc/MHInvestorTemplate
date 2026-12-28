"use client";
import { useRouter, useSearchParams } from "next/navigation";

/** What to show, as two menus. They are plain links under the hood, so
 *  filtering survives a refresh and can be shared as a URL.
 *
 *  The first is what a conversation is ABOUT, with how many are open. The
 *  second is everything asked for once a week: mine, nobody's, waiting to be
 *  closed. One menu for two settings in the address, because they were never
 *  used together and two menus asked people to work out how they combined. */
export default function QueueSelects(
  { cat, cats, who, show, sort, unclaimed, closing }:
  { cat: string; cats: [string, string, number][];
    who: string; show: string; sort: string; unclaimed: number; closing: number },
) {
  const router = useRouter();
  const params = useSearchParams();

  const go = (set: Record<string, string | null>) => {
    const next = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(set)) if (v) next.set(k, v); else next.delete(k);
    const s = next.toString();
    // Stay on the current page. Sending this to "/" closed whatever thread was
    // open, which is the one thing the two-pane layout exists to avoid.
    const here = typeof window === "undefined" ? "/" : window.location.pathname;
    router.replace(s ? `${here}?${s}` : here);
  };

  const MORE: Record<string, Record<string, string | null>> = {
    "": { who: null, show: null },
    mine: { who: "mine", show: null },
    unclaimed: { who: "unclaimed", show: null },
    closing: { who: null, show: "closing" },
    review: { who: null, show: "review" },
    rent: { who: null, show: "rent" },
    all: { who: null, show: "all" },
  };
  const now = who !== "everyone" ? who
    : ["closing", "review", "rent", "all"].includes(show) ? show : "";

  return (
    <div className="tabsrow selrow">
      <select value={cat} aria-label="What it is about"
              onChange={(e) => go({ cat: e.target.value === "all" ? null : e.target.value })}>
        {cats.map(([k, label, n]) => (
          <option key={k} value={k}>{k === "all" ? "All categories" : `${label} (${n})`}</option>
        ))}
      </select>
      <select value={now} aria-label="Which conversations"
              onChange={(e) => go(MORE[e.target.value] ?? MORE[""]!)}>
        <option value="">All staff</option>
        <option value="mine">Assigned to me</option>
        <option value="unclaimed">Unassigned{unclaimed ? ` (${unclaimed})` : ""}</option>
        <option value="closing">Ready to close{closing ? ` (${closing})` : ""}</option>
        <option value="rent">Behind on rent</option>
        <option value="review">Needs category review</option>
        <option value="all">Open and closed</option>
      </select>
      <select value={sort} aria-label="Order"
              onChange={(e) => go({ sort: e.target.value === "newest" ? null : e.target.value })}>
        <option value="newest">Newest first</option>
        <option value="oldest">Oldest first</option>
      </select>
    </div>
  );
}

"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { usePush } from "@/lib/use-push";

/** The bar at the top of every page until alerts are on. The Phone alerts
 *  page says the same things at length, so the bar is not shown there. */
export default function PushSetup() {
  const { state, enable, busy, error } = usePush();
  if (usePathname() === "/alerts") return null;

  if (state === "ios-install") {
    return (
      <div className="pushbar">
        <span>Get alerts on this iPhone for new messages and maintenance requests.</span>
        <Link className="pushgo" href="/alerts">Show me how</Link>
      </div>
    );
  }
  if (state === "blocked") {
    return (
      <div className="pushbar">
        <span>Alerts are blocked on this device.</span>
        <Link className="pushgo" href="/alerts">How to fix it</Link>
      </div>
    );
  }
  if (state !== "off") return null;
  return (
    <div className="pushbar">
      <span>{error || "Get alerted the moment something comes in."}</span>
      <button onClick={enable} disabled={busy}>{busy ? "Turning on…" : "Turn on alerts"}</button>
    </div>
  );
}

"use client";
import { useCallback, useEffect, useState } from "react";

function urlBase64ToUint8Array(base64: string) {
  const padded = (base64 + "=".repeat((4 - (base64.length % 4)) % 4))
    .replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(padded);
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
}

const isIOS = () =>
  /iphone|ipad|ipod/i.test(navigator.userAgent) ||
  // iPadOS 13+ reports as a Mac; the touch points give it away.
  (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

const isStandalone = () =>
  window.matchMedia("(display-mode: standalone)").matches ||
  (window.navigator as unknown as { standalone?: boolean }).standalone === true;

export type PushState =
  | "checking" | "on" | "off" | "blocked"
  | "ios-install"     // iOS only delivers push to a home-screen app
  | "unsupported"
  | "unconfigured";   // no VAPID key on this deployment

/** Inlined at build time by Next, so an unset key is literally undefined in the
 *  bundle. Push being unconfigured is not something to tell an employee about
 *  -- it is something to not offer. */
const VAPID_KEY = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;

const ON = "larabee-alerts-on";

/** Tell the server where this device is. Throws unless it was kept. */
async function register(sub: PushSubscription) {
  const res = await fetch("/api/push/subscribe", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(sub),
  });
  if (!res.ok) throw new Error(`not saved (${res.status})`);
}

/**
 * Alerts on this device: whether they are on, and turning them on.
 *
 * Shared by the bar at the top of every page and the Phone alerts page, so
 * the two cannot give different answers.
 *
 * "On" means THE SERVER HAS IT, not that the browser does. A phone can hold a
 * subscription the server never kept, or deleted, and from the chair that is
 * alerts being on and nothing ever arriving. So an existing one is sent again
 * on each load; the row is keyed on the device, so it does not pile up.
 */
export function usePush() {
  const [state, setState] = useState<PushState>("checking");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [standalone, setStandalone] = useState(true);

  useEffect(() => {
    const on = () => setState("on");
    window.addEventListener(ON, on);
    return () => window.removeEventListener(ON, on);
  }, []);

  useEffect(() => {
    setStandalone(isStandalone());
    if (!VAPID_KEY) { setState("unconfigured"); return; }
    if (isIOS() && !isStandalone()) { setState("ios-install"); return; }
    if (!("serviceWorker" in navigator) || !("PushManager" in window)) {
      setState("unsupported"); return;
    }
    if (Notification.permission === "denied") { setState("blocked"); return; }

    navigator.serviceWorker.register("/sw.js")
      .then((reg) => reg.pushManager.getSubscription())
      .then(async (sub) => {
        if (!sub) { setState("off"); return; }
        try { await register(sub); setState("on"); }
        catch { setState("off"); }
      })
      .catch(() => setState("unsupported"));
  }, []);

  const enable = useCallback(async () => {
    setBusy(true); setError("");
    try {
      const said = await Notification.requestPermission();
      if (said === "denied") { setState("blocked"); return; }
      if (said !== "granted") return; // closed the question without answering
      const reg = await navigator.serviceWorker.ready;
      await register(await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(VAPID_KEY!),
      }));
      setState("on");
      window.dispatchEvent(new Event(ON)); // the bar and the page are two copies of this
    } catch {
      setError("Alerts could not be turned on. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }, []);

  return { state, enable, busy, error, standalone };
}

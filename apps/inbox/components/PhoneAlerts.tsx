"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { usePush } from "@/lib/use-push";

type Device = { id: string; name: string; since: string };

/** Alerts, on the device in your hand: what to press, whether it worked. */
export default function PhoneAlerts({ desk, devices }: { desk: boolean; devices: Device[] | null }) {
  const { state, enable, busy, error, standalone } = usePush();
  const [test, setTest] = useState<{ ok: boolean; say: string } | null>(null);
  const [testing, setTesting] = useState(false);
  const router = useRouter();

  async function sendTest() {
    setTesting(true); setTest(null);
    try {
      const res = await fetch("/api/push/test", { method: "POST" });
      const got = await res.json().catch(() => ({}));
      if (!res.ok) setTest({ ok: false, say: got.error || "The test could not be sent." });
      else if (!got.devices) setTest({ ok: false, say: "No device accepted the test. Close the app, open it again and retry." });
      else setTest({ ok: true, say: "Test sent. It should appear within a few seconds." });
    } catch {
      setTest({ ok: false, say: "The test could not be sent. Check your connection." });
    }
    setTesting(false);
  }

  return (
    <main className="people">
      <h1 className="pagetitle">Phone alerts</h1>
      {desk ? (
        <p className="muted">
          You are alerted right away when a text, a maintenance request, a missed call or a voicemail comes in.
        </p>
      ) : <p className="muted">You are alerted right away when something is sent to you.</p>}

      <section className="addbox">
        {state === "checking" ? <p className="muted">Checking this device…</p> : null}

        {state === "ios-install" ? (
          <>
            <h2>Set up this iPhone</h2>
            <p>Apple only allows alerts from an app on your Home Screen, so add it there first.</p>
            <ol className="alertsteps">
              <li>Open this page in <strong>Safari</strong>.</li>
              <li>Tap <strong>Share</strong> (the square with an arrow). If you don&rsquo;t see it, tap <strong>&hellip;</strong> first.</li>
              <li>Tap <strong>Add to Home Screen</strong>. If you don&rsquo;t see it, tap <strong>View More</strong> or scroll down.</li>
              <li>Leave <strong>Open as Web App</strong> on, then tap <strong>Add</strong>.</li>
              <li>Open <strong>Larabee</strong> from your Home Screen and sign in with your password.</li>
              <li>Tap <strong>Turn on alerts</strong> at the top, then <strong>Allow</strong>.</li>
            </ol>
          </>
        ) : null}

        {state === "off" ? (
          <>
            <h2>Alerts are off on this device</h2>
            <p>Tap the button, then tap <strong>Allow</strong>.</p>
            <button className="btn pri" disabled={busy}
                    onClick={async () => { await enable(); router.refresh(); }}>
              {busy ? "Turning on…" : "Turn on alerts"}
            </button>
            {error ? <p className="err">{error}</p> : null}
          </>
        ) : null}

        {state === "on" ? (
          <>
            <h2>Alerts are on for this device</h2>
            <button className="btn pri" disabled={testing} onClick={sendTest}>
              {testing ? "Sending…" : "Send a test alert"}
            </button>
            {test ? <p className={test.ok ? "okmsg" : "err"} role="status">{test.say}</p> : null}
            <p className="muted">
              Nothing appeared? Check that Focus or Do Not Disturb is off, and that alerts for
              this app are allowed in your phone&rsquo;s notification settings.
              {standalone ? "" : " Installing the app from your browser's menu makes alerts more reliable."}
            </p>
          </>
        ) : null}

        {state === "blocked" ? (
          <>
            <h2>Alerts are blocked on this device</h2>
            <p>
              On an iPhone, open <strong>Settings</strong>, then <strong>Notifications</strong>,
              then <strong>Larabee</strong>, and turn on <strong>Allow Notifications</strong>.
              On anything else, allow notifications for this site in your browser&rsquo;s settings.
              Then open this page again.
            </p>
          </>
        ) : null}

        {state === "unsupported" || state === "unconfigured" ? (
          <>
            <h2>Alerts are not available here</h2>
            <p>{state === "unsupported" ? "This browser cannot show alerts. Use Safari on an iPhone, or Chrome."
              : "Alerts have not been set up for this copy of the app."}</p>
          </>
        ) : null}
      </section>

      <section className="setgroup">
        <h2>Your devices with alerts on</h2>
        {devices === null ? <p className="err">Your devices could not be read. Reload the page.</p>
          : devices.length ? (
            <ul className="alertdevices">
              {devices.map((d) => <li key={d.id}><strong>{d.name}</strong> <span className="muted">since {d.since}</span></li>)}
            </ul>
          ) : <p className="muted">None yet.</p>}
      </section>
    </main>
  );
}

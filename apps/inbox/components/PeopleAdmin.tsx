"use client";
import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Directory from "./Directory";
import AccessRequests from "./AccessRequests";
import { ROLES, ROLE_LABEL, ROLE_BLURB, labelOf, isField, isViewer } from "@/lib/roles";
import { prettyPhone } from "@/lib/format";
import { canSmsFromLine } from "@/lib/phone";
import BackLink from "@/components/BackLink";
import { AREAS, AREA_KEYS } from "@/lib/areas";

type Staff = {
  id: string; full_name: string; role: string;
  forward_to: string | null; active: boolean;
  /** Parts of the app this person is not shown (072). */
  hidden_areas?: string[];
};
type Vendor = { id: string; full_name: string; phone: string };



/**
 * Who is on the line.
 *
 * Three tabs because there are three genuinely different relationships, not
 * three flavours of user. Office staff sign in with a link or a password and
 * can see everything their role allows. Field staff sign in with a four-digit
 * PIN because they are standing in a yard. Trades do not sign in at all -- they
 * get a link to their own jobs when work is sent to them, and asking a plumber
 * to keep a password is how the completion photo stops arriving.
 *
 * Nobody signs themselves up. This is a list of every tenant's phone number and
 * every applicant's credit score; an open registration page on it would be a
 * breach with a form in front of it.
 */
export default function PeopleAdmin(
  { tab, isAdmin, office, field, vendors, requests }:
  { tab: string; isAdmin: boolean; office: Staff[]; field: Staff[];
    vendors: Vendor[]; requests: number },
) {
  const router = useRouter();
  const [, start] = useTransition();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const [name, setName] = useState("");
  const [role, setRole] = useState("office");
  const [email, setEmail] = useState("");
  const [cell, setCell] = useState("");

  const refresh = () => start(() => router.refresh());

  /** null on failure, the response body on success -- some replies say more
   *  than "it worked", and an invite that could not be texted comes back
   *  carrying the link so it can be handed over another way. */
  async function post(url: string, body: unknown, method = "POST") {
    setBusy(true); setError(null); setDone(null); setHandover(null);
    const res = await fetch(url, {
      method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    });
    const out = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) { setError(out.error ?? "That didn't work."); return null; }
    return out as Record<string, unknown>;
  }

  // An invite that was created but not delivered, and why.
  const [handover, setHandover] = useState<{ link: string; why: string } | null>(null);
  const [invitePhone, setInvitePhone] = useState("");
  const [inviteName, setInviteName] = useState("");
  const [inviteRole, setInviteRole] = useState("office");
  const [invites, setInvites] = useState<{ id: string; name: string | null; phone: string; role: string }[]>([]);

  useEffect(() => {
    if (!isAdmin) return;
    fetch("/api/people/invite").then((r) => r.json())
      .then((d) => setInvites(d.invites ?? [])).catch(() => {});
  }, [isAdmin, done]);

  async function invite(e: React.FormEvent) {
    e.preventDefault();
    const out = await post("/api/people/invite",
      { fullName: inviteName, phone: invitePhone, role: inviteRole });
    if (!out) return;
    if (out.sent === false && typeof out.link === "string") {
      setHandover({ link: out.link, why: String(out.why ?? "") });
    } else {
      setDone(`Texted ${invitePhone}. They'll set themselves up from the link.`);
    }
    setInviteName(""); setInvitePhone("");
    refresh();
  }

  async function addStaff(e: React.FormEvent) {
    e.preventDefault();
    if (!await post("/api/people", { fullName: name, role, email, forwardTo: cell })) return;
    setDone(`${name} can now sign in with ${email}.`);
    setName(""); setEmail(""); setCell("");
    refresh();
  }

  /* The office can take a PIN away and cannot give one -- see the route. A
     man tells a mate his number, or leaves; that has to be shut the same
     hour. Setting one is his own to do, from the link or from his own
     screen. */
  /* A password an admin types, for a read-only guest and nobody else -- see
     the route. Everybody who can change anything sets their own. */
  async function setGuestPassword(person: Staff) {
    const pw = window.prompt(
      `A password for ${person.full_name}, to hand over. At least 10 `
      + `characters. This account can read everything and change nothing.`);
    if (pw === null) return;
    if (!await post(`/api/people/${person.id}/password`,
                    { password: pw.trim() }, "PATCH")) return;
    setDone(`${person.full_name} can sign in with that password now.`);
  }

  async function clearPin(person: Staff) {
    if (!window.confirm(
      `Turn off ${person.full_name}'s PIN? They will need a new setup link to `
      + `choose another one.`)) return;
    if (!await post(`/api/people/${person.id}`, { pin: null }, "PATCH")) return;
    setDone(`${person.full_name}'s PIN is turned off.`);
    refresh();
  }

  async function toggleActive(person: Staff) {
    if (person.active && !window.confirm(
      `Turn off access for ${person.full_name}? Their PIN and sign-in link stop working immediately.`
    )) return;
    if (!await post(`/api/people/${person.id}`, { active: !person.active }, "PATCH")) return;
    refresh();
  }

  /** Show or hide one part of the app for one person. */
  async function toggleArea(person: Staff, area: string) {
    const had = person.hidden_areas ?? [];
    const next = had.includes(area) ? had.filter((a) => a !== area) : [...had, area];
    if (!await post(`/api/people/${person.id}`, { hidden_areas: next }, "PATCH")) return;
    refresh();
  }

  const tabs: [string, string, number][] = [
    ["office", "Office", office.length],
    ["field", "Field staff", field.length],
    ["vendors", "Directory", vendors.length],
    ...(isAdmin ? [["requests", "Requests", requests] as [string, string, number]] : []),
    ...(isAdmin ? [["permissions", "Permissions", 0] as [string, string, number]] : []),
  ];

  return (
    <main className="people">
      <BackLink fallback="/settings" />
      <h1 className="pagetitle">People</h1>
      <p className="muted">
        Everyone who can reach the shared line, and everyone you can send work to.
      </p>

      <div className="tabsrow">
        <div className="tabs">
          {tabs.map(([k, label, n]) => (
            <a key={k} href={`/people?tab=${k}`} className={tab === k ? "on" : ""}>
              {label} {k !== "permissions" && <span className="n">{n}</span>}
            </a>
          ))}
        </div>
      </div>

      {error && <p className="err">{error}</p>}
      {done && <p className="okmsg">{done}</p>}
      {handover && (
        <div className="handover">
          <p>{handover.why}</p>
          {/* Shown in full and selectable rather than hidden behind a Copy
              button alone: on a phone, half the time the copy fails silently
              and the person is left with nothing and no way to tell. */}
          <input readOnly value={handover.link} onFocus={(e) => e.currentTarget.select()} />
          <div className="acts">
            <button type="button" className="btn"
                    onClick={() => navigator.clipboard?.writeText(handover.link)}>
              Copy link
            </button>
            <button type="button" className="btn" onClick={() => setHandover(null)}>Done</button>
          </div>
        </div>
      )}

      {tab === "permissions" && isAdmin ? (
        <section className="perms">
          <p className="muted">
            Ticked means they can see it. Untick to hide that part of the app
            from them -- the page, its menu item, and the data underneath.
            Admins see everything, and you can always read every message on
            the Record page whatever is ticked here.
          </p>
          <div className="perms-scroll">
            <table className="perms-table">
              <thead>
                <tr>
                  <th scope="col">Person</th>
                  {AREA_KEYS.map((a) => <th key={a} scope="col">{AREAS[a].label}</th>)}
                </tr>
              </thead>
              <tbody>
                {[...office, ...field].filter((p) => p.active).map((p) => (
                  <tr key={p.id}>
                    <th scope="row">
                      {p.full_name}
                      <span className="dim"> · {labelOf(p.role)}</span>
                    </th>
                    {AREA_KEYS.map((a) => {
                      const shown = !(p.hidden_areas ?? []).includes(a);
                      return (
                        <td key={a}>
                          {p.role === "admin" ? (
                            <span className="dim" title="An admin sees everything.">always</span>
                          ) : (
                            <input type="checkbox" className="perm-tick" checked={shown}
                                   disabled={busy}
                                   aria-label={`${p.full_name} can see ${AREAS[a].label}`}
                                   onChange={() => toggleArea(p, a)} />
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : tab === "requests" ? (
        <AccessRequests />
      ) : tab !== "vendors" ? (
        <>
          <ul className="people-list">
            {(tab === "office" ? office : field).map((p) => (
              <li key={p.id} className={p.active ? "" : "off"}>
                <span className="p-name">
                  {p.full_name}
                  {!p.active && <span className="tag">no access</span>}
                </span>
                <span className="p-sub">
                  {labelOf(p.role)}
                  {p.forward_to ? ` · ${prettyPhone(p.forward_to)}` : ""}
                  {p.forward_to && !canSmsFromLine(p.forward_to) && (
                    <span className="tag" title="The shared line can only text US and Canadian numbers. They get messages in the app instead.">
                      app only
                    </span>
                  )}
                </span>
                {isAdmin && (
                  <span className="p-acts">
                    {isField(p.role) && (
                      <button className="mini" disabled={busy}
                              onClick={() => clearPin(p)}>Turn off PIN</button>
                    )}
                    {/* Only a read-only guest. Everybody who can change
                        something sets their own -- see the route. */}
                    {isViewer(p.role) && (
                      <button className="mini" disabled={busy}
                              onClick={() => setGuestPassword(p)}>Set password</button>
                    )}
                    <button className="mini" disabled={busy}
                            onClick={() => toggleActive(p)}>
                      {p.active ? "Turn off access" : "Turn access back on"}
                    </button>
                  </span>
                )}
              </li>
            ))}
            {!(tab === "office" ? office : field).length && (
              <li className="none">Nobody here yet.</li>
            )}
          </ul>

          {isAdmin && (
            <form className="addbox" onSubmit={invite}>
              <h2>Text someone a setup link</h2>
              <p className="muted">
                They fill in their own name, email and password on their phone —
                nothing for you to type and nothing for them to be told. The link
                works once and expires in a week. For a number outside the US or
                Canada, write it with its country code (+57 314 4504939) and you
                will get the link back to send them yourself.
              </p>
              <label htmlFor="in">Name <span className="opt">— optional</span></label>
              <input id="in" value={inviteName}
                     onChange={(e) => setInviteName(e.target.value)} />
              <label htmlFor="ip">Mobile number</label>
              <input id="ip" type="tel" value={invitePhone}
                     onChange={(e) => setInvitePhone(e.target.value)}
                     placeholder="(252) 555-0142" required />
              <label htmlFor="ir">What they&rsquo;ll be doing</label>
              <select id="ir" value={inviteRole} onChange={(e) => setInviteRole(e.target.value)}>
                {ROLES.map((r) => (
                  <option key={r} value={r}>
                    {ROLE_LABEL[r]} &mdash; {ROLE_BLURB[r]}
                  </option>
                ))}
              </select>
              <button className="btn pri" disabled={busy}>
                {busy ? "Texting…" : "Text them a link"}
              </button>

              {invites.length > 0 && (
                <>
                  <p className="fieldlab" style={{ marginTop: "1.2rem" }}>
                    Sent, not taken up yet
                  </p>
                  <ul className="invitelist">
                    {invites.map((i) => (
                      <li key={i.id}>
                        <span>{i.name || i.phone}</span>
                        <span className="muted">
                          {i.name ? i.phone : ""} · {labelOf(i.role)}
                        </span>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </form>
          )}

          {isAdmin && (
            <form className="addbox" onSubmit={addStaff}>
              <h2>Or add them by hand</h2>
              <p className="muted">
                For somebody without a mobile you can text, or when you&rsquo;d
                rather type it yourself. They then press &ldquo;Forgot
                password?&rdquo; at sign-in to choose one.
              </p>
              <label htmlFor="n">Name</label>
              <input id="n" value={name} onChange={(e) => setName(e.target.value)} required />
              <label htmlFor="r">What they do</label>
              <select id="r" value={role} onChange={(e) => setRole(e.target.value)}>
                {ROLES.map((r) => (
                  <option key={r} value={r}>
                    {ROLE_LABEL[r]} &mdash; {ROLE_BLURB[r]}
                  </option>
                ))}
              </select>
              <label htmlFor="e">Work email</label>
              <input id="e" type="email" value={email}
                     onChange={(e) => setEmail(e.target.value)} required />
              <label htmlFor="c">Cell <span className="opt">— optional, rings on calls</span></label>
              <input id="c" type="tel" value={cell} onChange={(e) => setCell(e.target.value)}
                     placeholder="(252) 555-0142" />
              <button className="btn pri" disabled={busy}>
                {busy ? "Adding…" : "Add them"}
              </button>
            </form>
          )}
        </>
      ) : (
        <Directory />
      )}
    </main>
  );
}

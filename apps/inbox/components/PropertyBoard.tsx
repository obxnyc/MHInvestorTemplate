"use client";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import dynamicImport from "next/dynamic";
import { useRouter } from "next/navigation";
import BackLink from "@/components/BackLink";
import Confirm from "@/components/Confirm";
import AddressPicker, { type Place } from "@/components/AddressPicker";
import OwnerPicker, { type Owner } from "@/components/OwnerPicker";
import { KIND_LIST, kindOf, nextCode, unitWord, type Kind } from "@/lib/property";
import { money } from "@/lib/prices";
import { spell, howLong, worrying } from "@/lib/empty";

export type Unit = {
  id: string; label: string; bedrooms: number | null; bathrooms: number | null;
  square_feet: number | null; monthly_rent: number | null;
  is_vacant: boolean; available_on: string | null;
  /** When it went empty, and whether that date was measured or carried over
   *  from before anything was measuring. Both null until 037 runs. */
  vacant_since: string | null; vacant_since_estimated: boolean;
  /** The one thing stopping it being let. */
  blocker: string | null;
  /** The office's word on it (052): ready to show, being made ready, or
   *  neither. Separate from is_vacant, which is Rent Manager's and counts
   *  every bare pad. Undefined until 052 runs. */
  listing?: "for_rent" | "upcoming" | null;
  ready_on?: string | null;
  home_owner: "ours" | "theirs" | "none";
  home_year: number | null; home_make: string | null; home_serial: string | null;
};
export type Property = {
  id: string; name: string; address: string | null; color: string | null;
  code: string | null;
  ownerId: string | null;
  /** The LLC's name, joined for display. */
  owner: string | null;
  kind: Kind; lat: number | null; lng: number | null; confirmed_at: string | null;
  units: Unit[];
};

export type { Kind };

/**
 * The one thing stopping a lot being let.
 *
 * Saved on leaving the box, and it says which of the three states it is in,
 * because a save that failed and a save that worked look identical from the
 * chair -- the same fault as the chat send and the park layout debounce.
 */
function Blocker(
  { unitId, was, busy, onSaved }:
  { unitId: string; was: string | null; busy: boolean; onSaved: () => void },
) {
  const [text, setText] = useState(was ?? "");
  const [state, setState] = useState<"idle" | "saving" | "saved" | "failed">("idle");

  // Somebody else's edit, or a reload, has to win over a box nobody is
  // typing in -- otherwise this shows yesterday's answer for the rest of the
  // session. A box being typed in is left alone.
  useEffect(() => {
    setState((st) => { if (st === "idle") setText(was ?? ""); return st; });
  }, [was]);

  const save = async () => {
    const next = text.trim();
    if (next === (was ?? "")) { setState("idle"); return; }
    setState("saving");
    const res = await fetch(`/api/units/${unitId}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ blocker: next }),
    }).catch(() => null);
    if (!res || !res.ok) { setState("failed"); return; }
    setState("saved");
    onSaved();
  };

  return (
    <span className="ublock">
      <input className="ublockin" value={text} disabled={busy}
             placeholder="What is stopping it?"
             aria-label="What is stopping this lot being let"
             onChange={(e) => { setText(e.target.value); setState("idle"); }}
             onBlur={save}
             onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }} />
      {state === "saving" ? <span className="ublocksay">Saving…</span>
       : state === "saved" ? <span className="ublocksay">Saved</span>
       : state === "failed" ? (
         <button className="mini" onClick={save}>Didn&apos;t save — try again</button>
       ) : null}
    </span>
  );
}

/**
 * For rent, upcoming, or neither -- what puts a home on the morning report's
 * vacancy list.
 *
 * A select rather than two buttons because there are three answers, and the
 * third ("not listed") is the one most homes have. The ready date appears
 * only for upcoming, the one state it means anything in.
 */
function Listing(
  { unit, busy, call }:
  { unit: Unit; busy: boolean;
    call: (url: string, method: string, body?: unknown) => Promise<Record<string, unknown> | null> },
) {
  const now = unit.listing ?? "";
  return (
    <span className="ulisting">
      <select value={now} disabled={busy}
              aria-label={`Listing for ${unit.label}`}
              onChange={(e) => call(`/api/units/${unit.id}`, "PATCH", { listing: e.target.value })}>
        <option value="">Not listed</option>
        <option value="for_rent">For rent</option>
        <option value="upcoming">Upcoming</option>
      </select>
      {now === "upcoming" && (
        <input type="date" value={unit.ready_on ?? ""} disabled={busy}
               aria-label={`When ${unit.label} will be ready`}
               title="When it should be ready to show"
               onChange={(e) => call(`/api/units/${unit.id}`, "PATCH", { readyOn: e.target.value })} />
      )}
    </span>
  );
}

/**
 * Every property, and every lot in it.
 *
 * One screen rather than a list that opens a page per park, because the useful
 * question is nearly always comparative -- which ones are empty, what is the
 * rent roll, where is the hole -- and an accordion answers it without a
 * navigation each time.
 *
 * Vacancy is editable from the row. It is the field the dashboard prices, and
 * there is no import feeding it yet, so a lot that has been let has to be
 * markable by the person who let it.
 */
export default function PropertyBoard(
  { properties, ready, clock, listing = false, canEdit, canDelete }:
  { properties: Property[]; ready: boolean; clock: boolean;
    /** Whether 052's listing columns came back with the rows. */
    listing?: boolean;
    canEdit: boolean; canDelete: boolean },
) {
  const router = useRouter();
  const [, start] = useTransition();
  /**
   * Everything shut, every time.
   *
   * It used to open whichever park happened to sort first, which is a
   * decision the screen has no business making: the list is for finding
   * the one you want, and one of them being open is one of them being
   * answered for you. Worse, it came back open on every visit, so the
   * same park was in the way of the list however many times you closed
   * it.
   */
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [editProp, setEditProp] = useState<Property | null>(null);
  // What is about to be deleted, if anything. Nothing destructive happens
  // straight from a click in this screen.
  const [confirming, setConfirming] =
    useState<{ kind: "property" | "unit"; id: string; label: string } | null>(null);
  const [owners, setOwners] = useState<Owner[]>([]);
  const [groupBy, setGroupBy] = useState<"owner" | "kind" | "none">("none");
  /* FINDING ONE, rather than scrolling past a hundred and thirteen
     others. The list is a hundred and fourteen properties long and the
     only way to reach one was the scrollbar. */
  const [find, setFind] = useState("");

  useEffect(() => {
    fetch("/api/owners").then((r) => r.json())
      .then((d) => setOwners(d.owners ?? [])).catch(() => {});
  }, []);

  /** A new LLC goes into the list in place rather than through a reload, so
   *  the half-filled property form underneath survives making one. */
  const addOwner = (o: Owner) =>
    setOwners((list) => [...list, o].sort((a, b) => a.name.localeCompare(b.name)));

  // Every code already spoken for, so the add form can say which one this
  // property is about to get. The database still decides -- this is a
  // preview, and it says "about to be" rather than claiming it.
  const takenCodes = properties.map((p) => p.code).filter(Boolean) as string[];
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const refresh = () => start(() => router.refresh());

  async function call(url: string, method: string, body?: unknown) {
    setBusy(true); setError(null); setDone(null);
    const res = await fetch(url, {
      method,
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
    const out = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) { setError(out.error ?? "That didn't work."); return null; }
    refresh();
    return out as Record<string, unknown>;
  }

  /**
   * The properties the search leaves.
   *
   * Name, address, owner, code and the type -- and the LOT LABELS too,
   * because "3107" is how somebody asks for a park they cannot name,
   * and a search that cannot answer that sends them back to the
   * scrollbar it was meant to replace.
   */
  const found = useMemo(() => {
    const q = find.trim().toLowerCase();
    if (!q) return properties;
    return properties.filter((p) =>
      p.name.toLowerCase().includes(q)
      || (p.address ?? "").toLowerCase().includes(q)
      || (p.owner ?? "").toLowerCase().includes(q)
      || (p.code ?? "").toLowerCase().includes(q)
      || kindOf(p.kind).label.toLowerCase().includes(q)
      || p.units.some((u) => (u.label ?? "").toLowerCase().includes(q)));
  }, [properties, find]);

  /** One unnamed group when grouping is off, so the list renders the same way
   *  either way rather than through two branches that drift apart. */
  const groups: [string | null, Property[]][] = (() => {
    if (groupBy === "none") return [[null, found]];
    const by = new Map<string, Property[]>();
    for (const p of found) {
      const key = groupBy === "owner"
        ? (p.owner ?? "No owner set")
        : kindOf(p.kind).label;
      (by.get(key) ?? by.set(key, []).get(key)!).push(p);
    }
    return [...by.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  })();

  const totals = properties.reduce((a, p) => {
    for (const u of p.units) {
      a.units++;
      if (u.is_vacant) { a.vacant++; a.lost += Number(u.monthly_rent ?? 0); }
      else a.roll += Number(u.monthly_rent ?? 0);
    }
    return a;
  }, { units: 0, vacant: 0, roll: 0, lost: 0 });

  return (
    <main className="people">
      <BackLink fallback="/home" />
      {/* ADD A PROPERTY BELONGS AT THE TOP. It was the last element on
          the page, under a hundred and fourteen cards -- so adding one
          began with scrolling past every property you already own. */}
      <div className="proptop">
        <h1 className="pagetitle">Properties</h1>
        {canEdit && !adding && (
          <button className="btn pri" onClick={() => setAdding(true)}>
            Add a property
          </button>
        )}
      </div>
      <p className="muted">
        {properties.length
          ? `${properties.length} ${properties.length === 1 ? "property" : "properties"}`
            + ` · ${totals.units} lots · ${totals.vacant} empty`
            + ` · ${money(totals.roll * 100)}/mo let`
            + (totals.lost ? ` · ${money(totals.lost * 100)}/mo empty` : "")
          : "Nothing here yet. Add the first one above."}
      </p>

      {error && <p className="err">{error}</p>}
      {done && <p className="okmsg">{done}</p>}

      {/* Open where the button is, so what you typed and whether it took
          are on the same screen. */}
      {canEdit && adding && (
        <AddProperty busy={busy} owners={owners} ready={ready}
                     taken={takenCodes} onOwnerAdded={addOwner}
                     onCancel={() => setAdding(false)}
                     onAdd={async (body) => {
                       const out = await call("/api/properties", "POST", body);
                       if (!out) return;
                       setAdding(false);
                       setOpen(String(out.id));
                       /* It saved, but without its code or its type. Said
                          plainly: a property that quietly came out
                          unidentified is a bug nobody can explain later. */
                       if (out.pending) setError(String(out.pending));
                     }} />
      )}

      {/* Said once, at the top, rather than leaving three features quietly
          missing and letting somebody work out why the codes never appear. */}
      {!ready && canEdit && (
        <p className="notice">
          Property codes, types and owner LLCs are waiting on migrations 016
          and 017 being run on the database. Properties still add and list
          without them — they just come out unidentified.
        </p>
      )}

      {properties.length > 1 && (
        <div className="propbar">
          <label className="propfind">
            <input value={find} onChange={(e) => setFind(e.target.value)}
                   placeholder="Find a property, owner, address or lot" />
            {find && (
              <button type="button" className="propclear"
                      onClick={() => setFind("")} aria-label="Clear">×</button>
            )}
          </label>
          <div className="groupbar">
            <span>Group by</span>
            {([["none", "Nothing"], ["owner", "Owner"], ["kind", "Type"]] as const)
              .map(([k, label]) => (
                <button key={k} className={groupBy === k ? "on" : ""}
                        onClick={() => setGroupBy(k)}>{label}</button>
              ))}
          </div>
        </div>
      )}

      {/* What the search left, said out loud. A list that silently shows
          eleven of a hundred and fourteen is a list somebody reads as
          the whole of what they own. */}
      {find.trim() && (
        <p className="muted">
          {found.length === 0
            ? `Nothing matches “${find.trim()}”.`
            : `${found.length} of ${properties.length} match `
              + `“${find.trim()}”.`}
        </p>
      )}

      {groups.map(([heading, inGroup]) => (
      <section key={heading} className="propgroup">
        {heading && <h2 className="grouphead">{heading}</h2>}
      <ul className="proplist">
        {inGroup.map((p) => {
          const vacant = p.units.filter((u) => u.is_vacant).length;
          const isOpen = open === p.id;
          return (
            <li key={p.id} className="propcard">
              <button className="prophead" aria-expanded={isOpen}
                      onClick={() => setOpen(isOpen ? null : p.id)}>
                <span className="pdot" style={{ background: p.color ?? "var(--faint)" }} />
                <span className="propname">
                  {p.name}
                  <span className="propaddr">
                    {[p.owner, p.address].filter(Boolean).join(" · ") || "No address set"}
                  </span>
                </span>
                <span className="propcount">
                  {p.code && <span className="propcode">{p.code}</span>}
                  <span className="kindtag">{kindOf(p.kind).label}</span>
                  {/* A single-dwelling property does not report a count of one.
                      "1 home" under a house is noise. */}
                  {kindOf(p.kind).holds !== "one"
                    && `${p.units.length} ${unitWord(p.kind, p.units.length)}`}
                  {vacant ? <span className="pill warn">{vacant} empty</span> : null}
                  {p.lat !== null && !p.confirmed_at && (
                    <span className="pill gray" title="Nobody has checked the aerial">
                      unchecked
                    </span>
                  )}
                </span>
                <span className="propgo" aria-hidden="true">{isOpen ? "▾" : "▸"}</span>
              </button>

              {isOpen && (
                <div className="propbody">
                  {p.units.length === 0 && kindOf(p.kind).holds === "one" ? (
                    <p className="dashnone">
                      Nothing recorded about this one yet. Use Details to add
                      beds, baths and what it asks.
                    </p>
                  ) : p.units.length ? (
                    <ul className="unitlist">
                      {p.units.map((u) => (
                        <li key={u.id} className={u.is_vacant ? "vacant" : ""}>
                          <span className="ulabel">{u.label}</span>
                          <span className="uspec">
                            {[u.bedrooms ? `${u.bedrooms} bed` : null,
                              u.bathrooms ? `${u.bathrooms} bath` : null,
                              u.square_feet ? `${u.square_feet.toLocaleString()} sq ft` : null]
                              .filter(Boolean).join(" · ") || "—"}
                          </span>
                          <span className="urent">
                            {u.monthly_rent ? `${money(Number(u.monthly_rent) * 100)}/mo` : "—"}
                          </span>
                          {p.kind === "mhp" && (
                            /* The distinction the whole park turns on. Shown on
                               every lot rather than only where it is unusual,
                               because "whose home is that" is the question and
                               a blank would read as an answer. */
                            <span className={`whose ${u.home_owner}`}>
                              {u.home_owner === "ours" ? "Our home"
                                : u.home_owner === "theirs" ? "Their home" : "Bare lot"}
                              {u.home_serial ? <span className="serial">{u.home_serial}</span> : null}
                            </span>
                          )}
                          <span className={`ustate ${u.is_vacant ? "isvacant" : ""}`}>
                            {u.is_vacant ? "Empty" : "Let"}
                          </span>
                          {u.is_vacant && (
                            /* How long, and why. Twelve lots empty is a
                               number; one empty since July waiting on a floor
                               and one empty since Tuesday waiting on a
                               showing are two different problems, and the
                               count alone cannot tell them apart.

                               No clock at all is said as no clock. Drawing a
                               lot nobody has measured as empty since today is
                               what every lot would read as the morning 037 is
                               run, and it is the one number nobody should
                               plan around. */
                            <span className="uempty">
                              {!clock ? (
                                <span className="unoclock">Run migration 037 for the clock</span>
                              ) : (
                                <span className={worrying(spell(u.vacant_since,
                                                  { estimated: u.vacant_since_estimated }))
                                                 ? "uslow" : ""}>
                                  {howLong(spell(u.vacant_since,
                                           { estimated: u.vacant_since_estimated }))
                                   ?? "Empty, nobody has been counting"}
                                </span>
                              )}
                              {clock && canEdit ? (
                                <Blocker unitId={u.id} was={u.blocker} busy={busy}
                                         onSaved={refresh} />
                              ) : u.blocker ? (
                                <span className="ublockread">{u.blocker}</span>
                              ) : null}
                            </span>
                          )}
                          {listing && (canEdit
                            ? <Listing unit={u} busy={busy} call={call} />
                            : u.listing ? (
                              <span className="ulisting">
                                {u.listing === "for_rent" ? "For rent"
                                  : `Upcoming${u.ready_on ? `, ready ${u.ready_on}` : ""}`}
                              </span>
                            ) : null)}
                          {canEdit && (
                            <>
                              <button className="mini" disabled={busy}
                                      onClick={() => call(`/api/units/${u.id}`, "PATCH",
                                                          { isVacant: !u.is_vacant })}>
                                {u.is_vacant ? "Mark let" : "Mark empty"}
                              </button>
                              <button className="mini" disabled={busy}
                                      onClick={() => setEditing(editing === u.id ? null : u.id)}>
                                {editing === u.id ? "Done" : "Details"}
                              </button>
                            </>
                          )}
                          {canDelete && (
                            <button className="mini danger" disabled={busy}
                                    onClick={() => setConfirming({
                                      kind: "unit", id: u.id,
                                      label: `${unitWord(p.kind, 1)} ${u.label}`,
                                    })}>
                              Remove
                            </button>
                          )}
                          {editing === u.id && canEdit && (
                            <UnitDetail unit={u} isPark={p.kind === "mhp"} busy={busy}
                                        onSave={async (body) => {
                                          if (await call(`/api/units/${u.id}`, "PATCH", body)) {
                                            setEditing(null);
                                          }
                                        }} />
                          )}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="dashnone">
                      No {unitWord(p.kind, 2)} on this one yet.
                    </p>
                  )}

                  {/* A house has one dwelling and it is the house. Offering a
                      list of lots under a single-family home is what made an
                      empty property say "no lots on this one yet". */}
                  {canEdit && kindOf(p.kind).holds !== "one"
                   && <AddUnits propertyId={p.id} busy={busy}
                                        onAdd={async (body) => {
                                          const out = await call(
                                            `/api/properties/${p.id}`, "POST", body);
                                          if (out) {
                                            const n = Number(out.added ?? 0);
                                            const s = Number(out.skipped ?? 0);
                                            setDone(`${n} added${s ? `, ${s} already there` : ""}.`);
                                          }
                                        }} />}
                  {canEdit && (
                    <div className="propacts">
                      <button className="mini" onClick={() => setEditProp(p)}>
                        Edit this property
                      </button>
                      {/* The picture answers "which one is lot 34", which no
                          list ever will. */}
                      {/* HOW MANY HOMES IT HOLDS IS NOT WHETHER IT CAN BE
                          DRAWN. This used to send anything but a park to the
                          aerial pin map, on the reasoning that for a single
                          house "the pin IS the answer" -- true while a house
                          and its land were one thing we owned.

                          127 Cherokee Park Rd is not that. The land is ours
                          and the HOME on it belongs to RNMK, who pay lot rent
                          on it like any investor in a park. A home that is
                          somebody else's asset standing on our ground is a
                          rectangle whose position matters, whoever holds the
                          deed to the field -- so it gets the screen that
                          draws the parcel, puts the home on it, and opens the
                          owner behind it. Economically this is a park with
                          one lot, and it is drawn like one.

                          The same shape this file keeps a list of: a question
                          answered by a narrower one that happened to agree
                          until the business changed. */}
                      <a className="mini"
                         href={`/properties/${p.id}/plan`}>
                        Map of {kindOf(p.kind).holds === "many" ? "the lots" : "the home"}
                      </a>
                      {/* Nothing is taken away: the aerial, which was all a
                          single house ever had, keeps its own way in. */}
                      {kindOf(p.kind).holds !== "many" && (
                        <a className="mini" href={`/properties/${p.id}/map`}>
                          Aerial photo
                        </a>
                      )}
                      {canDelete && (
                        <button className="mini danger" disabled={busy}
                                onClick={() => setConfirming({
                                  kind: "property", id: p.id,
                                  label: p.code ? `${p.code} · ${p.name}` : p.name,
                                })}>
                          Delete
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      </section>
      ))}

      {confirming && (
        <Confirm
          what={confirming.label}
          busy={busy}
          detail={confirming.kind === "property"
            ? "The property and every unit under it go with it. Anything already"
              + " filed against it will refuse the delete rather than lose its"
              + " address — but nothing here can be undone."
            : "It goes, along with anything recorded about the home on it."}
          onCancel={() => setConfirming(null)}
          onConfirm={async () => {
            const url = confirming.kind === "property"
              ? `/api/properties/${confirming.id}`
              : `/api/units/${confirming.id}`;
            // Closed either way. A refusal -- something is filed against it --
            // comes back as the error banner at the top of the screen, which is
            // where every other failure on this page already appears.
            await call(url, "DELETE");
            setConfirming(null);
          }} />
      )}

      {editProp && (
        <EditProperty property={editProp} owners={owners} ready={ready}
                      busy={busy} onOwnerAdded={addOwner}
                      onClose={() => setEditProp(null)}
                      onSave={async (patch) => {
                        if (await call(`/api/properties/${editProp.id}`, "PATCH", patch)) {
                          setEditProp(null);
                        }
                      }} />
      )}

      {/* The form that used to live here is at the top now, beside the
          button that opens it. Filling it in at the bottom of a hundred
          and fourteen cards meant scrolling back up to see whether it
          had worked. */}
    </main>
  );
}

function AddProperty(
  { busy, owners, ready, taken, onOwnerAdded, onAdd, onCancel }:
  { busy: boolean; owners: Owner[]; ready: boolean; taken: string[];
    onOwnerAdded: (o: Owner) => void;
    onAdd: (b: Record<string, unknown>) => void; onCancel: () => void },
) {
  const [name, setName] = useState("");
  const [kind, setKind] = useState<Kind>("sfh");
  const [ownerId, setOwnerId] = useState("");
  const [place, setPlace] = useState<Place>(
    { address: "", lat: null, lng: null, placeId: null, confirmed: false });

  // The name is nearly always the address for a single house, and nearly never
  // for a park. Filled in from the address only while nobody has typed a name,
  // so it helps without ever overwriting a real one.
  const touched = useRef(false);
  const nameValue = name || (touched.current ? "" : place.address.split(",")[0] ?? "");

  return (
    <form className="addbox" onSubmit={(e) => {
      e.preventDefault();
      onAdd({ name: nameValue, kind, ownerId, address: place.address,
              lat: place.lat, lng: place.lng, placeId: place.placeId,
              confirmed: place.confirmed });
    }}>
      <h2>Add a property</h2>

      <AddressPicker value={place} onChange={setPlace} />

      <label htmlFor="pk">What is it</label>
      <select id="pk" value={kind} onChange={(e) => setKind(e.target.value as Kind)}>
        {KIND_LIST.map(([k, spec]) => <option key={k} value={k}>{spec.label}</option>)}
      </select>
      {kind === "mhp" && (
        <p className="hint">
          You own the dirt. Add the lots underneath, and each one records whether
          the home standing on it is yours or the resident&rsquo;s.
        </p>
      )}
      {kindOf(kind).holds === "one" && (
        <p className="hint">
          One dwelling, made for you. There are no lots to add — beds, baths and
          rent go on the property itself.
        </p>
      )}

      {/* What it will be filed as. Directly under the type, because the type
          is what decides it -- watching SFH-002 turn into MHP-001 is what
          makes the code mean something rather than being a number that
          appeared afterwards. The database has the last word; this says
          "will be" and not "is". */}
      {ready && (
        <p className="codepreview">
          Will be filed as <strong>{nextCode(kindOf(kind).prefix, taken)}</strong>
        </p>
      )}

      <OwnerPicker id="po" value={ownerId} owners={owners} ready={ready}
                   canAdd onChange={setOwnerId} onAdded={onOwnerAdded} />

      <label htmlFor="pn">
        Name <span className="opt">— what everyone calls it</span>
      </label>
      <input id="pn" value={nameValue} required
             onChange={(e) => { touched.current = true; setName(e.target.value); }}
             placeholder={kind === "mhp" ? "Oak Grove" : "118 Rosebud Ave"} />

      <div className="acts">
        <button type="button" className="btn" onClick={onCancel}>Cancel</button>
        <button type="submit" className="btn pri"
                disabled={busy || nameValue.trim().length < 2}>
          {busy ? "Adding…" : "Add it"}
        </button>
      </div>
    </form>
  );
}

function AddUnits(
  { propertyId, busy, onAdd }:
  { propertyId: string; busy: boolean; onAdd: (b: Record<string, string>) => void },
) {
  const [labels, setLabels] = useState("");
  const [bedrooms, setBedrooms] = useState("");
  const [rent, setRent] = useState("");
  return (
    <form className="addunits" key={propertyId}
          onSubmit={(e) => { e.preventDefault(); onAdd({ labels, bedrooms, rent }); setLabels(""); }}>
      <label htmlFor={`u${propertyId}`}>
        Add lots <span className="opt">— &ldquo;1-24&rdquo; or &ldquo;1, 3, 5&rdquo;</span>
      </label>
      <div className="unitrow">
        <input id={`u${propertyId}`} value={labels} required
               onChange={(e) => setLabels(e.target.value)} placeholder="1-24" />
        <input value={bedrooms} onChange={(e) => setBedrooms(e.target.value)}
               inputMode="numeric" placeholder="beds" aria-label="Bedrooms" />
        <input value={rent} onChange={(e) => setRent(e.target.value)}
               inputMode="decimal" placeholder="rent" aria-label="Monthly rent" />
        <button className="btn" disabled={busy || !labels.trim()}>Add</button>
      </div>
    </form>
  );
}


/** Everything about one unit that is not worth a row of its own. Opened per
 *  lot rather than shown always: a park with ninety lots would otherwise be a
 *  wall of empty boxes. */
function UnitDetail(
  { unit, isPark, busy, onSave }:
  { unit: Unit; isPark: boolean; busy: boolean;
    onSave: (b: Record<string, unknown>) => void },
) {
  const [beds, setBeds] = useState(unit.bedrooms?.toString() ?? "");
  const [baths, setBaths] = useState(unit.bathrooms?.toString() ?? "");
  const [sqft, setSqft] = useState(unit.square_feet?.toString() ?? "");
  const [rent, setRent] = useState(unit.monthly_rent?.toString() ?? "");
  const [owner, setOwner] = useState(unit.home_owner);
  const [year, setYear] = useState(unit.home_year?.toString() ?? "");
  const [make, setMake] = useState(unit.home_make ?? "");
  const [serial, setSerial] = useState(unit.home_serial ?? "");

  return (
    <div className="udetail">
      <div className="ufields">
        <label>Beds<input value={beds} inputMode="numeric"
                          onChange={(e) => setBeds(e.target.value)} /></label>
        <label>Baths<input value={baths} inputMode="decimal"
                           onChange={(e) => setBaths(e.target.value)} /></label>
        <label>Sq ft<input value={sqft} inputMode="numeric"
                           onChange={(e) => setSqft(e.target.value)} /></label>
        <label>Rent<input value={rent} inputMode="decimal"
                          onChange={(e) => setRent(e.target.value)} /></label>
      </div>

      {isPark && (
        <>
          <label className="ufull">
            Whose home is on it
            <select value={owner} onChange={(e) => setOwner(e.target.value as Unit["home_owner"])}>
              <option value="ours">Ours — we own the home too</option>
              <option value="theirs">Theirs — they own the home, we rent the lot</option>
              <option value="none">Nothing on it — bare lot</option>
            </select>
          </label>
          {owner !== "none" && (
            <div className="ufields">
              <label>Year<input value={year} inputMode="numeric"
                                onChange={(e) => setYear(e.target.value)} /></label>
              <label>Make<input value={make} onChange={(e) => setMake(e.target.value)} /></label>
              <label className="uwide">
                Serial / VIN
                <input value={serial} onChange={(e) => setSerial(e.target.value)} />
              </label>
            </div>
          )}
          {owner !== "none" && (
            <p className="hint">
              The serial is what a title, an insurance policy and a transport
              permit are all keyed on, and it is the one nobody can find when
              it is needed.
            </p>
          )}
        </>
      )}

      <button className="btn pri mini" disabled={busy}
              onClick={() => onSave({
                bedrooms: beds, bathrooms: baths, squareFeet: sqft, rent,
                ...(isPark ? { homeOwner: owner, homeYear: year,
                               homeMake: make, homeSerial: serial } : {}),
              })}>
        {busy ? "Saving…" : "Save"}
      </button>
    </div>
  );
}


/** Changing a property after the fact.
 *
 *  Everything except the code, which is deliberately fixed: it is what a work
 *  order, a lease and a bank line are filed under, and an identifier that can
 *  be edited is one nobody can rely on. Rename it instead, which is free.
 */
function EditProperty(
  { property, owners, ready, busy, onOwnerAdded, onSave, onClose }:
  {
    property: Property;
    owners: Owner[];
    ready: boolean;
    busy: boolean;
    onOwnerAdded: (o: Owner) => void;
    onSave: (patch: Record<string, unknown>) => void;
    onClose: () => void;
  },
) {
  const [name, setName] = useState(property.name);
  const [kind, setKind] = useState<Kind>(property.kind);
  const [ownerId, setOwnerId] = useState(property.ownerId ?? "");
  const [place, setPlace] = useState<Place>({
    address: property.address ?? "",
    lat: property.lat, lng: property.lng,
    placeId: null, confirmed: Boolean(property.confirmed_at),
  });

  return (
    <div className="modal" role="dialog" aria-modal="true" aria-label="Edit property"
         onClick={onClose}>
      <div className="sheet wide" onClick={(e) => e.stopPropagation()}>
        <h3>{property.code ? `${property.code} · ` : ""}{property.name}</h3>

        <label className="fieldlab" htmlFor="en">Name</label>
        <input id="en" value={name} onChange={(e) => setName(e.target.value)} />

        <label className="fieldlab" htmlFor="ek">What it is</label>
        <select id="ek" value={kind} onChange={(e) => setKind(e.target.value as Kind)}>
          {KIND_LIST.map(([k, spec]) => <option key={k} value={k}>{spec.label}</option>)}
        </select>
        {kind !== property.kind && (
          <p className="hint">
            The code stays {property.code} — it identifies this property rather
            than describing it, and anything already filed under it still points
            here.
          </p>
        )}

        <OwnerPicker id="eo" value={ownerId} owners={owners} ready={ready}
                     canAdd onChange={setOwnerId} onAdded={onOwnerAdded} />

        <AddressPicker value={place} onChange={setPlace} />

        <div className="acts">
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button type="button" className="btn pri" disabled={busy || name.trim().length < 2}
                  onClick={() => onSave({
                    name, kind, ownerId,
                    address: place.address,
                    lat: place.lat, lng: place.lng,
                    placeId: place.placeId, confirmed: place.confirmed,
                  })}>
            {busy ? "Saving…" : "Save"}
          </button>
        </div>
      </div>
    </div>
  );
}

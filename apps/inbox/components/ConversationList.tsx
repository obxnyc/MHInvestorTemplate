import Link from "next/link";
import { supabaseServer, requireStaff } from "@/lib/supabase-server";
import { threadLabel, prettyPhone, timeAgo, initials } from "@/lib/format";
import Avatar from "@/components/Avatar";
import { CATEGORIES, CAT_TAB, catLabel, placeName, propertyOf, type Category } from "@/lib/category";
import { plainSubject } from "@/lib/desk";
import { urgencyLabel } from "@/lib/jobs";
import Search from "@/components/Search";
import QueueSelects from "@/components/QueueSelects";

export type ListFilters = { show?: string; who?: string; q?: string; cat?: string };

/** The list of conversations, rendered beside whatever is open.
 *
 *  It was a page once, which meant opening a conversation REPLACED it: the
 *  two-pane view was two separate pages that happened to look like one, and
 *  moving between threads went list, thread, back, list. That is not an inbox.
 *
 *  `basePath` is what keeps it honest -- the filter links rebuild the current
 *  URL rather than jumping home, so changing a filter while reading a thread
 *  keeps the thread open. */
export default async function ConversationList(
  { filters, selectedId, basePath = "/" }:
  { filters: ListFilters; selectedId?: string; basePath?: string },
) {
  const staff = await requireStaff();
  const { show = "open", who = "everyone", q = "", cat = "all" } = filters;
  const supabase = await supabaseServer();

  let query = supabase
    .from("conversations")
    // One string literal, not a concatenation: supabase-js infers the row type
    // from the literal, and anything it cannot read collapses the result to an
    // error type.
    .select("id, category, source, status, assigned_to, closure_prompts, category_confidence, last_message_at, last_message_preview, subject, private_to, units(label, properties(name, color)), contacts(id, phone, full_name, party, language, unit_id, units(label, properties(name, color))), staff:assigned_to(full_name)")
    .order("last_message_at", { ascending: false })
    .limit(200);

  if (show === "open") query = query.eq("status", "open");
  if (show === "closed") query = query.eq("status", "closed");
  /* The Unread tab matched NO branch here, so it fell through to no status
     filter at all and showed every conversation, closed ones included -- a
     tab that looked like a filter and was a no-op. Narrowing to open is only
     half of it; which of those are unread cannot be asked of the database,
     because it depends on the newest INBOUND message, so the rest is done
     below once that is known. */
  if (show === "unread") query = query.eq("status", "open");
  if (show === "closing") query = query.gt("closure_prompts", 0).eq("status", "open");
  if (show === "review") query = query.lt("category_confidence", 0.75).eq("status", "open");
  // The category tab narrows whatever the status tab already chose, so
  // "Closed + Maintenance" is a real view rather than two competing filters.
  if (cat !== "all" && CATEGORIES.includes(cat as Category)) query = query.eq("category", cat);
  if (who === "unclaimed") query = query.is("assigned_to", null);
  if (who === "mine") query = query.eq("assigned_to", staff!.id);
  if (q) query = query.or(`subject.ilike.%${q}%,last_message_preview.ilike.%${q}%`);

  // Conversations with people outside, and threads with colleagues, in one
  // list. You do not keep a second app open to ask Hannah whether she rang the
  // plumber -- and what keeps that safe is that a staff thread is plainly
  // marked and has no phone number on it to send anything to.
  const staffThreads = supabase
    .from("dm_members")
    .select("last_read_at, thread:thread_id(id, title, last_at, dm_members(staff:staff_id(id, full_name)), dm_messages(body, created_at, author_id))")
    .eq("staff_id", staff!.id);

  /* AT THE END, always. A query inserted into the middle of this hands
     every one after it the wrong rows, and it compiles, because the shapes
     are compatible often enough. Already cost a round on the dashboard. */
  const [{ data: rows }, { data: counts }, { count: unclaimed }, { count: closing }, { data: dms },
         { data: tickets }] =
    await Promise.all([
      query,
      supabase.from("open_category_counts").select("category, total, unclaimed"),
      supabase.from("conversations").select("id", { count: "exact", head: true })
        .eq("status", "open").is("assigned_to", null),
      supabase.from("conversations").select("id", { count: "exact", head: true })
        .eq("status", "open").gt("closure_prompts", 0),
      staffThreads,
      /* WHICH THREADS ARE A JOB, not merely which are ABOUT maintenance.
         "The user interface discerning between communication and
         maintenance tickets is not easy to tell the difference between."
         Both were a small uppercase pill in a soft colour; the only thing
         separating a broken boiler from a wrong number was the shade.
         A ticket is a different KIND of row and now says so. */
      supabase.from("work_orders")
        .select("conversation_id, urgency, status")
        .not("conversation_id", "is", null)
        .not("status", "in", "(done,cancelled)"),
    ]);

  /** The worst open job on each thread. Worst, not newest: a thread with an
   *  emergency and a nicety on it is an emergency. */
  const ticketOn = new Map<string, { urgency: number | null; status: string }>();
  for (const t of (tickets ?? []) as { conversation_id: string | null;
                                       urgency: number | null; status: string }[]) {
    if (!t.conversation_id) continue;
    const had = ticketOn.get(t.conversation_id);
    if (!had || (t.urgency ?? 3) < (had.urgency ?? 3)) {
      ticketOn.set(t.conversation_id, { urgency: t.urgency, status: t.status });
    }
  }

  const staffRows = (dms ?? []).map((row) => {
    const t = row.thread as unknown as {
      id: string; title: string | null; last_at: string;
      dm_members: { staff: { id: string; full_name: string } | null }[];
      dm_messages: { body: string; created_at: string; author_id: string | null }[];
    };
    const others = (t.dm_members ?? []).map((m) => m.staff)
      .filter((x): x is { id: string; full_name: string } => Boolean(x) && x!.id !== staff!.id);
    const last = (t.dm_messages ?? [])
      .sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
    return {
      id: t.id,
      name: t.title ?? (others.map((o) => o.full_name).join(", ") || "Just you"),
      at: last?.created_at ?? t.last_at,
      preview: last?.body ?? "No messages yet",
      unread: Boolean(last && last.author_id !== staff!.id
        && (!row.last_read_at || last.created_at > row.last_read_at)),
    };
  })
    // Only when nothing narrower is being asked for: a staff thread is not a
    // maintenance request and must not pad out a filtered queue.
    .filter(() => cat === "all" && who === "everyone" && show !== "closed"
      && (!q || true))
    .filter((r) => !q || r.name.toLowerCase().includes(q.toLowerCase())
      || r.preview.toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => b.at.localeCompare(a.at));

  /* IS THERE SOMETHING HERE I HAVE NOT SEEN.
   *
   * `conversation_reads` has existed since migration 003 and this list has
   * never asked it, so a text arriving carried no mark at all while a staff
   * thread did -- the one kind of message that is always from outside was the
   * one kind that looked read.
   *
   * It is NOT `last_message_at > last_read_at`. The newest message on a thread
   * is very often one we sent, and a queue that lights up for our own replies
   * is a queue nobody believes by the end of the week. The question is whether
   * the newest message FROM OUTSIDE is newer than the last time I looked, so
   * that is what is asked: the newest inbound per conversation.
   *
   * A conversation with inbound messages and no read row at all is unread --
   * nobody has opened it. Null is "nobody has looked", not "looked at zero". */
  const ids = (rows ?? []).map((c) => c.id);
  const [{ data: reads }, { data: inbound }] = ids.length
    ? await Promise.all([
        supabase.from("conversation_reads")
          .select("conversation_id, last_read_at").eq("staff_id", staff!.id)
          .in("conversation_id", ids),
        supabase.from("messages")
          .select("conversation_id, created_at").in("conversation_id", ids)
          .eq("direction", "inbound")
          .order("created_at", { ascending: false }).limit(2000),
      ])
    : [{ data: [] }, { data: [] }];

  const readAt = new Map((reads ?? []).map(
    (r) => [r.conversation_id as string, r.last_read_at as string]));
  // Ordered newest first, so the first one seen for a conversation is its newest.
  const lastIn = new Map<string, string>();
  for (const m of inbound ?? []) {
    if (!lastIn.has(m.conversation_id as string)) {
      lastIn.set(m.conversation_id as string, m.created_at as string);
    }
  }
  const isUnread = (id: string) => {
    const got = lastIn.get(id);
    if (!got) return false;
    const seen = readAt.get(id);
    return !seen || got > seen;
  };

  const byCat = new Map<string, { total: number; unclaimed: number }>(
    (counts ?? []).map((r) => [r.category as string, { total: r.total, unclaimed: r.unclaimed }]),
  );
  const openTotal = [...byCat.values()].reduce((a, b) => a + b.total, 0);

  /** Each filter's default, dropped from the URL so a plain link stays clean.
   *
   *  Per key, not per value. It used to drop any parameter whose value was
   *  "open", "everyone" or "all" whatever key it belonged to -- and the status
   *  filter has a value called "all" that is NOT its default. So clicking All
   *  deleted show=all, which left the bare path, which means show=open: the tab
   *  lit up and the list stayed exactly as it was. */
  const FILTER_DEFAULT: Record<string, string> =
    { show: "open", who: "everyone", cat: "all" };

  const keep = (extra: Record<string, string>, to = basePath) => {
    const p = new URLSearchParams({ show, who, cat, ...(q ? { q } : {}), ...extra });
    for (const [k, v] of [...p]) if (!v || FILTER_DEFAULT[k] === v) p.delete(k);
    const s = p.toString();
    return s ? `${to}?${s}` : to;
  };

  const statusTabs: [string, string][] = [
    ["open", "Open"], ["unread", "Unread"], ["closed", "Closed"],
  ];

  // Empty queues still get a tab. "Maintenance 0" is information — it says
  // nothing is outstanding — whereas a tab that disappears just looks broken.
  const catTabs: [string, string, number][] = [
    ["all", "All", openTotal],
    ...CATEGORIES.map((k) =>
      [k, CAT_TAB[k], byCat.get(k)?.total ?? 0] as [string, string, number]),
  ];

  return (
    <div className="listcol">
        <Search initial={q} />

        <div className="tabsrow">
          <div className="tabs">
            {statusTabs.map(([k, label]) => (
              <Link key={k} href={keep({ show: k })} className={show === k ? "on" : ""}>
                {label}
              </Link>
            ))}
          </div>
        </div>

        {/* Two menus where there were seven chips and two menus. Four rows of
            controls sat above the first message, and somebody new to it had
            to read all of them to learn that none needed pressing. */}
        <QueueSelects cat={cat} who={who} show={show} cats={catTabs}
                      unclaimed={unclaimed ?? 0} closing={closing ?? 0} />

        {/* ONE LIST, NEWEST FIRST.
            These were two lists rendered one after the other -- every staff
            thread above every text -- so a text that arrived just now sat
            under a colleague's message from twenty hours ago and looked like
            nothing had come in. Both halves were correctly sorted; stacking
            them is what threw the order away. The two sorts were each
            answering a narrower question than the screen was asking. */}
        <ul className="rows">
          {(() => {
            const feed = [
            /* The other half of the Unread tab. It cannot be asked of the
               database because it turns on the newest INBOUND message against
               my own read receipt, neither of which is a column on the row. */
            ...staffRows.filter((t) => show !== "unread" || t.unread).map((t) => ({
              at: t.at,
              node: (
              <li key={`dm${t.id}`}>
                <a href={`/team?t=${t.id}`} data-dm={t.id}
                   className={`row cat-staff${t.id === selectedId ? " sel" : ""}`
                   + `${t.unread ? " unread" : ""}`}>
                  <span className="avwrap">
                    <span className="av staffav">{initials(t.name)}</span>
                  </span>
                  <span className="rbody">
                    <span className="rtop">
                      <span className="rname">{t.name}</span>
                      {t.unread && <NewDot />}
                      <span className="rtime">{timeAgo(t.at)}</span>
                    </span>
                    <span className="rprev">{t.preview}</span>
                    <span className="prop">Your team</span>
                  </span>
                </a>
              </li>
              ),
            })),
            ...(rows ?? []).filter((c) => show !== "unread" || isUnread(c.id))
              .map((c) => ({
              at: c.last_message_at,
              node: ((): React.ReactNode => {
              const contact = c.contacts as unknown as
                { id: string; phone: string; full_name: string | null; party: string;
                  language: string | null; unit_id: string | null;
                  units: { label: string | null; properties: { name: string; color: string | null } | null } | null };
              const holder = c.staff as unknown as { full_name: string } | null;
              /* A synthetic key is not a phone number. Intake has to put
                 SOMETHING in `contacts.phone` because the column is not
                 null, so a Rent Manager issue with no tenant on it got
                 `email:rm:issue:251` -- and the inbox listed a column of
                 threads with that as their name. `threadLabel` falls through
                 to what the thread is about instead, which at least says
                 what is wrong with the house. */
              const name = threadLabel(contact?.full_name, contact?.phone,
                plainSubject(c.subject ?? c.last_message_preview));
              const ticket = ticketOn.get(String(c.id)) ?? null;
              const prop = propertyOf(c.units as never, contact?.units as never);
              return (
                <li key={c.id}>
                  {/* A real link, so middle-click and copy-link work and a
                      pasted URL opens the thread. The inbox intercepts the plain
                      click and swaps the pane instead of navigating. */}
                  {/* What the right-click menu needs to act without opening the
                      thread first. Written here because the list already knows
                      all of it -- fetching it again on right-click would be a
                      round trip for a menu that has to feel instant. */}
                  <Link href={`/c/${c.id}`} data-cid={c.id}
                        data-name={name}
                        data-phone={contact?.phone ?? ""}
                        data-contact={contact?.id ?? ""}
                        data-party={contact?.party ?? ""}
                        data-unit={contact?.unit_id ?? ""}
                        data-lang={contact?.language ?? ""}
                        data-cat={c.category}
                        data-named={contact?.full_name ? "1" : "0"}
                        data-claimed={c.assigned_to ? "1" : "0"}
                        data-mine={c.assigned_to === staff?.id ? "1" : "0"}
                        className={`row cat-${c.category}`
                        + `${c.id === selectedId ? " sel" : ""}`
                        + `${isUnread(c.id) ? " unread" : ""}`}
                        aria-current={c.id === selectedId ? "true" : undefined}>
                    <span className="avwrap">
                      <Avatar name={name} />
                      {holder
                        ? <span className="who-pip" title={holder.full_name}>
                            {initials(holder.full_name)}
                          </span>
                        : null}
                    </span>
                    <span className="rbody">
                      <span className="rtop">
                        <span className="rname">{name}</span>
                        {/* A BADGE ONLY WHEN IT CHANGES WHAT YOU DO FIRST.
                            Ticket, category, new, unsure and a closing count
                            could all stand here at once, on every row, and a
                            mark on everything marks nothing. What it is about
                            is a word on the bottom line; the rest are in the
                            Show menu. */}
                        {ticket && urgencyLabel(ticket.urgency) && (
                          <span className={`badge ticket${ticket.urgency === 1 ? " hot" : " warm"}`}>
                            {urgencyLabel(ticket.urgency)}
                          </span>
                        )}
                        {isUnread(c.id) && <NewDot />}
                        {/* Only the people it is private to ever see this row,
                            so the word is for them: a reminder that the others
                            in the office cannot. */}
                        {Boolean((c as { private_to?: string[] | null }).private_to?.length)
                          && <span className="pill gray">private</span>}
                        <span className="rtime">{timeAgo(c.last_message_at)}</span>
                      </span>
                      <span className="rprev">{preview(c.last_message_preview, c.subject)}</span>
                      <span className="prop" title={!prop || prop.exact ? undefined
                        : `From ${name}'s home; none is set on this conversation yet`}>
                        <span className="pname">
                          {[ticket && c.category === "maintenance" ? "Repair" : catLabel(c.category),
                            prop ? placeName(prop) : null].filter(Boolean).join(" · ")}
                        </span>
                      </span>
                    </span>
                  </Link>
                </li>
              );
              })(),
            })),
            ].sort((x, y) => (y.at ?? "").localeCompare(x.at ?? ""));
            /* The empty line keys on WHAT IS RENDERED, not on whether the
               query returned anything. With the Unread tab filtering after the
               query, `rows` can be full while the list is empty -- and "No
               conversations match" under a tab that is doing the matching
               reads as a broken screen rather than as good news. */
            if (feed.length) return feed.map((f) => f.node);
            return (
              <li className="none">
                {show === "unread" ? "Nothing unread. Everything here has been seen."
                                   : "No conversations match."}
              </li>
            );
          })()}
        </ul>
    </div>
  );
}

/** Unread, as a dot. The word is there for a screen reader. */
function NewDot() {
  return <span className="newdot" title="New"><span className="visuallyhidden">new</span></span>;
}

/** The last thing said. A portal request is an email with a form in it, and
 *  its first line is the name of the form; the subject says what is wrong. */
function preview(last: string | null, subject: string | null): string | null {
  if (last && /Tenant Web Access|submitted via TWA|Issue(?: Title)?:/i.test(last)) {
    return plainSubject(subject ?? last) ?? null;
  }
  return plainSubject(last ?? subject) ?? null;
}

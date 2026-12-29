import { wallToUtc } from "./office-hours";
import { ZONE } from "./zone";

/**
 * What is said to a tenant about a visit, and how their answer is read.
 *
 * Pure: words in, a decision out. NUMBERS, because the texting company reads
 * the word CANCEL as "never text me again". A typed yes or no is understood;
 * anything unclear is left for a person and never guessed at.
 */
export type TalkStep = "confirm" | "why" | "window" | "proposed" | "gone" | "other" | "settled";

/** Every step in which the tenant has cancelled and nothing is agreed yet. */
export const OFF: TalkStep[] = ["why", "window", "proposed", "gone", "other"];
/** And the one in which they have been asked and may not have answered. */
export const ASKED: TalkStep[] = ["confirm", ...OFF];

/** How long a tenant has to answer before whoever is going is asked to call. */
export const QUIET = 2 * 3600e3;
/** Between eight and eight here, and not once the reminder itself is due: that
 *  one says the visit is not confirmed. */
export function chaseDue(askedAt: string, visit: string | null, now: number): boolean {
  const hour = Number(new Date(now).toLocaleString("en-US", { timeZone: ZONE, hour: "numeric", hourCycle: "h23" }));
  return now - Date.parse(askedAt) >= QUIET && hour >= 8 && hour < 20
    && (!visit || Date.parse(visit) - now > 45 * 60e3);
}

const bare = (s: string) => s.toLowerCase().replace(/[’']/g, "").replace(/[^a-z0-9\s?ñíáéóú]/g, " ")
  .replace(/\s+/g, " ").trim();
const NUMBER: Record<string, string> = { one: "1", two: "2", three: "3", uno: "1", dos: "2", tres: "3" };
const digit = (s: string) => /^[123]$/.test(NUMBER[s] ?? s) ? (NUMBER[s] ?? s) : null;

/** "Reply 1 to confirm, or 2 to cancel this visit." */
export function readConfirm(body: string): "yes" | "no" | null {
  const s = bare(body);
  const n = digit(s);
  if (n) return n === "1" ? "yes" : n === "2" ? "no" : null;
  if (/^(y|yes|yep|yeah|yes please|ok|okay|confirm|confirmed|that works|yes that works|si|sí)$/.test(s)) return "yes";
  if (/^(n|no|nope|cancel|cancel it|cancel visit|cancel the visit|cancel this visit|please cancel)$/.test(s)) return "no";
  // A whole sentence that can only mean one thing, and is not a question.
  if (s.length <= 90 && !s.includes("?") && !/\b(but|maybe|might|unless|if)\b/.test(s)
      && (/\b(time|day|date|tomorrow|today)\b( \w+)? (does ?nt|does not|wont|will not) work\b/.test(s)
        || /^(sorry |no )?(that|this|it) (does ?nt|does not|wont|will not) work for me\b/.test(s)
        || /\b(i|we) (cant|cannot|can not|wont|will not) (be (there|home)|make it( (then|today|tomorrow))?$|do (that time|that day|tomorrow|today))/.test(s)
        || /\bneed (another|a different|a new) (time|day)\b/.test(s))) return "no";
  return null;
}

/** "Why? 1 the issue no longer exists, 2 another time, 3 something else." */
export function readWhy(body: string): "gone" | "window" | "other" | null {
  const s = bare(body);
  const n = digit(s);
  if (n) return n === "1" ? "gone" : n === "2" ? "window" : "other";
  if (s.length <= 60 && /\b(another|different|new|other) (time|day|date)\b|\breschedule\b/.test(s)
      && !/\b(no|not|dont)\b/.test(s)) return "window";
  return null;
}

/* ------------------------------------------------------------- the clock */

const fmt = (iso: string, o: Intl.DateTimeFormatOptions) =>
  new Date(iso).toLocaleString("en-US", { timeZone: ZONE, ...o }).replace(/\u202f/g, " ");
export const clock = (iso: string) => fmt(iso, { hour: "numeric", minute: "2-digit" });
export const longDay = (iso: string) => fmt(iso, { weekday: "long", month: "long", day: "numeric" });

/** "Wednesday, December 30 at 9:00 AM", or with a window "between … and …". */
export const visitSaid = (from: string, to?: string | null) =>
  `${longDay(from)} ${to ? `between ${clock(from)} and ${clock(to)}` : `at ${clock(from)}`}`;
export const windowSaid = (from: string, to: string) => `${longDay(from)}, ${clock(from)} to ${clock(to)}`;
const today = (from: string, to?: string | null) =>
  `today ${to ? `between ${clock(from)} and ${clock(to)}` : `at ${clock(from)}`}`;

/** The two five-hour windows offered, Monday to Saturday. */
export const WINDOWS: [string, string][] = [["08:00", "13:00"], ["13:00", "18:00"]];

export type Window = { from: string; to: string };

/** What a tenant may choose from: six working days, starting tomorrow so there is
 *  time to confirm it. One already turned down is not offered again. */
export function offered(now: number, declined: string[] = []): Window[] {
  const no = new Set(declined.map((d) => Date.parse(d)));
  const base = new Date(now).toLocaleDateString("en-CA", { timeZone: ZONE });
  const out: Window[] = [];
  let days = 0;
  for (let i = 1; days < 6 && i < 14; i++) {
    const d = new Date(`${base}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() + i);
    if (d.getUTCDay() === 0) continue;
    days++;
    const day = d.toISOString().slice(0, 10);
    for (const [a, b] of WINDOWS) {
      const from = wallToUtc(day, a, ZONE)!, to = wallToUtc(day, b, ZONE)!;
      if (!no.has(from.getTime())) out.push({ from: from.toISOString(), to: to.toISOString() });
    }
  }
  return out;
}

/** A reminder is due from 45 minutes before until 15 before. One wake missed
 *  still sends it; a server down all morning does not send it late. */
export const reminderDue = (visit: string, now: number) => {
  const left = Date.parse(visit) - now;
  return left <= 45 * 60e3 && left > 15 * 60e3;
};
export const reminderAt = (visit: string) => new Date(Date.parse(visit) - 45 * 60e3).toISOString();

/* ------------------------------------------------------------- the words */

/** "116 Tiff Ln · 116 Tiff Ln" is one address. A lot labelled "1140 Northside Rd,
 *  Lot #48" is one too; "3124" is not one on its own. */
export function placeSaid(property: string | null | undefined, label: string | null | undefined): string | null {
  if (label && /\d.*[a-z]{2}/i.test(label)) return label;
  return [...new Set([property, label].filter(Boolean))].join(" ") || null;
}

export const firstName = (name: string | null | undefined) => {
  const n = (name ?? "").trim();
  return (n.includes(",") ? n.split(",")[1]!.trim() : n).split(/\s+/)[0] ?? "";
};
/** "Dana", "Dana and Jay". A company with nobody named is "Our technician". */
export const going = (names: (string | null)[]) => {
  const n = names.map(firstName).filter(Boolean);
  if (!n.length) return "Our technician";
  return n.length === 1 ? n[0]! : `${n.slice(0, -1).join(", ")} and ${n.at(-1)}`;
};
const are = (names: (string | null)[]) => (names.map(firstName).filter(Boolean).length > 1 ? "are" : "is");

export const ASK = "Reply 1 to confirm, or 2 to cancel this visit.";
const CANCEL = "Reply 2 if you need to cancel this visit.";
/* THE LINK FIRST. Most people would rather tap than type; the numbers stay for
   a phone that cannot open it. */
const askBy = (link: string | null) => link
  ? `Tap here to answer: ${link}\nOr reply 1 to confirm, or 2 to cancel this visit.` : ASK;
const cancelBy = (link: string | null) => link
  ? `Need to change it? Tap here: ${link}\nOr reply 2 to cancel this visit.` : CANCEL;
/** The same, in a text the office may have reworded. */
export const withLink = (body: string, link: string) =>
  body.includes(ASK) ? body.replace(ASK, () => askBy(link)) : `${body}\nTap here to answer: ${link}`;
/** Whether a text a person wrote or edited still asks the question. */
export const asks = (body: string) => /\breply 1\b/i.test(body) && /\b2 to cancel\b/i.test(body);

type At = { who: (string | null)[]; place: string; from: string; to: string | null };

const choose = (link: string) =>
  `Please choose a day and a 5-hour window that works for you: ${link}\nWe will confirm it before anyone comes.`;

export const say = {
  remindTenant: (a: At & { tenant: string | null; confirmed: boolean; link: string | null }) =>
    `Hi${firstName(a.tenant) ? ` ${firstName(a.tenant)}` : ""}, this is Larabee Homes. ${going(a.who)} ${are(a.who)} scheduled to be at ${a.place} ${today(a.from, a.to)}. ${a.confirmed ? cancelBy(a.link) : askBy(a.link)}`,
  remindCrew: (a: At & { tenant: string | null; phone: string | null; confirmed: boolean }) =>
    `Larabee Homes reminder: you are scheduled at ${a.place} ${today(a.from, a.to)}.${
      !a.phone ? "" : a.confirmed ? ` Tenant: ${[firstName(a.tenant), a.phone].filter(Boolean).join(", ")}.`
        : ` ${firstName(a.tenant) || "The tenant"} has NOT confirmed. Please call ${a.phone} before you go.`} If you are running late, reply here.`,
  /** The office asking for a new time, with nothing cancelled by the tenant. */
  newTime: (tenant: string | null, place: string, link: string) =>
    `Hi${firstName(tenant) ? ` ${firstName(tenant)}` : ""}, this is Larabee Homes, about your repair at ${place}. ${choose(link)}`,
  tenantVisit: (a: At & { tenant: string | null }) =>
    `Hi${firstName(a.tenant) ? ` ${firstName(a.tenant)}` : ""}, this is Larabee Homes. ${going(a.who)} ${are(a.who)} scheduled to be at ${a.place} on ${visitSaid(a.from, a.to)}. ${ASK}`,
  /** Two hours and no answer, to everybody going. */
  noAnswer: (a: { tenant: string | null; phone: string | null; place: string; from: string | null; to: string | null; link: string }) => {
    const who = firstName(a.tenant) || "The tenant";
    return `Larabee Homes: ${who} has not ${a.from ? `answered about the visit at ${a.place} on ${visitSaid(a.from, a.to)}`
      : `chosen a new time for the repair at ${a.place}`}. Please call ${firstName(a.tenant) || "them"}${
      a.phone ? ` at ${a.phone}` : ""} to confirm, then tap here to tell us: ${a.link}`;
  },
  why: (link: string | null) => `Your visit is cancelled. ${link ? `Tap here to tell us why: ${link}\nOr reply` : "Why? Reply"} 1 if the issue no longer exists, 2 if you need another time, or 3 for something else.`,
  choose,
  thanksGone: "Thank you. We will review your request and close it. If the issue comes back, text us here.",
  thanksOther: "Thank you. Someone from our office will contact you.",
  thanksYes: (a: Pick<At, "from" | "to">) => `Thank you. Your visit is confirmed for ${visitSaid(a.from, a.to)}.`,
  off: (place: string, from: string, to: string | null) =>
    `Larabee Homes: the visit at ${place} on ${visitSaid(from, to)} is off. Please do not go. We will text you when a new time is requested.`,
  offForGood: (place: string, from: string, to: string | null) =>
    `Larabee Homes: the visit at ${place} on ${visitSaid(from, to)} is off, and the work order is cancelled. Please do not go.`,
  asked: (tenant: string | null, place: string, w: Window, link: string) =>
    `Larabee Homes: ${firstName(tenant) || "The tenant"} at ${place} asked for ${windowSaid(w.from, w.to)}. Confirm or decline here: ${link}`,
  confirmed: (a: At & { link: string | null }) =>
    `Confirmed: ${going(a.who)} will arrive at ${a.place} on ${visitSaid(a.from, a.to)}. ${cancelBy(a.link)}`,
  crewConfirmed: (place: string, w: { from: string; to: string | null }) =>
    `Larabee Homes: confirmed. You are scheduled at ${place} on ${visitSaid(w.from, w.to)}.`,
  declined: (w: Window, link: string) =>
    `Sorry, we cannot make ${windowSaid(w.from, w.to)}. Please choose another window: ${link}`,
};

/**
 * The maintenance desk: what each job needs next, and who should do it.
 *
 * The board listed jobs with a trade box and a price box, and nothing on it
 * could move a job along -- no way to say who was going, when, or that it was
 * finished. So 41 open jobs all sat at "Reported", and the one thing known
 * about any of them was typed into the description of a duplicate.
 *
 * Everything here is a pure function over a row, so the list, the counts in
 * the tabs and the sentence on the open job are one answer and not three.
 */
import { urgencyFromText } from "./jobs";
import { readIntake } from "./intake-view";
import { placeSaid, QUIET, say as visitWords, windowSaid, type TalkStep } from "./visit-talk";

/** What a duplicate's history says once it is combined, now and before the
 *  wording changed. */
/** How the history says a title was changed. */
export const RETITLED = "Title changed";

export const COMBINED = ["Duplicate. Combined with another work order.",
  "Same repair as another ticket. Combined with it."];

export type DeskJob = {
  /** Closed because it was the same repair as another. Not a repair that was
   *  called off, and must not read as one. */
  duplicate?: boolean;
  id: string;
  summary: string;
  detail: string | null;
  status: string;
  urgency: number;
  /** Whether a person has set the urgency. Until then the words may raise it. */
  urgencySet?: boolean;
  tradeId: string | null;
  unitId: string | null;
  propertyId: string | null;
  marketId: string | null;
  where: string | null;
  vendorId: string | null;
  staffId: string | null;
  who: string | null;
  scheduledFor: string | null;
  dueAt: string | null;
  createdAt: string;
  completedAt: string | null;
  /** When the person going was given it, where that is known. */
  assignedAt: string | null;
  /** Last time the job was put on hold for parts. */
  partsAt: string | null;
  /** The day to ask whoever has it, if nothing has been heard by then. */
  followUpAt: string | null;
  /** What they said the trouble was, once somebody has said. */
  finding: string | null;
  tenantToldAt: string | null;
  conversationId: string | null;
  /** The tenant's thread is still open. */
  threadOpen: boolean;
  /** The end of the arrival window, where the visit has one. */
  visitEndsAt?: string | null;
  /** Where the tenant has got to about the visit, once they have cancelled it. */
  ask?: { step: TalkStep; at: string; from: string | null; to: string | null;
    /** The visit they were asked about, and whether anybody has confirmed it. */
    visit?: string | null; confirmed?: boolean } | null;
};

/** A row of `visit_requests`, as the desk reads it. */
export const askOf = (a?: { step: string; asked_at: string; want_from: string | null; want_to: string | null;
  visit_at?: string | null; confirmed?: boolean }): DeskJob["ask"] =>
  a ? { step: a.step as TalkStep, at: a.asked_at, from: a.want_from, to: a.want_to,
    visit: a.visit_at ?? null, confirmed: a.confirmed === true } : null;

/** Asked about the visit on the schedule: true, false, or null when never asked. */
export const confirmedOf = (j: Pick<DeskJob, "ask" | "scheduledFor">): boolean | null =>
  j.ask?.step === "confirm" && j.ask.visit && j.scheduledFor && Date.parse(j.ask.visit) === Date.parse(j.scheduledFor)
    ? j.ask.confirmed === true : null;

const DAY = 864e5;

/* ------------------------------------------------------ reading the words */

const NAMED: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'", nbsp: " ",
};

/** "Isn&#39;t" is an apostrophe that came through an email as its code. */
export function unescapeHtml(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, code: string) => {
    if (code[0] !== "#") return NAMED[code.toLowerCase()] ?? whole;
    const n = /^#x/i.test(code) ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
    return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : whole;
  });
}

/**
 * What is wrong, in a few words.
 *
 * The stored summary is a Rent Manager subject line: "116 Tiff Ln, 116 Tiff
 * Ln — No Heat Thermostat Isn&#39;t Working — assigned to <Unassigned>". The
 * address is shown beside it already and nobody needs telling twice that
 * nobody is assigned. The stored text is not changed; this is how it is read.
 */
export function jobTitle(summary: string, detail?: string | null): string {
  const form = /Issue(?: Title)?:/i;
  const title = form.test(summary) ? readIntake(summary).title
    : detail && form.test(detail) ? readIntake(detail).title : null;
  if (title) return unescapeHtml(title).trim();

  const parts = summary.split(" — ").filter((p) => !/^assigned to\b/i.test(p.trim()));
  const kept = parts.length > 1 ? parts.slice(1).join(" — ") : parts[0] ?? summary;
  return unescapeHtml(kept).replace(/\s+/g, " ").trim() || "Repair";
}

/** A line for a list of conversations: a request from the tenant portal reads
 *  as what is wrong rather than as the heading of the email it came in.
 *  Anything else is left as it was written. */
export function plainSubject(text: string): string;
export function plainSubject(text: string | null | undefined): string | undefined;
export function plainSubject(text: string | null | undefined): string | undefined {
  if (!text) return undefined;
  return /Issue(?: Title)?:|submitted via TWA| — assigned to /i.test(text)
    ? jobTitle(text) : unescapeHtml(text);
}

/** What the tenant wrote, without the email it came wrapped in. */
export function jobWords(summary: string, detail?: string | null): string | null {
  const raw = detail?.trim();
  if (!raw) return null;
  if (!/Issue(?: Title)?:/i.test(raw)) return unescapeHtml(raw);
  /* The description can run over several lines, and `readIntake` reads one.
     It stops at the next labelled line. */
  const m = /^[ \t>]*Description:[ \t]*([\s\S]*?)(?=^[ \t>]*(?:Assigned To|Tenant|Email|Number|Phone|Category|Priority|Status|Submitted|Unit|Property)[ \t]*:|\n\s*From Rent Manager|$(?![\s\S]))/im
    .exec(raw);
  const said = unescapeHtml((m?.[1] ?? "").replace(/\s+/g, " ").trim());
  return said || null;
}

/**
 * A new title, with what was reported kept whole beneath it.
 *
 * "Slow link In Ceiling" is a leak. The title is the office's to correct; the
 * tenant's words are not. A title read out of the email's own form would win
 * over whatever was typed, so the form becomes the words it carried, and the
 * first title is kept with them. `kept` is a title already changed once: the
 * original is in there already.
 */
export function retitle(
  j: Pick<DeskJob, "summary" | "detail">, typed: string, kept = false,
): { summary: string; detail: string | null } {
  const was = jobTitle(j.summary, j.detail);
  const words = jobWords(j.summary, j.detail);
  // A spaced dash is how an address is told from a title in a stored subject.
  const summary = typed.replace(/\s+/g, " ").replace(/ [\u2014\u2013] /g, " - ").trim();
  const said = words?.toLowerCase().includes(was.toLowerCase());
  return { summary, detail: kept || said ? words : [words && !/[.!?]$/.test(was) ? `${was}.` : was, words].filter(Boolean).join("\n") };
}

/** Urgency as shown. A person's choice stands; otherwise the words can only
 *  raise what was stored, never lower it. */
export function urgencyOf(
  j: Pick<DeskJob, "summary" | "detail" | "urgency" | "urgencySet">,
): number {
  if (j.urgencySet) return j.urgency;
  const words = `${jobTitle(j.summary, j.detail)}\n${jobWords(j.summary, j.detail) ?? ""}`;
  return Math.min(j.urgency, urgencyFromText(words));
}

/**
 * Which trade it sounds like, or null.
 *
 * THE FIRST THING THEY NAME, not the most frequent. "Backdoor is leaking" is
 * a door and "eye on stove no longer heating" is a stove; counting words
 * calls the first plumbing and the second heating. The title is asked before
 * the description for the same reason.
 *
 * A suggestion only: it chooses who is offered first and is stored when a
 * person sends somebody, because the price history is built on it.
 */
const TRADE: [string, RegExp][] = [
  ["appliance", /\b(stoves?|ovens?|ovenl|fridge|refrigerator|fridgerator|freezer|ice ?maker|washer|washing machine|dryer|dish ?washer|microwave)\b/i],
  ["hvac", /\b(no heat|heat(?:er|ing|ers)?(?! water)|furnace|thermostat|a\/c|ac|hvac|air condition\w*|heat pump|blowing (?:out )?cold|air handler)\b/i],
  ["plumbing", /\b(plumb\w*|toilets?|sinks?|faucets?|showers?|tub|bathtub|pipes?|drains?|water heater|hot water|water|leak\w*|clog\w*|spigot)\b/i],
  ["electrical", /\b(electric(?!ian)\w*|electrial|outlets?|breakers?|no power|power|lights?|sparking|wir(?:e|ing)|smoke (?:det|dect|dec|alarm)\w*|ceiling fans?)\b/i],
  ["pest", /\b(mice|mouse|rats?|roach\w*|bugs?|ants?|wasps?|bees|termites?|pests?|snakes?)\b/i],
  ["locksmith", /\b(locks?|keys?|locked out|deadbolt)\b/i],
  ["septic", /\b(septic|sewage|sewer)\b/i],
  ["roofing", /\b(roof\w*|shingles?|ceiling (?:\w+ ){0,3}(?:wet|leak\w*|brown|water))\b/i],
  ["flooring", /\b(floors?|flooring|carpet|subfloor)\b/i],
  ["landscaping", /\b(trees?|limbs?|grass|lawn|yard|driveway|pot ?holes?)\b/i],
  ["skirting", /\b(skirting|underpinning)\b/i],
  ["hauling", /\b(debris|trash|junk|dumpster)\b/i],
  ["handyman", /\b(\w*doors?|windows?|walls?|dry ?wall|cabinets?|decks?|porch|walkway|steps?|stairs|screens?|gutters?|ceiling|mailbox|railing|holes?)\b/i],
];

export function tradeFromText(summary: string, detail?: string | null): string | null {
  for (const text of [jobTitle(summary, detail), jobWords(summary, detail)]) {
    if (!text) continue;
    let best: { at: number; id: string } | null = null;
    for (const [id, re] of TRADE) {
      const at = re.exec(text)?.index;
      if (at !== undefined && (!best || at < best.at)) best = { at, id };
    }
    if (best) return best.id;
  }
  return null;
}

/* -------------------------------------------------------- what it needs */

export type Need =
  | "place" | "assign" | "date" | "check" | "follow" | "parts" | "wrap"
  /** A window to confirm, a repair the tenant says is gone, a tenant to call. */
  | "window" | "gone" | "call"
  /** Asked about the visit, and no answer. */
  | "unsure" | null;

export type Step = {
  tab: "you" | "waiting" | "done";
  need: Need;
  /** One sentence: what to do, or what is being waited on. */
  say: string;
};

/** The day the person is meant to be there. */
export const visitAt = (j: Pick<DeskJob, "scheduledFor" | "dueAt">) =>
  j.scheduledFor ?? j.dueAt;

const day = (iso: string) => new Date(iso).toLocaleDateString("en-US", {
  timeZone: "America/New_York", weekday: "short", month: "short", day: "numeric",
});

/** A morning visit is not late at five past nine. */
export const VISIT_GRACE = 4 * 3600e3;

const missed = (j: Pick<DeskJob, "scheduledFor" | "dueAt" | "visitEndsAt">, now: number) => {
  const at = j.scheduledFor && j.visitEndsAt ? j.visitEndsAt : visitAt(j);
  return at !== null && Date.parse(at) + VISIT_GRACE < now;
};

/** A finished job whose tenant still has to be told, for this long. */
export const WRAP_DAYS = 14;

/**
 * The one next step.
 *
 * One, on purpose. A row with four things outstanding is a row nobody starts;
 * they are asked in the order that unblocks the next. "Needs you" is only
 * what the office can move now -- a job with somebody on the way on Thursday
 * is not on that list until Thursday has passed.
 */
export function nextStep(j: DeskJob, now = Date.now()): Step {
  const who = j.who ?? "the vendor";
  if (j.status === "cancelled") return { tab: "done", need: null, say: j.duplicate ? "Duplicate, combined" : "Cancelled" };
  if (j.status === "done") {
    const recent = j.completedAt
      && now - Date.parse(j.completedAt) < WRAP_DAYS * DAY;
    const told = j.tenantToldAt && j.completedAt
      && Date.parse(j.tenantToldAt) >= Date.parse(j.completedAt);
    if (recent && j.threadOpen && j.conversationId && !told) {
      return { tab: "you", need: "wrap", say: "Completed. Notify the tenant" };
    }
    return { tab: "done", need: null, say: "Completed" };
  }

  if (!j.unitId) return { tab: "you", need: "place", say: "Confirm the address" };
  if (!j.vendorId && !j.staffId) {
    return { tab: "you", need: "assign", say: "Assign vendor" };
  }
  /* THE TENANT CANCELLED. Nothing is scheduled until a window they asked for
     is confirmed, so this comes before every date. */
  if (j.ask && !j.scheduledFor) {
    const { step, at, from, to } = j.ask;
    if (step === "proposed" && from && to) return { tab: "you", need: "window", say: `Confirm ${windowSaid(from, to)}` };
    if (step === "gone") return { tab: "you", need: "gone", say: "Tenant says the issue no longer exists" };
    if (step === "window") {
      return now - Date.parse(at) > QUIET
        ? { tab: "you", need: "unsure", say: "Tenant has not chosen a new time" }
        : { tab: "waiting", need: null, say: "Awaiting a new time from the tenant" };
    }
    if (step === "why" || step === "other") return { tab: "you", need: "call", say: "Tenant cancelled the visit" };
  }
  /* A reminder somebody set is kept, whatever else the job is waiting on.
     Moving the job along clears it. */
  if (j.followUpAt && Date.parse(j.followUpAt) <= now) {
    return { tab: "you", need: "follow", say: `Follow up with ${who}` };
  }
  const ask = j.followUpAt ? `. Follow up ${day(j.followUpAt)}` : "";
  if (j.status === "needs_parts") {
    const since = j.partsAt ? Date.parse(j.partsAt) : null;
    return since !== null && now - since > 5 * DAY && !j.followUpAt
      ? { tab: "you", need: "parts", say: "Check parts status" }
      : { tab: "waiting", need: null, say: `Awaiting parts${ask}` };
  }

  const at = visitAt(j);
  const again = j.status === "in_progress";
  if (at) {
    /* Asked, and no answer: two hours, or the visit itself, whichever comes
       first. The visit stays on, and somebody has to call. */
    const sure = confirmedOf(j);
    if (sure === false && Date.parse(j.visitEndsAt ?? at) > now
        && (now - Date.parse(j.ask!.at) > QUIET || Date.parse(at) - now < 3600e3)) {
      return { tab: "you", need: "unsure", say: `Not confirmed. Call the tenant about ${day(at)}` };
    }
    return missed(j, now)
      ? { tab: "you", need: "check", say: `Confirm ${again ? "return visit" : "visit"} by ${who}, ${day(at)}` }
      : { tab: "waiting", need: null, say: `${who} ${again ? "returning" : "scheduled"} ${day(at)}${
        sure === null ? "" : sure ? ", confirmed" : ", not confirmed yet"}` };
  }
  if (j.status === "in_progress") {
    return { tab: "waiting", need: null, say: `${who} visited, work incomplete${ask}` };
  }
  if (j.followUpAt) return { tab: "waiting", need: null, say: `Awaiting update from ${who}${ask}` };
  /* No date. An emergency is chased the same day; anything else gets one. */
  const given = Date.parse(j.assignedAt ?? j.createdAt);
  const patience = urgencyOf(j) === 1 ? 2 * 3600e3 : DAY;
  return now - given > patience
    ? { tab: "you", need: "date", say: `Schedule visit with ${who}` }
    : { tab: "waiting", need: null, say: `Awaiting date from ${who}` };
}

/** Emergencies, then urgent, then a visit that has been missed, then oldest. */
export function byDesk(now = Date.now()) {
  const late = (j: DeskJob) => (j.status !== "done" && missed(j, now) ? 0 : 1);
  return (a: DeskJob, b: DeskJob) =>
    urgencyOf(a) - urgencyOf(b)
    || late(a) - late(b)
    || Date.parse(a.createdAt) - Date.parse(b.createdAt);
}

export const ORDERS = [
  { id: "newest", label: "Newest first" },
  { id: "oldest", label: "Oldest first" },
  { id: "urgent", label: "Most urgent first" },
] as const;
export type Order = (typeof ORDERS)[number]["id"];

/** The order somebody chose. Whatever it is, open repairs come before
 *  finished ones and an open emergency comes before everything. A finished
 *  repair is dated by the day it was finished, as its row is. */
export function deskOrder(how: Order, now = Date.now()) {
  const shut = (j: DeskJob) => (j.status === "done" || j.status === "cancelled" ? 1 : 0);
  const day = (j: DeskJob) => Date.parse((shut(j) ? j.completedAt : null) ?? j.createdAt);
  const urgent = byDesk(now);
  return (a: DeskJob, b: DeskJob) => {
    if (shut(a) !== shut(b)) return shut(a) - shut(b);
    if (!shut(a)) {
      if (how === "urgent") return urgent(a, b);
      const hot = (j: DeskJob) => (urgencyOf(j) === 1 ? 0 : 1);
      if (hot(a) !== hot(b)) return hot(a) - hot(b);
    }
    return how === "oldest" ? day(a) - day(b) : day(b) - day(a);
  };
}

/* ----------------------------------------------------------- who to send */

export type DeskVendor = {
  id: string; name: string; company: string | null; phone: string | null;
  canText: boolean; preferred: boolean;
  /** One of ours, who is never asked for an invoice. */
  employee: boolean;
  trades: string[]; markets: string[];
  insuredUntil: string | null;
};

export type Offer = { vendor: DeskVendor; why: string };

/**
 * Who to offer for a trade, best first, each with the reason in words.
 *
 * Only people who do that trade. An empty list is the honest answer when
 * nobody on file does it, and the screen then asks for a name and a number.
 */
export function offersFor(
  tradeId: string | null,
  job: Pick<DeskJob, "propertyId" | "marketId">,
  vendors: DeskVendor[],
  history: Pick<DeskJob, "vendorId" | "tradeId" | "propertyId" | "status">[],
): Offer[] {
  if (!tradeId) return [];
  return vendors
    .filter((v) => v.trades.includes(tradeId))
    .filter((v) => !job.marketId || !v.markets.length || v.markets.includes(job.marketId))
    .map((vendor) => {
      const did = history.filter((h) => h.vendorId === vendor.id && h.status === "done");
      const here = job.propertyId
        ? did.filter((h) => h.propertyId === job.propertyId).length : 0;
      const same = did.filter((h) => h.tradeId === tradeId).length;
      const why = [
        vendor.preferred ? "preferred vendor" : null,
        here ? `has worked here ${here === 1 ? "once" : `${here} times`}` : null,
        !here && same ? `${same} similar work order${same === 1 ? "" : "s"} completed` : null,
      ].filter(Boolean).join(", ");
      return { vendor, why, rank: (vendor.preferred ? 100 : 0) + Math.min(here, 9) * 5 + Math.min(same, 9) };
    })
    .sort((a, b) => b.rank - a.rank || a.vendor.name.localeCompare(b.vendor.name))
    .map(({ vendor, why }) => ({ vendor, why }));
}

/* ------------------------------------------------------- the words we send */

const first = (name: string | null | undefined) => {
  const n = (name ?? "").trim();
  if (!n) return "";
  /* Rent Manager writes "Hollomon, Tammy". */
  const given = n.includes(",") ? n.split(",")[1]!.trim() : n;
  return given.split(/\s+/)[0] ?? "";
};

const visit = (iso: string) => new Date(iso).toLocaleString("en-US", {
  timeZone: "America/New_York", weekday: "long", month: "long", day: "numeric",
  hour: "numeric", minute: "2-digit",
});

/** What the person going is sent. Drafted here and read by the office before
 *  it goes. The link to their job page is added by the server. */
export function vendorDraft(
  j: Pick<DeskJob, "summary" | "detail" | "where" | "urgency" | "urgencySet">,
  tenant: { name: string | null } | null,
): string {
  const words = jobWords(j.summary, j.detail);
  const title = jobTitle(j.summary, j.detail);
  return [
    `Larabee Homes: ${urgencyOf(j) === 1 ? "EMERGENCY " : ""}work order at ${j.where ?? "[address]"}.`,
    title + (words && words.toLowerCase() !== title.toLowerCase() ? `. ${words}` : ""),
    // Not their number: whoever goes calls from the link, on the company line.
    first(tenant?.name ?? null) ? `Tenant: ${first(tenant!.name)}. Call them from the link below.` : null,
    "When are you available?",
  ].filter(Boolean).join("\n");
}

/**
 * What the tenant is sent, for where the job has got to.
 *
 * No date is ever made up: with none on the job the draft does not mention
 * one. Drafts only; a person presses Send.
 */
export function tenantDraft(
  j: Pick<DeskJob, "summary" | "detail" | "status" | "scheduledFor" | "vendorId" | "staffId">
    & Partial<Pick<DeskJob, "visitEndsAt" | "where" | "who">>
    /** Everybody going, where more than one is. */
    & { going?: (string | null)[] },
  tenantName: string | null,
  /** Whether it goes by text, where "1" and "2" are read. An email is not. */
  numbered = true,
): string {
  const hi = `Hi${first(tenantName) ? ` ${first(tenantName)}` : ""}, this is Larabee Homes.`;
  const about = `"${jobTitle(j.summary, j.detail)}"`;
  if (j.status === "done") {
    return `${hi} Our records show your repair ${about} is complete. Is everything working properly? Please reply here if you need anything further.`;
  }
  if (j.status === "needs_parts") {
    return `${hi} We are awaiting a part for your repair ${about} and will text you when it arrives.`;
  }
  if (j.status === "in_progress") {
    return `${hi} A technician has visited about ${about}, and the work is not yet complete. ${j.scheduledFor
      ? `The return visit is scheduled for ${visit(j.scheduledFor)}. Please reply here if that time does not work for you.`
      : "We will text you once the return visit is scheduled."}`;
  }
  if (j.scheduledFor && numbered) {
    const [property, label] = (j.where ?? "").split(" · ");
    return visitWords.tenantVisit({ tenant: tenantName, who: j.going ?? [j.who ?? null],
      place: placeSaid(property, label) ?? "your home", from: j.scheduledFor, to: j.visitEndsAt ?? null });
  }
  if (j.scheduledFor) {
    return `${hi} A visit about ${about} is scheduled for ${visit(j.scheduledFor)}. Please reply here if that time does not work for you.`;
  }
  if (j.vendorId || j.staffId) {
    return `${hi} A technician has been assigned to ${about}. We will text you once a visit is scheduled.`;
  }
  return `${hi} We received your request about ${about} and are assigning a technician. If the problem gets worse, please reply here.`;
}

/** Two open jobs at one home that say the same thing, which is one repair
 *  written down twice. */
export function twinOf(j: DeskJob, all: DeskJob[]): DeskJob | null {
  if (!j.unitId || j.status === "done" || j.status === "cancelled") return null;
  const key = (x: DeskJob) => jobTitle(x.summary, x.detail).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const mine = key(j);
  if (mine.length < 4) return null;
  return all.find((o) => {
    if (o.id === j.id || o.unitId !== j.unitId) return false;
    if (o.status === "done" || o.status === "cancelled") return false;
    const theirs = key(o);
    /* One can be cut short: a ticket raised by hand keeps 120 characters. */
    return theirs === mine
      || (Math.min(theirs.length, mine.length) >= 12
          && (theirs.startsWith(mine) || mine.startsWith(theirs)));
  }) ?? null;
}

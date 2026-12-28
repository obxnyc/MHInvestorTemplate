/**
 * Late rent: the rules, as pure functions.
 *
 * No imports, so `collections-check.mjs` runs every one of them without a
 * database, Rent Manager or a clock. The fetching and the texting are
 * `collections-sync.ts`; the screen is `CollectionsDesk.tsx`.
 *
 * THE POLICY IS THE OWNER'S (17 November 2026). Rent is due on the 1st and
 * late after the 5th. On the 6th the 10-day demand goes out, and once the
 * ten days have run the eviction can be filed.
 *
 * A DEMAND IS A THING A PERSON DID. The ten days in G.S. 42-3 count from the
 * demand itself, so nothing here works out that one was given because the
 * calendar reached the 6th. No recorded demand means not ready to file.
 *
 * FILING AND EVERYTHING AFTER IT IS THE EVICTIONS SCREEN'S. This file stops
 * at "ready to file" and is told whether a case is open.
 *
 * PAYMENTS ARE READ OFF THE BALANCE. This app keeps no rent ledger; Rent
 * Manager does. A payment is a fall in the balance between two readings.
 */

/* ------------------------------------------------------------------ policy */

export type Policy = {
  /** Day of the month rent is due. */
  dueDay: number;
  /** Late AFTER this day: 5 means the 6th is the first late day. */
  lateAfterDay: number;
  /** The demand gives this many full days to pay. */
  demandDays: number;
  /** Days between follow-up texts to somebody still behind. */
  followEvery: number;
  /** Heard from this recently, a person is talking to them and the follow-up waits. */
  quietDays: number;
};

export const DEFAULT_POLICY: Policy = {
  dueDay: 1, lateAfterDay: 5, demandDays: 10, followEvery: 7, quietDays: 3,
};

/** Under a dollar is rounding, not a debt. */
export const OWES = 100;

/* ------------------------------------------------------------------ dates */

/** YYYY-MM-DD plus n days. Calendar arithmetic in UTC, so no daylight
 *  saving hour ever moves a date. */
export function addDays(day: string, n: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
}

export function daysFrom(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

const pad = (n: number) => String(n).padStart(2, "0");

/** The given day of the month that `day` falls in. */
export const dayOfMonth = (day: string, d: number) => `${day.slice(0, 8)}${pad(d)}`;

/** The first late day of the month `day` falls in: the 6th. */
export const lateDayOf = (day: string, p: Policy) => dayOfMonth(day, p.lateAfterDay + 1);

/** The 1st of the month after `day`. */
export function nextDueDay(day: string, p: Policy): string {
  const y = Number(day.slice(0, 4)), m = Number(day.slice(5, 7));
  return `${m === 12 ? y + 1 : y}-${pad(m === 12 ? 1 : m + 1)}-${pad(p.dueDay)}`;
}

/** "Mon, Nov 16". */
export const shortDay = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US",
  { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });

export const dollars = (c: number) =>
  "$" + (c / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/* ------------------------------------------------------------------ when somebody went late */

export type Charge = { due: string | null; cents: number };

/**
 * What is late today, and since which day.
 *
 * Read off the open charges every time and never carried over. A charge is
 * late from the 6th of its own month, so a tenant who pays November on the
 * 3rd of December owes December, which is not late yet: remembering "late
 * since 6 November" would have kept November's demand running against money
 * that had been paid.
 *
 * A charge with no date counts as this month's.
 */
export function lateOf(charges: Charge[], today: string, p: Policy): { cents: number; since: string | null } {
  let cents = 0, since: string | null = null;
  for (const c of charges) {
    const from = lateDayOf(c.due ?? today, p);
    if (c.cents <= 0 || today < from) continue;
    cents += c.cents;
    if (!since || from < since) since = from;
  }
  return cents < OWES ? { cents: 0, since: null } : { cents, since };
}

/* ------------------------------------------------------------------ the demand */

export type Demand = { id: string; servedOn: string; method: string; amountCents: number; body: string; by: string | null };

export const DEMAND_METHODS: Record<string, string> = {
  hand: "Handed to the tenant", posted: "Posted on the door", mail: "Mailed", text: "Sent by text",
};

/** The first day the eviction can be filed: after the demand's days have all
 *  run in full. Served on the 6th with ten days, that is the 17th. */
export const fileFrom = (servedOn: string, p: Policy) => addDays(servedOn, p.demandDays + 1);

/** The demand that belongs to THIS debt. One given for a debt since paid off
 *  is history and starts no clock. */
export function liveDemand<T extends { servedOn: string }>(all: T[], lateSince: string | null): T | null {
  if (!lateSince) return null;
  return [...all].filter((d) => d.servedOn >= lateSince)
    .sort((a, b) => b.servedOn.localeCompare(a.servedOn))[0] ?? null;
}

/** The written demand, ready to print. All the rent that is owed, and what
 *  happens if it is not paid: G.S. 42-3 wants both. A person reads it, checks
 *  the figure is rent, and gives it. */
export function demandWording(
  o: { name: string; place: string | null; amountCents: number; on: string }, p: Policy,
): string {
  const day = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US",
    { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
  return [
    day(o.on), "", `To: ${o.name}`, ...(o.place ? [`Home: ${o.place}`] : []), "",
    "DEMAND FOR PAST-DUE RENT", "",
    `You owe ${dollars(o.amountCents)} in past-due rent for the home above. This is a demand that you pay all of it.`, "",
    `If the full amount is not paid within ${p.demandDays} days of the day you receive this notice, your lease will end and your landlord will file a case in court to have you removed from the home.`, "",
    "To pay, or if you believe this amount is wrong, contact Larabee Homes right away.", "",
    "This is an attempt to collect a debt.", "", "Larabee Homes",
  ].join("\n");
}

/* ------------------------------------------------------------------ payments */

export type Reading = { at: string; cents: number };

/** What was paid since an instant: every FALL between readings after it. A
 *  rise is a new charge and is not a payment going backwards. */
export function paidSince(startCents: number, readings: Reading[], since: string): number {
  let prev = startCents, paid = 0;
  for (const r of after(readings, since)) {
    if (r.cents < prev) paid += prev - r.cents;
    prev = r.cents;
  }
  return paid;
}

const after = (readings: Reading[], since: string) =>
  readings.filter((r) => r.at > since).sort((a, b) => a.at.localeCompare(b.at));

/* ------------------------------------------------------------------ payment plans */

export type Instalment = { id: string; amountCents: number; dueOn: string };
export type InstalmentState = "open" | "kept" | "missed";
export type Judged = Instalment & { state: InstalmentState; paidCents: number };

/** What was agreed: one payment ("I'll pay Friday") or several. */
export type Plan = {
  id: string;
  /** When it was agreed, ISO, and the balance at that moment. */
  madeAt: string;
  balanceAtCents: number;
  instalments: Instalment[];
};

export type PlanState = {
  state: "on_track" | "behind" | "done";
  items: Judged[];
  /** The next payment still to come, or the earliest missed one. */
  next: Judged | null;
  /** Still to be paid under the plan. */
  leftCents: number;
};

/** A dollar short is still the payment made: $399.50 on $400 after a card fee. */
export const KEPT_SLACK = 100;

/** A payment the bank sent back. `reversedOn` is null while Rent Manager still
 *  counts it as paid. */
export type Returned = { cents: number; paidOn: string; reversedOn: string | null };

/**
 * Where a plan stands, read off the money.
 *
 * A PAYMENT THAT CAME BACK IS NOT A PAYMENT. Reversing one makes the balance
 * rise, which looks exactly like new rent, so without being told a bounced
 * payment would go on keeping the plan.
 *
 * ONE PAYMENT IS NEVER COUNTED TWICE. Judging each payment of the plan on its
 * own against "anything paid since" let one $200 payment keep both the $200
 * due on the 8th and the $200 due on the 22nd, and let January's rent keep
 * them all. So payments fill the plan in order, and new rent charged since is
 * kept apart: a payment big enough to cover the new rent goes to the rent
 * first, and a smaller one goes to the plan.
 */
export function judgePlan(
  plan: Plan, readings: Reading[], balanceCents: number, today: string, returned: Returned[] = [],
): PlanState {
  const list = [...plan.instalments].sort((a, b) => a.dueOn.localeCompare(b.dueOn));
  const total = list.reduce((s, i) => s + i.amountCents, 0);
  let prev = plan.balanceAtCents, newRent = 0, toPlan = 0;
  const undone = returned.filter((x) => x.reversedOn && x.paidOn >= plan.madeAt.slice(0, 10));
  const standing = returned.filter((x) => !x.reversedOn && x.paidOn >= plan.madeAt.slice(0, 10));
  const takeBack = (cents: number) => {
    const from = Math.min(toPlan, cents);
    toPlan -= from; newRent += cents - from;
  };
  for (const r of after(readings, plan.madeAt)) {
    const change = r.cents - prev;
    prev = r.cents;
    if (change > 0) {
      let up = change;
      while (undone.length) {
        const at = undone.findIndex((x) => x.cents <= up && x.reversedOn! <= r.at.slice(0, 10));
        if (at < 0) break;
        up -= undone[at].cents;
        takeBack(undone.splice(at, 1)[0].cents);
      }
      newRent += up;
      continue;
    }
    let paid = -change;
    if (newRent && paid + KEPT_SLACK >= newRent) { paid = Math.max(0, paid - newRent); newRent = 0; toPlan += paid; continue; }
    const room = Math.max(0, total - toPlan);
    toPlan += Math.min(paid, room);
    newRent = Math.max(0, newRent - Math.max(0, paid - room));
  }
  for (const x of standing) takeBack(x.cents);
  if (balanceCents < OWES && !standing.length) toPlan = total;

  let used = 0;
  const items = list.map((i): Judged => {
    const paidCents = Math.min(i.amountCents, Math.max(0, toPlan - used));
    used += i.amountCents;
    const state = paidCents + KEPT_SLACK >= i.amountCents ? "kept" : today > i.dueOn ? "missed" : "open";
    return { ...i, state, paidCents };
  });
  const next = items.find((i) => i.state === "missed") ?? items.find((i) => i.state === "open") ?? null;
  return {
    state: !next ? "done" : next.state === "missed" ? "behind" : "on_track",
    items, next, leftCents: Math.max(0, total - toPlan),
  };
}

/** Even payments over a balance, the odd cents on the first one. */
export function splitEvenly(totalCents: number, n: number, first: string, everyDays: number): { amountCents: number; dueOn: string }[] {
  if (!(totalCents > 0) || !(n > 0)) return [];
  const each = Math.floor(totalCents / n / 100) * 100;
  return Array.from({ length: n }, (_, i) => ({
    amountCents: i === 0 ? totalCents - each * (n - 1) : each, dueOn: addDays(first, i * everyDays),
  }));
}

/** What somebody can be asked for today. A plan being kept covers what is
 *  left on it, so only what is owed on top of it is asked for; a plan that
 *  has been missed covers nothing. */
export const chaseCents = (balanceCents: number, plan: PlanState | null) =>
  Math.max(0, plan?.state === "on_track" ? balanceCents - plan.leftCents : balanceCents);

/* ------------------------------------------------------------------ the next step */

export type Tab = "you" | "waiting" | "paid";
export type Step = {
  tab: Tab;
  /** The one thing to do or to wait for, as a sentence. */
  say: string;
  /** What the open tenant's box offers first. */
  act: "returned" | "demand" | "file" | "plan" | "call" | "case" | "none";
  /** Sorts the list: smaller first. */
  rank: number;
};

export type Standing = {
  balanceCents: number;
  lateSince: string | null;
  demand: { servedOn: string } | null;
  plan: PlanState | null;
  /** How many payments the plan has. One is a promise. */
  planSize: number;
  evictionOpen: boolean;
  /** They wrote something that reads like a day and an amount. */
  offered: boolean;
  /** Came back from the bank and Rent Manager still counts it as paid. */
  returnedCents: number;
};

/**
 * The ONE next step for somebody. The list, the tabs' counts and the open
 * tenant all read this.
 *
 * A single promise never stops the process (the owner, 17 November 2026): it
 * is shown, and the demand still goes out on its day. A payment plan of two or
 * more payments that is being kept does hold the next step, because that is
 * what somebody agreed a plan for.
 */
export function nextStep(a: Standing, today: string, p: Policy): Step {
  if (a.returnedCents > 0) {
    return { tab: "you", say: `Payment returned. ${dollars(a.returnedCents)} still shows as paid.`, act: "returned", rank: 0 };
  }
  if (a.evictionOpen) {
    return a.balanceCents < OWES
      ? { tab: "you", say: "Paid in full with an eviction open. Review the case.", act: "case", rank: 0 }
      : { tab: "waiting", say: "Eviction open", act: "case", rank: 5 };
  }
  if (a.balanceCents < OWES) return { tab: "paid", say: "Paid up", act: "none", rank: 9 };
  if (a.offered) return { tab: "you", say: "They offered a payment date. Record it.", act: "plan", rank: 1 };
  if (a.plan?.state === "behind" && a.plan.next) {
    return { tab: "you", say: `Missed ${dollars(a.plan.next.amountCents - a.plan.next.paidCents)} due ${shortDay(a.plan.next.dueOn)}`, act: "call", rank: 1 };
  }
  if (a.plan?.state === "on_track" && a.plan.next && a.planSize > 1) {
    return { tab: "waiting", say: `On a plan. ${dollars(a.plan.next.amountCents - a.plan.next.paidCents)} due ${shortDay(a.plan.next.dueOn)}`, act: "none", rank: 6 };
  }
  const promised = a.plan?.state === "on_track" && a.plan.next ? ` Promised ${shortDay(a.plan.next.dueOn)}.` : "";
  if (!a.lateSince) return { tab: "waiting", say: `Late after ${shortDay(dayOfMonth(today, p.lateAfterDay))}.${promised}`, act: "none", rank: 8 };
  if (!a.demand) return { tab: "you", say: `Give the ${p.demandDays}-day demand.${promised}`, act: "demand", rank: 3 };
  const from = fileFrom(a.demand.servedOn, p);
  return today >= from
    ? { tab: "you", say: `Ready to file for eviction.${promised}`, act: "file", rank: 2 }
    : { tab: "waiting", say: `Demand given. Can file ${shortDay(from)}.${promised}`, act: "none", rank: 7 };
}

/* ------------------------------------------------------------------ expected money */

/** What plans say will come in on each of the next days. */
export function expected(
  plans: { name: string; id: number; state: PlanState }[], from: string, days: number,
): { day: string; cents: number; who: { name: string; id: number; cents: number }[] }[] {
  const out = Array.from({ length: days }, (_, i) => ({
    day: addDays(from, i), cents: 0, who: [] as { name: string; id: number; cents: number }[],
  }));
  for (const pl of plans) for (const i of pl.state.items) {
    const at = daysFrom(from, i.dueOn), left = i.amountCents - i.paidCents;
    if (i.state !== "open" || at < 0 || at >= days || left <= 0) continue;
    out[at].cents += left;
    out[at].who.push({ name: pl.name, id: pl.id, cents: left });
  }
  return out;
}

/* ------------------------------------------------------------------ the texts */

export const REMINDERS = [
  "before_due", "due_today", "last_day", "late", "follow_up", "promise_eve", "promise_missed",
] as const;
export type Reminder = (typeof REMINDERS)[number];
export const isReminder = (v: unknown): v is Reminder => (REMINDERS as readonly unknown[]).includes(v);

export const REMINDER_LABEL: Record<Reminder, string> = {
  before_due: "3 days before rent is due",
  due_today: "The day rent is due",
  last_day: "The last day before it is late",
  late: "The day it becomes late",
  follow_up: "Follow-up while still behind",
  promise_eve: "The day before an agreed payment",
  promise_missed: "The day after a missed payment",
};

const HI = "Hi {first}, this is Larabee Homes.";
const PAID = "If you have already paid, thank you.";
/** N.C.G.S. 75-54(2): a message collecting a debt says that is what it is. */
const DEBT = "This is an attempt to collect a debt.";
const STOP = "Reply STOP to opt out.";

/** The owner approves these. {first} {amount} {date} are filled in. No text
 *  mentions eviction or says a notice was given: N.C.G.S. 75-51 forbids
 *  threatening what is not actually being done. */
export const DEFAULT_WORDING: Record<Reminder, string> = {
  before_due: `${HI} A reminder that {amount} is due on {date}. Thank you! ${STOP}`,
  due_today: `${HI} Rent is due today. Your balance is {amount}. ${PAID} Reply here with any questions. ${STOP}`,
  last_day: `${HI} Your rent balance is {amount}, and it is late after today. ${PAID} Reply here if you need to talk to us. ${STOP}`,
  late: `${HI} Your rent is past due. Your balance is {amount}. Please pay today, or reply with the day you can pay. ${PAID} ${DEBT} ${STOP}`,
  follow_up: `${HI} Your past-due balance is {amount}. Please reply with the day you can pay, or ask us about a payment plan. ${PAID} ${DEBT} ${STOP}`,
  promise_eve: `${HI} A reminder of the {amount} payment you agreed to make by {date}. Thank you! ${STOP}`,
  promise_missed: `${HI} We have not received the {amount} payment that was due {date}. Please pay today, or reply so we can talk about it. ${PAID} ${DEBT} ${STOP}`,
};

/** What is wrong with a wording somebody typed, or null. */
export function wordingProblem(kind: Reminder, text: string): string | null {
  if (!text.trim()) return "Write the text.";
  if (text.length > 480) return "Keep it under 480 characters.";
  if (!/\{amount\}/.test(text)) return "Include {amount}, so it says how much.";
  if (!/\bSTOP\b/.test(text)) return "Keep “Reply STOP to opt out.”";
  if (["late", "follow_up", "promise_missed"].includes(kind) && !/collect a debt/i.test(text)) {
    return "Keep “This is an attempt to collect a debt.” North Carolina requires it.";
  }
  return null;
}

export type Person = {
  rmTenantId: number;
  name: string;
  phone: string | null;
  /** Rent Manager's word for the tenancy. */
  status: string | null;
  balanceCents: number;
  /** Charged but not due yet: next month's rent, posted early. */
  upcomingCents: number;
  /** The part of the balance that is past due. */
  lateCents: number;
  lateSince: string | null;
  plan: PlanState | null;
  /** This person's balance came from the latest whole reading. */
  fresh: boolean;
  optedOut: boolean;
  /** Somebody in the office turned their texts off. */
  held: boolean;
  evictionOpen: boolean;
  /** Came back from the bank and Rent Manager still counts it as paid. */
  returnedCents: number;
  /** ISO, when they last wrote or called. */
  heardAt: string | null;
  /** The day of the last rent text to them. */
  lastTextOn: string | null;
};

export type Draft = { rmTenantId: number; name: string; kind: Reminder; key: string; body: string };
export type Skipped = { rmTenantId: number; name: string; kind: Reminder; why: string };

export const first = (name: string) => name.trim().split(/\s+/)[0] || "there";

/** Only somebody Rent Manager says lives there now. An unknown status is not
 *  a yes: a debt text to the wrong person is a disclosure, not a reminder. */
export const livesThere = (status: string | null) => /^\s*(current|notice)/i.test(status ?? "");

/** Why nothing may be sent to this person about rent, or null. */
export function whyNot(p: Person): string | null {
  if (p.optedOut) return "Opted out of texts";
  if (p.held) return "Texts turned off for this tenant";
  if (p.evictionOpen) return "Eviction open";
  if (!livesThere(p.status)) return "Not a current tenant";
  if (!p.fresh) return "Balance is not up to date";
  if (p.returnedCents > 0) return "A returned payment is not in Rent Manager yet";
  if (!p.phone) return "No mobile number on file";
  return null;
}

/**
 * The texts due today, and who was left out of them and why.
 *
 * At most one per person per day. Each has a KEY naming the person, the kind
 * and the occasion, so the ledger refuses a second one however many times
 * this is asked.
 */
export function remindersDue(
  day: string, people: Person[], sent: Set<string>, enabled: Set<Reminder>, policy: Policy,
  wording: Partial<Record<Reminder, string>> = {},
): { drafts: Draft[]; skipped: Skipped[] } {
  const drafts: Draft[] = [], skipped: Skipped[] = [];
  const dom = Number(day.slice(8, 10)), month = day.slice(0, 7), due = nextDueDay(day, policy);
  for (const p of people) {
    const owed = chaseCents(p.balanceCents, p.plan), late = chaseCents(p.lateCents, p.plan);
    const missed = p.plan?.items.find((i) => i.state === "missed" && addDays(i.dueOn, 1) === day);
    const eve = p.plan?.items.find((i) => i.state === "open" && addDays(i.dueOn, -1) === day);
    const heard = p.heardAt ? daysFrom(p.heardAt.slice(0, 10), day) : Infinity;
    const texted = p.lastTextOn ? daysFrom(p.lastTextOn, day) : Infinity;

    const pick = ((): [Reminder, string, number, string] | null => {
      if (missed && enabled.has("promise_missed")) return ["promise_missed", missed.id, missed.amountCents - missed.paidCents, missed.dueOn];
      if (eve && enabled.has("promise_eve")) return ["promise_eve", eve.id, eve.amountCents - eve.paidCents, eve.dueOn];
      if (day === addDays(due, -3) && p.upcomingCents >= OWES && enabled.has("before_due")) return ["before_due", due.slice(0, 7), p.upcomingCents, due];
      if (owed < OWES) return null;
      if (dom === policy.dueDay && enabled.has("due_today")) return ["due_today", month, owed, day];
      if (dom === policy.lateAfterDay && enabled.has("last_day")) return ["last_day", month, owed, day];
      if (dom === policy.lateAfterDay + 1 && late >= OWES && enabled.has("late")) return ["late", month, late, day];
      if (p.lateSince && late >= OWES && dom > policy.lateAfterDay + 1 && enabled.has("follow_up")
          && texted >= policy.followEvery && heard > policy.quietDays
          && daysFrom(p.lateSince, day) >= policy.followEvery) return ["follow_up", day, late, day];
      return null;
    })();
    if (!pick || texted < 1) continue;
    const [kind, occasion, cents, on] = pick;
    const key = `${kind}:${p.rmTenantId}:${occasion}`;
    if (sent.has(key)) continue;
    const why = whyNot(p);
    if (why) { skipped.push({ rmTenantId: p.rmTenantId, name: p.name, kind, why }); continue; }
    drafts.push({ rmTenantId: p.rmTenantId, name: p.name, kind, key, body: fill(wording[kind] || DEFAULT_WORDING[kind], p.name, cents, on) });
  }
  return { drafts, skipped };
}

export const fill = (text: string, name: string, cents: number, on: string) => text
  .replaceAll("{first}", first(name)).replaceAll("{amount}", dollars(cents)).replaceAll("{date}", shortDay(on));

/* ------------------------------------------------------------------ opting out */

/**
 * What a text says about being texted: stop everything, stop about rent,
 * start again, or nothing.
 *
 * The FCC's rule is any reasonable wording, not only the keyword. Asking to
 * stop in a sentence stops rent texts and leaves the line open for a leak;
 * the bare word stops everything, which is also what the carrier does with it.
 */
export function optWords(text: string): "all" | "rent" | "start" | null {
  const s = text.trim().toLowerCase().replace(/[’‘]/g, "'");
  const word = s.replace(/[^a-z ]/g, "").trim().replace(/\s+/g, " ");
  if (/^(stop|stop ?all|quit|end|revoke|opt ?out|cancel|unsubscribe)$/.test(word)) return "all";
  if (/^(start|unstop|yes start)$/.test(word)) return "start";
  if (/\b(stop|quit|don'?t|do not|no more)\b[^.!?]{0,20}\b(text|texts|texting|message|messages|messaging|contacting)\b(?! (?:me )?(?:back|until|till|when|if|unless|before|after))/.test(s)
      || /\bwrong (number|person)\b/.test(s) || /\b(take|remove) me off\b/.test(s) || /\bopt(ing)? (me )?out\b/.test(s)) return "rent";
  return null;
}

/* ------------------------------------------------------------------ reading a promise out of words */

/**
 * "I can pay 400 on Friday" -> $400 on the coming Friday. A SUGGESTION,
 * never a record: the screen offers it with the words it was read from, and
 * somebody presses the button. Null when the words do not name both an
 * amount and a day, because half a promise filled in by a guess is the
 * dangerous kind.
 */
export function readPromise(text: string, today: string): { cents: number; dueOn: string; from: string } | null {
  const s = text.toLowerCase();
  if (!/\b(pay|paying|send|sending|bring|get you|have it|have the|drop)\b/.test(s)) return null;

  let cents: number | null = null;
  for (const m of s.matchAll(/\$\s?(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{2}))?|(?<![\d/])(\d{1,3}(?:,\d{3})+|\d{2,5})(?:\.(\d{2}))?(?![\d/]|st|nd|rd|th)/g)) {
    const whole = (m[1] ?? m[3] ?? "").replace(/,/g, "");
    const frac = m[2] ?? m[4] ?? "00";
    const n = Number(whole);
    // A bare number under 20 is a day, an hour or a count, and a year is a
    // year: neither is money. ("$15" with the sign is money.)
    if (!m[1] && (n < 20 || (n >= 2020 && n <= 2035))) continue;
    cents = n * 100 + Number(frac);
    break;
  }
  if (!cents) return null;

  const dow = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
  const todayDow = new Date(`${today}T12:00:00Z`).getUTCDay();
  let dueOn: string | null = null;
  const dm = new RegExp(`\\b(${dow.join("|")}|${dow.map((d) => d.slice(0, 3)).join("|")})\\b`).exec(s);
  if (/\btoday\b|\btonight\b/.test(s)) dueOn = today;
  else if (/\btomorrow\b|\btmrw\b|\btmr\b/.test(s)) dueOn = addDays(today, 1);
  else if (dm) {
    const want = dow.findIndex((d) => d.startsWith(dm[1].slice(0, 3)));
    let n = (want - todayDow + 7) % 7;
    if (n === 0) n = 7;
    dueOn = addDays(today, n);
  } else {
    const md = /\b(\d{1,2})\/(\d{1,2})\b/.exec(s);
    const nth = /\b(?:on the |the )(\d{1,2})(?:st|nd|rd|th)\b/.exec(s);
    if (md) {
      const y = Number(today.slice(0, 4));
      let d = `${y}-${pad(Number(md[1]))}-${pad(Number(md[2]))}`;
      if (d < today) d = `${y + 1}${d.slice(4)}`;
      if (!Number.isNaN(Date.parse(d))) dueOn = d;
    } else if (nth) {
      const n = Number(nth[1]);
      if (n >= 1 && n <= 31) {
        let d = dayOfMonth(today, n);
        if (d < today) d = dayOfMonth(nextDueDay(today, { ...DEFAULT_POLICY, dueDay: 1 }), n);
        dueOn = d;
      }
    }
  }
  if (!dueOn) return null;
  return { cents, dueOn, from: text.trim().slice(0, 200) };
}

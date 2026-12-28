/**
 * An eviction case in North Carolina: what it still needs, and by when.
 *
 * Pure functions with no imports, so `evictions.test.mjs` runs all of it
 * without a database or a clock. The law behind each number is named beside
 * it. Checked on 28 December 2026 against the General Statutes, the UNC
 * School of Government and the instructions printed on AOC-CVM-201; none of
 * it has been read by a lawyer, and the screen says so.
 *
 * The app never files anything. North Carolina's court system takes a filing
 * from a person signed in to eFile, so the app gets the papers and the dates
 * right and a person presses Submit.
 */

export const STATUSES = ["preparing", "filed", "judgment", "appeal", "writ", "possession", "closed"] as const;
export type Status = (typeof STATUSES)[number];
export const isOpen = (s: Status) => s !== "closed";

export const STAGES: [string, Status[]][] = [
  ["Prepared", ["filed", "judgment", "appeal", "writ", "possession", "closed"]],
  ["Filed", ["filed", "judgment", "appeal", "writ", "possession"]],
  ["Judgment", ["judgment", "appeal", "writ", "possession"]],
  ["Writ", ["writ", "possession"]],
  ["Possession", ["possession"]],
];

export type Party = { name: string; street: string; city: string; county: string; phone: string };
export type Defendant = Party & {
  /** The Servicemembers Civil Relief Act declaration needs one of these. */
  military: "" | "no" | "yes" | "unknown";
  /** What that answer is based on, in the declaration's own words. */
  militaryFacts: string;
};

/** Everything the court forms ask. */
export type Facts = {
  county: string;
  plaintiff: Party;
  /** Who signs. For a company this is always a person acting for it. */
  signer: string;
  signerStreet: string;
  signerCity: string;
  /** The signer has actual knowledge of the facts (G.S. 7A-223). */
  signerKnows: boolean;
  defendants: Defendant[];
  premises: string;
  housing: "conventional" | "public" | "section8";
  rentCents: number | null;
  per: "month" | "week";
  rentDueOn: string;
  leaseEndsOn: string;
  lease: "" | "oral" | "written";
  /** rent: no forfeiture clause, G.S. 42-3. breach: the lease itself allows
   *  ending it for unpaid rent. The two cannot be used together. */
  ground: "" | "rent" | "breach" | "ended";
  breach: string;
  pastDueCents: number | null;
  damageCents: number | null;
  damage: string;
  homeOwner: "" | "landlord" | "tenant";
  /** Federally backed mortgage, tax credits, Section 8 and the like. */
  federal: "" | "no" | "yes" | "unsure";
  demandOn: string;
  demandMethod: string;
};

const party = (): Party => ({ name: "", street: "", city: "", county: "", phone: "" });
export const emptyDefendant = (): Defendant => ({ ...party(), military: "", militaryFacts: "" });
export const emptyFacts = (): Facts => ({
  county: "", plaintiff: party(), signer: "", signerStreet: "", signerCity: "", signerKnows: false,
  defendants: [emptyDefendant()], premises: "", housing: "conventional", rentCents: null, per: "month",
  rentDueOn: "", leaseEndsOn: "", lease: "", ground: "", breach: "", pastDueCents: null,
  damageCents: null, damage: "", homeOwner: "", federal: "", demandOn: "", demandMethod: "",
});

const str = (v: unknown, max = 300) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const cents = (v: unknown) =>
  typeof v === "number" && Number.isFinite(v) && v >= 0 && v < 1e9 ? Math.round(v) : null;
const oneOf = <T extends string>(v: unknown, list: readonly T[], or: T): T =>
  (list as readonly unknown[]).includes(v) ? (v as T) : or;
/** A real calendar day, or nothing. 2026-02-31 is not one. */
export const realDay = (v: unknown): string => {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return "";
  const t = Date.parse(`${v}T00:00:00Z`);
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === v ? v : "";
};

/** Whatever the browser or an older row holds, made into the shape above. */
export function readFacts(raw: unknown): Facts {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const p = (v: unknown): Party => {
    const x = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
    return { name: str(x.name), street: str(x.street), city: str(x.city), county: str(x.county, 40), phone: str(x.phone, 40) };
  };
  const list = (Array.isArray(o.defendants) ? o.defendants : []).slice(0, 2).map((d) => {
    const x = (d ?? {}) as Record<string, unknown>;
    return { ...p(d), military: oneOf(x.military, ["", "no", "yes", "unknown"] as const, ""), militaryFacts: str(x.militaryFacts, 500) };
  });
  return {
    county: str(o.county, 40), plaintiff: p(o.plaintiff),
    signer: str(o.signer), signerStreet: str(o.signerStreet), signerCity: str(o.signerCity),
    signerKnows: o.signerKnows === true,
    defendants: list.length ? list : [emptyDefendant()],
    premises: str(o.premises), housing: oneOf(o.housing, ["conventional", "public", "section8"] as const, "conventional"),
    rentCents: cents(o.rentCents), per: oneOf(o.per, ["month", "week"] as const, "month"),
    rentDueOn: realDay(o.rentDueOn), leaseEndsOn: realDay(o.leaseEndsOn),
    lease: oneOf(o.lease, ["", "oral", "written"] as const, ""),
    ground: oneOf(o.ground, ["", "rent", "breach", "ended"] as const, ""),
    breach: str(o.breach, 600), pastDueCents: cents(o.pastDueCents), damageCents: cents(o.damageCents),
    damage: str(o.damage), homeOwner: oneOf(o.homeOwner, ["", "landlord", "tenant"] as const, ""),
    federal: oneOf(o.federal, ["", "no", "yes", "unsure"] as const, ""),
    demandOn: realDay(o.demandOn), demandMethod: str(o.demandMethod, 60),
  };
}

export type Case = {
  id: string;
  status: Status;
  facts: Facts;
  approvedAt: string | null;
  filedOn: string | null;
  envelope: string | null;
  caseNumber: string | null;
  courtAt: string | null;
  /** The day the sheriff got the papers, and the day and way they were served. */
  serviceOn: string | null;
  servedOn: string | null;
  servedHow: "person" | "posted" | null;
  returnedWhy: string | null;
  judgmentOn: string | null;
  appealOn: string | null;
  writOn: string | null;
  lockoutAt: string | null;
  possessionOn: string | null;
};

/* ------------------------------------------------------------------ dates */

export const addDays = (day: string, n: number) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
export const daysBetween = (a: string, b: string) =>
  Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 864e5);
export const sayDay = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US",
  { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" });
/** The day an instant falls on in North Carolina. */
export const nyDay = (iso: string | number) =>
  new Date(iso).toLocaleDateString("en-CA", { timeZone: "America/New_York" });

const nth = (y: number, m: number, dow: number, n: number) => {
  const first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
  return new Date(Date.UTC(y, m - 1, 1 + ((dow - first + 7) % 7) + (n - 1) * 7)).toISOString().slice(0, 10);
};
function easter(y: number) {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4;
  const g = Math.floor((8 * b + 13) / 25), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451), n = h + l - 7 * m + 114;
  return `${y}-${String(Math.floor(n / 31)).padStart(2, "0")}-${String((n % 31) + 1).padStart(2, "0")}`;
}
/**
 * Days the courts are closed, near enough to be careful with.
 *
 * Only ever used to push a date LATER, so a day here that the clerk is in
 * fact open costs a day and a day missing is what the caution on screen is
 * for. The courts publish the exact list each year.
 */
export function courtClosed(day: string): boolean {
  const y = Number(day.slice(0, 4)), md = day.slice(5);
  const dow = new Date(`${day}T00:00:00Z`).getUTCDay();
  if (dow === 0 || dow === 6) return true;
  /* Memorial Day is the last Monday in May: a week before June's first. */
  const memorial = addDays(nth(y, 6, 1, 1), -7);
  if ([nth(y, 1, 1, 3), addDays(easter(y), -2), memorial, nth(y, 9, 1, 1),
    nth(y, 11, 4, 4), addDays(nth(y, 11, 4, 4), 1)].includes(day)) return true;
  if (["12-24", "12-25", "12-26"].includes(md)) return true;
  /* A fixed holiday on a weekend is kept on the nearest weekday. */
  return ["01-01", "07-04", "11-11"].some((h) => [y, y + 1].some((yy) => {
    const at = `${yy}-${h}`, w = new Date(`${at}T00:00:00Z`).getUTCDay();
    return day === (w === 6 ? addDays(at, -1) : w === 0 ? addDays(at, 1) : at);
  }));
}
/** That day, or the next one the court is open (G.S. 1-593, 103-5). */
export const openDay = (day: string) => { let d = day; while (courtClosed(d)) d = addDays(d, 1); return d; };

/** Ten days to pay after the demand (G.S. 42-3); thirty where the federal
 *  CARES Act covers the home (15 U.S.C. 9058(c)). */
export const demandDays = (f: Facts) => (f.federal === "yes" ? 30 : 10);
/** The first day the wait has plainly run, and the day nobody can argue with. */
export function fileFrom(f: Facts): { earliest: string; safe: string } | null {
  if (!f.demandOn) return null;
  const last = addDays(f.demandOn, demandDays(f));
  return { earliest: addDays(last, 1), safe: openDay(addDays(openDay(last), 1)) };
}
/** Ten days to appeal (G.S. 7A-228). The writ can be asked for after that. */
export const APPEAL_DAYS = 10;
export const writFrom = (judgmentOn: string) => openDay(addDays(openDay(addDays(judgmentOn, APPEAL_DAYS)), 1));
/** The most a small claims complaint can ask for (G.S. 7A-210). */
export const CLAIM_LIMIT = 1_000_000;
export const claimTotal = (f: Facts) => (f.pastDueCents ?? 0) + (f.damageCents ?? 0);

/** What it costs. The filing fee is the one charged on 1 December 2026, when
 *  it rose from $96; the writ fees are from before that and may have moved. */
export const FEES = { filing: 13_600, service: 3_000, writ: 2_500, writSheriff: 3_000 };
export const filingCost = (f: Facts) =>
  FEES.filing + FEES.service * Math.max(1, f.defendants.filter((d) => d.name).length);

/* ------------------------------------------------------------ what it lacks */

export type Gap = { level: "stop" | "check"; say: string };

/**
 * What stands between this case and the courthouse.
 *
 * A stop is something that would lose the case or be sent back. A check is
 * something a person has to weigh. Nothing here decides; it says.
 */
export function gaps(f: Facts, today: string): Gap[] {
  const out: Gap[] = [];
  const stop = (say: string) => { out.push({ level: "stop", say }); };
  const check = (say: string) => { out.push({ level: "check", say }); };

  if (!f.county) stop("Choose the county. A case is filed where a tenant lives.");
  if (!f.plaintiff.name || !f.plaintiff.street || !f.plaintiff.city) {
    stop("Enter the landlord's full name and address.");
  } else if (!/\b(l\.?l\.?c\.?|inc\.?|corp\.?|l\.?p\.?|trust|company|co\.?)$/i.test(f.plaintiff.name)) {
    check(`Is "${f.plaintiff.name}" the exact legal name? A company must be named in full, including LLC.`);
  }
  if (!f.signer) stop("Enter who is signing for the landlord.");
  else if (!f.signerKnows) stop(`${f.signer} must have first-hand knowledge of the facts to sign.`);
  if (f.defendants.some((d) => !d.name || !d.street || !d.city)) {
    stop("Enter every tenant's full name and address.");
  }
  if (!f.premises) stop("Enter the address and lot of the home.");
  if (f.rentCents === null) stop("Enter the rent.");
  if (!f.lease) stop("Say whether the lease is written or oral.");
  if (!f.ground) stop("Choose the reason for the eviction.");
  if (f.ground === "breach" && f.lease === "oral") stop("An oral lease has no written clause to rely on. Use unpaid rent after a demand.");
  if (f.ground === "breach" && !f.breach) stop("Describe what the tenant did, as the complaint asks.");
  if (f.ground === "ended") {
    if (!f.leaseEndsOn) stop("Enter the day the lease ended.");
    else if (f.leaseEndsOn >= today) stop(`The lease does not end until ${sayDay(f.leaseEndsOn)}.`);
    if (f.homeOwner === "tenant") check("Ending a lot lease takes 60 days' notice unless the lease says otherwise.");
  } else if (f.ground) {
    if (!f.rentDueOn) stop("Enter the day the unpaid rent was due.");
    if (!f.pastDueCents) stop("Enter the rent past due.");
    const from = fileFrom(f);
    if (!from) {
      if (f.ground === "rent") stop("Record the day the tenant was given a demand for the rent. The ten days start then.");
      else check("Follow the notice steps in the lease exactly. No demand is recorded here.");
    } else if (f.demandOn > today) {
      stop("The demand date is in the future.");
    } else if (today < from.earliest) {
      const say = `The ${demandDays(f)} days after the demand have not run. File on or after ${sayDay(from.safe)}.`;
      if (f.ground === "rent" || f.federal === "yes") stop(say); else check(say);
    } else if (today < from.safe) {
      check(`The last day fell on a weekend or court holiday. Waiting until ${sayDay(from.safe)} is the safe choice.`);
    }
    if (f.ground === "breach") check("Have the lease clause in hand. The magistrate will ask to see it.");
  }
  if (!f.federal) stop("Answer whether a federal program or federally backed mortgage covers the home.");
  if (f.federal === "unsure") check("If the home is federally covered, the notice is 30 days and not 10. Find out before filing.");
  if (f.housing !== "conventional" && f.federal !== "yes") check("Public housing and Section 8 have their own notice rules. Ask a lawyer first.");
  if (claimTotal(f) > CLAIM_LIMIT) {
    stop("Small claims stops at $10,000. Lower the amount claimed or speak to a lawyer.");
  }
  if (!f.homeOwner) stop("Say who owns the home. It decides what happens to it afterwards.");
  if (f.defendants.some((d) => d.name && !d.military)) {
    stop("Complete the military service check for each tenant.");
  }
  if (f.defendants.some((d) => d.military === "yes")) stop("A tenant on active duty has special protection. Speak to a lawyer before filing.");
  if (f.defendants.some((d) => d.military && d.military !== "unknown" && !d.militaryFacts)) {
    stop("Say what the military service answer is based on.");
  }
  return out;
}

/* -------------------------------------------------------------- next step */

export type Need =
  | "facts" | "approve" | "file" | "number" | "court" | "serve" | "served" | "result"
  | "appeal" | "writ" | "lockout" | "home" | null;
export type Step = { tab: "you" | "waiting" | "done"; need: Need; say: string; due: string | null };

/** The one next step, in the order that unblocks the next. */
export function nextStep(c: Case, now = Date.now()): Step {
  const today = nyDay(now);
  const you = (need: Need, say: string, due: string | null = null): Step => ({ tab: "you", need, say, due });
  const wait = (need: Need, say: string, due: string | null = null): Step => ({ tab: "waiting", need, say, due });
  switch (c.status) {
    case "closed": return { tab: "done", need: null, say: "Closed", due: null };
    case "preparing": {
      const from = fileFrom(c.facts);
      const early = from && today < from.safe && c.facts.ground !== "ended" ? from.safe : null;
      const stops = gaps(c.facts, early ?? today).filter((g) => g.level === "stop");
      if (stops.length) return you("facts", "Complete the case details");
      if (!c.approvedAt) return you("approve", "Owner approval needed");
      if (early) return wait("file", `Can be filed ${sayDay(early)}`, early);
      return you("file", c.returnedWhy ? "Correct and file again" : "File with the court", today);
    }
    case "filed": {
      const filed = c.filedOn ?? today;
      if (!c.caseNumber) {
        const by = openDay(addDays(filed, 1));
        return today > by ? you("number", "Check for the clerk's reply", by) : wait("number", "Awaiting the clerk", by);
      }
      if (!c.courtAt) return you("court", "Enter the court date");
      const day = nyDay(c.courtAt);
      if (now >= Date.parse(c.courtAt)) return you("result", "Enter the judgment", day);
      if (!c.serviceOn) return you("serve", "Deliver the papers to the sheriff", addDays(day, -3));
      if (!c.servedOn) {
        /* It has to be served at least two days before the hearing. */
        const by = addDays(day, -2);
        return today >= by ? you("served", "Confirm the tenant was served", by)
          : wait("served", "With the sheriff", by);
      }
      return wait("result", `Court ${sayDay(day)}`, day);
    }
    case "judgment": {
      const from = writFrom(c.judgmentOn ?? today);
      return today >= from ? you("writ", "Request the writ of possession", from)
        : wait("writ", `Appeal period ends ${sayDay(addDays(from, -1))}`, from);
    }
    case "appeal": return wait("appeal", "Appealed to District Court");
    case "writ": {
      /* The sheriff has five days from receiving it (G.S. 42-36.2). */
      const by = c.lockoutAt ? nyDay(c.lockoutAt) : addDays(c.writOn ?? today, 5);
      const due = c.lockoutAt ? now >= Date.parse(c.lockoutAt) : today > by;
      return due ? you("lockout", "Confirm the lockout", by)
        : wait("lockout", c.lockoutAt ? `Lockout ${sayDay(by)}` : "Awaiting the sheriff", by);
    }
    case "possession": {
      const until = holdUntil(c);
      return until && today < until ? wait("home", `Hold belongings until ${sayDay(until)}`, until)
        : you("home", "Close the case", until);
    }
  }
}

/** Belongings are held 7 days (G.S. 42-25.9). A tenant's own home left on the
 *  lot is 21 days before the landlord has a lien on it (G.S. 44A-2(e2)). */
export const holdUntil = (c: Pick<Case, "possessionOn" | "facts">) =>
  c.possessionOn ? addDays(c.possessionOn, c.facts.homeOwner === "tenant" ? 21 : 7) : null;

/** The writ needs a sworn request once a judgment is over 30 days old
 *  (G.S. 42-36.1A). */
export const judgmentIsOld = (c: Pick<Case, "judgmentOn">, today: string) =>
  Boolean(c.judgmentOn && daysBetween(c.judgmentOn, today) > 30);

/**
 * A step recorded by mistake, taken back: the columns to clear and where the
 * case stands without them. Null when there is nothing to take back.
 */
export function stepBack(c: Case): Record<string, string | null> | null {
  switch (c.status) {
    case "preparing": return null;
    case "filed":
      if (c.servedOn) return { served_on: null, served_how: null };
      if (c.serviceOn) return { service_on: null };
      if (c.courtAt) return { court_at: null, court_place: null };
      if (c.caseNumber) return { case_number: null };
      return { status: "preparing", filed_on: null, envelope: null };
    case "judgment": return { status: "filed", judgment_on: null, money_cents: null };
    case "appeal": return { status: "judgment", appeal_on: null };
    case "writ":
      if (c.lockoutAt) return { lockout_at: null };
      return { status: c.appealOn ? "appeal" : "judgment", writ_on: null };
    case "possession": return { status: "writ", possession_on: null };
    case "closed":
      return { closed_on: null, closed_why: null,
        status: c.possessionOn ? "possession" : c.writOn ? "writ" : c.appealOn ? "appeal"
          : c.judgmentOn ? "judgment" : c.filedOn ? "filed" : "preparing" };
  }
}

/** "1,300", "$1300.50" as cents. Undefined when it is not an amount. */
export function toCents(v: string): number | null | undefined {
  const s = v.replace(/[$,\s]/g, "");
  if (!s) return null;
  return /^\d{1,7}(\.\d{1,2})?$/.test(s) ? Math.round(Number(s) * 100) : undefined;
}

/** Needs attention first by date, so tomorrow's court comes before next
 *  week's. Nothing due goes last. */
export const byDue = (a: Step, b: Step) => (a.due ?? "9999").localeCompare(b.due ?? "9999");

/* ---------------------------------------------------------------- places */

/** The county a town is in, for the towns the homes are in. A suggestion the
 *  person confirms: a post office does not stop at the county line. */
const COUNTY: [RegExp, string][] = [
  [/elizabeth city|27909|27907/i, "Pasquotank"], [/edenton|tyner|27932|27980/i, "Chowan"],
  [/\bhertford\b|belvidere|27944|27919/i, "Perquimans"], [/gatesville|27938/i, "Gates"],
  [/ahoskie|murfreesboro|27910|27855/i, "Hertford"], [/fayetteville|2830\d|2831\d/i, "Cumberland"],
  [/colerain|27924/i, "Bertie"], [/nags head|27959/i, "Dare"],
];
export const COUNTIES = [...new Set(COUNTY.map(([, c]) => c))].sort();
export const countyOf = (address: string): string =>
  COUNTY.find(([re]) => re.test(address))?.[1] ?? "";

/** "116 Tiff Ln, Elizabeth City, NC 27909" as a street line and a city line. */
export function splitAddress(a: string): { street: string; city: string } {
  const parts = a.split(",").map((p) => p.trim()).filter(Boolean);
  if (parts.length < 3) return { street: a.trim(), city: "" };
  return { street: parts.slice(0, -2).join(", "), city: parts.slice(-2).join(", ") };
}

/**
 * Where a home is, from what its lot is called and its property's address.
 *
 * A park files a lot as "1140 Northside Rd, Lot #02" or "1148 Northside Rd01",
 * a house repeats its address, and a duplex says "Unit A". The sheriff reads
 * this line at the door, so the lot is always spelled out.
 */
export function homeAddress(label: string, address: string): { street: string; city: string } {
  const at = splitAddress(address);
  const own = label.trim()
    .replace(/\b(Rd|St|Ln|Dr|Ave|Ct|Cir|Way|Trl)\s*0*(\d+\w?)$/i, "$1, Lot $2")
    .replace(/Lot\s*#?\s*0*(\w+)$/i, "Lot $1");
  if (!own) return at;
  if (!/^\d+\s+\S/.test(own)) return { street: [at.street, own].filter(Boolean).join(", "), city: at.city };
  const told = splitAddress(own);
  return { street: told.street, city: told.city || at.city };
}

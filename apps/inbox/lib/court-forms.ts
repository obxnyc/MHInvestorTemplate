/**
 * What goes in each box of the court's own forms, from one case.
 *
 * The forms are the ones published by the North Carolina Administrative
 * Office of the Courts and are never redrawn: a changed AOC form has to be
 * marked as changed. This is the answers, in the order the form asks them,
 * so the same list fills the PDF and can be read off beside the courts' own
 * online interview.
 */
import { claimTotal, type Case, type Facts } from "./evictions";

export type FormId = "complaint" | "summons" | "scra1" | "scra2" | "dismissal" | "writ" | "oldwrit";
export type Answer = { ask: string; put: string };
export type CourtForm = { id: FormId; number: string; title: string; note: string; answers: Answer[] };

export const money = (c: number | null) =>
  c === null ? "" : (c / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** 2026-12-06 as 12/06/2026, the way the forms are dated. */
export const usDay = (d: string | null) => (d ? `${d.slice(5, 7)}/${d.slice(8, 10)}/${d.slice(0, 4)}` : "");

/** Each form's own page at the courts. The page and not the file, because the
 *  courts replace the file when a form is revised. */
const AT = "https://www.nccourts.gov/documents/forms/";
export const BLANK: Record<FormId, string> = {
  complaint: `${AT}complaint-in-summary-ejectment`,
  summons: `${AT}magistrate-summons`,
  scra1: `${AT}servicemembers-civil-relief-act-declaration`,
  scra2: `${AT}servicemembers-civil-relief-act-declaration`,
  dismissal: `${AT}notice-of-voluntary-dismissal`,
  writ: `${AT}writ-of-possession-real-property`,
  oldwrit: `${AT}request-for-issuance-of-writ-of-possession-of-real-property-when-judgment-more-than-30-days-old`,
};

const HOUSING = { conventional: "Conventional", public: "Public Housing", section8: "Section 8" };
export const GROUND: Record<Exclude<Facts["ground"], "">, string> = {
  rent: "Failed to pay the rent due, and the plaintiff demanded it and waited 10 days",
  breach: "Breached a condition of the lease for which re-entry is specified",
  ended: "The lease period ended and the tenant is holding over",
};
const lines = (...parts: string[]) => parts.filter(Boolean).join("\n");

export const partyBlock = (p: { name: string; street: string; city: string }) => lines(p.name, p.street, p.city);

const complaint = (f: Facts): Answer[] => [
  { ask: "County", put: f.county },
  { ask: "Name and address of plaintiff", put: partyBlock(f.plaintiff) },
  { ask: "Plaintiff's county", put: f.plaintiff.county },
  { ask: "Plaintiff's telephone", put: f.plaintiff.phone },
  ...f.defendants.filter((d) => d.name).flatMap((d, i) => [
    { ask: `Name and address of defendant ${i + 1}`, put: partyBlock(d) },
    { ask: `Defendant ${i + 1}: individual or corporation`, put: "Individual" },
    { ask: `Defendant ${i + 1}: county`, put: d.county || f.county },
    { ask: `Defendant ${i + 1}: telephone`, put: d.phone },
  ]),
  { ask: "Name and address of plaintiff's attorney or agent", put: partyBlock({ name: f.signer, street: f.signerStreet, city: f.signerCity }) },
  { ask: "2. Description of premises", put: f.premises },
  { ask: "Type of housing", put: HOUSING[f.housing] },
  { ask: "Rate of rent (tenant's share)", put: f.rentCents === null ? "" : `${money(f.rentCents)} per ${f.per}` },
  { ask: "Date rent due", put: usDay(f.rentDueOn) },
  { ask: "Date lease ended", put: usDay(f.leaseEndsOn) },
  { ask: "Type of lease", put: f.lease === "oral" ? "Oral" : f.lease === "written" ? "Written" : "" },
  { ask: "3. Reason (check one)", put: f.ground ? GROUND[f.ground] : "" },
  { ask: "Description of breach", put: f.ground === "breach" ? f.breach : "" },
  { ask: "5. Description of property damage", put: f.damage },
  { ask: "Amount of damage", put: f.damageCents ? money(f.damageCents) : "" },
  { ask: "Amount of rent past due", put: f.pastDueCents ? money(f.pastDueCents) : "" },
  { ask: "Total amount due", put: claimTotal(f) ? money(claimTotal(f)) : "" },
  { ask: "Name of agent (certification)", put: f.signer },
];

const summons = (f: Facts): Answer[] => [
  { ask: "County", put: f.county },
  { ask: "Plaintiff", put: f.plaintiff.name },
  { ask: "Defendants", put: f.defendants.map((d) => d.name).filter(Boolean).join("\n") },
  ...f.defendants.filter((d) => d.name).flatMap((d, i) => [
    { ask: `To: defendant ${i + 1}`, put: partyBlock(d) },
    { ask: `Telephone of defendant ${i + 1}`, put: d.phone },
  ]),
  { ask: "Name and address of plaintiff", put: partyBlock(f.plaintiff) },
];

const MILITARY = { "": "", no: "Is not in military service", yes: "Is in military service",
  unknown: "Unable to determine whether the defendant is in military service" };
const scra = (f: Facts, i: number, file: string): Answer[] => {
  const d = f.defendants[i];
  return [
    { ask: "File number", put: file }, { ask: "County", put: f.county },
    { ask: "Name and address of plaintiff", put: partyBlock(f.plaintiff) },
    { ask: "Name and address of defendant", put: d ? partyBlock(d) : "" },
    { ask: "1. The defendant", put: d ? MILITARY[d.military] : "" },
    { ask: "Facts that support this", put: d?.militaryFacts ?? "" },
    { ask: "Name of declarant", put: f.signer },
  ];
};

/** The forms this case can use now, the ones for the next step first. */
export function formsFor(c: Case, old: boolean): CourtForm[] {
  const f = c.facts, file = c.caseNumber ?? "";
  const two = Boolean(f.defendants[1]?.name);
  const filing: CourtForm[] = [
    { id: "complaint", number: "AOC-CVM-201", title: "Complaint in Summary Ejectment",
      note: "States the case. The signer signs and dates it twice: as agent, and in the certification.", answers: complaint(f) },
    { id: "summons", number: "AOC-CVM-100", title: "Magistrate Summons",
      note: "The clerk adds the court date and returns it.", answers: summons(f) },
    { id: "scra1", number: "AOC-G-250", title: `Servicemembers Declaration${two ? `, ${f.defendants[0].name}` : ""}`,
      note: "Signed under penalty of perjury. One for each tenant.", answers: scra(f, 0, file) },
    ...(two ? [{ id: "scra2" as const, number: "AOC-G-250", title: `Servicemembers Declaration, ${f.defendants[1].name}`,
      note: "Signed under penalty of perjury. One for each tenant.", answers: scra(f, 1, file) }] : []),
  ];
  const caption: Answer[] = [
    { ask: "File number", put: file }, { ask: "County", put: f.county },
    { ask: "Plaintiff", put: partyBlock(f.plaintiff) },
    ...f.defendants.filter((d) => d.name).map((d, i) => ({ ask: `Defendant ${i + 1}`, put: partyBlock(d) })),
  ];
  const dismissal: CourtForm = { id: "dismissal", number: "AOC-CV-405", title: "Voluntary Dismissal",
    note: "Used when the tenant pays in full or moves out before judgment.", answers: caption };
  const writ: CourtForm[] = [
    ...(old ? [{ id: "oldwrit" as const, number: "AOC-CV-412", title: "Request for a Writ on an Older Judgment",
      note: "Required once the judgment is over 30 days old. States that no new lease was made and no rent accepted since.",
      answers: [...caption, { ask: "Date of judgment", put: usDay(c.judgmentOn) }] }] : []),
    { id: "writ", number: "AOC-CV-401", title: "Writ of Possession",
      note: "The clerk signs it and the sheriff carries it out.",
      answers: [...caption, { ask: "Description of property", put: f.premises }, { ask: "Date of judgment", put: usDay(c.judgmentOn) }] },
  ];
  switch (c.status) {
    case "preparing": return filing;
    case "filed": return [...filing, dismissal];
    case "judgment": case "appeal": case "writ": return [...writ, ...filing];
    default: return filing;
  }
}

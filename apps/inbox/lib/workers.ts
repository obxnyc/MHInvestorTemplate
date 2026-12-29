/**
 * People we send work to: outside vendors, and our own employees.
 *
 * Both get work orders by text and answer from a link. Only a vendor sends an
 * invoice. The owner, 29 December 2026, when an employee was texted "Your
 * jobs, photos and invoices": "why would my employee see something about
 * invoices?" The app had one word, vendor, for both.
 */
export const WORKERS = ["vendor", "tech"];

export const isEmployee = (party: unknown): boolean => party === "tech";

/** What somebody is, in the words the screens use. */
export const partyLabel = (party: string | null | undefined): string => ({
  current_tenant: "tenant", prospect: "prospective tenant", vendor: "vendor",
  tech: "employee", owner: "owner", other: "contact",
} as Record<string, string>)[party ?? ""] ?? (party ?? "").replace("_", " ");

/** The line under a text that carries somebody's own link. */
export const linkLine = (party: unknown, link: string): string =>
  `${isEmployee(party) ? "Your work orders, photos and notes" : "Your work orders, photos and invoices"}: ${link}`;

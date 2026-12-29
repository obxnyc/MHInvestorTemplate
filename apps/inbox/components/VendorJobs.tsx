"use client";
import Link from "next/link";

export type VendorJob = {
  id: string; summary: string; status: string; dueAt: string | null;
  scheduledFor: string | null; conversationId: string | null;
  /** Where the work is. A plumber's thread is about four bathrooms in three
   *  parks, and "the toilet one" is not an address. */
  where: string | null;
};

const visit = (iso: string) => new Date(iso).toLocaleString("en-US", {
  timeZone: "America/New_York", weekday: "short", month: "short", day: "numeric",
  hour: "numeric", minute: "2-digit",
});

/**
 * The work orders this person is on, above their own conversation.
 *
 * A tenant's strip answers "what is outstanding at this address". Whoever
 * does the work has no address, so theirs answers what they are on. Each row
 * opens the work order, which has the photographs, the tenant's own words and
 * a way to that conversation.
 */
export default function VendorJobs({ jobs }: { jobs: VendorJob[] }) {
  if (!jobs.length) return null;
  return (
    <div className="openjobs">
      <p className="oh">{jobs.length} open work order{jobs.length === 1 ? "" : "s"}</p>
      {jobs.map((j) => (
        <Link key={j.id} href={`/jobs?job=${j.id}`}>
          <span className="js">{[j.where, j.summary].filter(Boolean).join(" · ")}</span>
          <span className="jd">
            {j.scheduledFor ? `Visit ${visit(j.scheduledFor)}` : "No visit scheduled"}
          </span>
        </Link>
      ))}
    </div>
  );
}

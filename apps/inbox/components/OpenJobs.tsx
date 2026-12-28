import Link from "next/link";

export type Job = {
  id: string; summary: string; status: string; dueAt: string | null;
  /** What is wrong, without the email it came in. */
  title: string;
  /** Where it has got to, the same sentence the Maintenance screen shows. */
  say: string;
  /** Whether that is something for the office to do. */
  yours: boolean;
  /** Raised from this conversation, rather than another at the same home. */
  here: boolean;
  /** The kind of work, so two repairs side by side read as two. */
  trade?: string | null;
  where?: string | null;
  who?: string | null;
  whoId?: string | null;
};

/**
 * The repairs open at this home, above the conversation.
 *
 * Whoever answers should know what is already going on before they type, or
 * the same repair gets reported three times and somebody promises Tuesday to
 * a person already promised Monday. Each one is a link to the repair itself.
 */
export default function OpenJobs({ jobs }: { jobs: Job[] }) {
  if (!jobs.length) return null;
  const line = (j: Job) => (
    <Link key={j.id} href={`/jobs?job=${j.id}`} className={j.yours ? "yours" : ""}>
      <span className="js">{j.title}</span>
      {j.trade && <span className="jt">{j.trade}</span>}
      <span className="jd">{j.say}</span>
    </Link>
  );
  const homes = [...new Set(jobs.map((j) => j.where).filter(Boolean))];
  return (
    <div className="openjobs">
      <p className="oh">
        {jobs.length} open {jobs.length === 1 ? "work order" : "work orders"}
        {homes.length === 1 ? ` at ${homes[0]}` : ""}
      </p>
      {jobs.slice(0, 2).map(line)}
      {jobs.length > 2 && (
        <details>
          <summary>{jobs.length - 2} more open work orders</summary>
          {jobs.slice(2).map(line)}
        </details>
      )}
    </div>
  );
}

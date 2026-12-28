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
      <span className="jd">{j.say}</span>
    </Link>
  );
  return (
    <div className="openjobs">
      <p className="oh">Open {jobs.length === 1 ? "repair" : "repairs"} at this home</p>
      {jobs.slice(0, 2).map(line)}
      {jobs.length > 2 && (
        <details>
          <summary>{jobs.length - 2} more open here</summary>
          {jobs.slice(2).map(line)}
        </details>
      )}
    </div>
  );
}

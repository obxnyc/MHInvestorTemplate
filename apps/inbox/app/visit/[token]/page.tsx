import { prettyPhone } from "@/lib/format";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { loadVisit } from "@/lib/visit-flow";
import { going, offered, visitSaid, windowSaid } from "@/lib/visit-talk";
import VisitAnswer, { type VisitView } from "@/components/VisitAnswer";

export const dynamic = "force-dynamic";
export const metadata = { title: "Your visit — Larabee Homes", robots: { index: false } };

/** Public. A tenant answering about a visit. The token opens this one visit
 *  and nothing else about them or their home, and OPENING IT ANSWERS NOTHING:
 *  phones fetch a link to draw a preview of it. */
export default async function Visit({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const db = supabaseAdmin();
  const [{ data: q }, { data: call }] = await Promise.all([
    token.length >= 32
      ? db.from("visit_requests").select("work_order_id, step, visit_at, confirmed, want_from, want_to, declined").eq("token", token).maybeSingle()
      : Promise.resolve({ data: null }),
    db.from("calls").select("line").not("line", "is", null).order("created_at", { ascending: false }).limit(1).maybeSingle(),
  ]);
  const v = q ? await loadVisit(db, q.work_order_id) : null;
  const office = call?.line ? { tel: call.line as string, said: prettyPhone(call.line as string) } : null;
  const plain = (title: string, body: string) => (
    <main className="jobs visitpick">
      <p className="brand">Larabee Homes</p>
      <h1>{title}</h1>
      <p className="lede">{body}</p>
      {office && <p className="visithelp">Need help? Call us: <a href={`tel:${office.tel}`}>{office.said}</a></p>}
    </main>
  );
  if (!q || !v || v.status === "cancelled") return plain("This link is no longer active", "Please text us and we will help.");
  if (v.status === "done") return plain("This repair is complete", "If something is still wrong, please text us.");

  let start: VisitView;
  if (v.from) {
    if (Date.parse(v.to ?? v.from) < Date.now()) return plain("This visit time has passed", "If nobody came, please call or text us.");
    start = q.step === "confirm" && q.confirmed && q.visit_at && Date.parse(q.visit_at) === Date.parse(v.from) ? "yes" : "ask";
  } else if (q.step === "window" || q.step === "proposed") start = "window";
  else if (q.step === "why" || q.step === "gone" || q.step === "other") start = q.step;
  else return plain("No visit is scheduled right now", "We will text you when there is a time.");

  return (
    <main className="jobs visitpick">
      <p className="brand">Larabee Homes</p>
      {/* A visit that has moved is a new question, whatever was on screen. */}
      <VisitAnswer key={`${v.from}|${start}`} token={token} start={start} visit={v.from}
                   when={v.from ? visitSaid(v.from, v.to) : null}
                   who={going(v.people.map((p) => p.name))} place={v.place}
                   windows={offered(Date.now(), q.declined ?? [])} office={office}
                   chosen={q.step === "proposed" && q.want_from && q.want_to ? windowSaid(q.want_from, q.want_to) : null} />
    </main>
  );
}

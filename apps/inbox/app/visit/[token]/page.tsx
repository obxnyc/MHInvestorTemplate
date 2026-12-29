import { supabaseAdmin } from "@/lib/supabase-admin";
import { loadVisit } from "@/lib/visit-flow";
import { offered, visitSaid, windowSaid } from "@/lib/visit-talk";
import ChooseWindow from "@/components/ChooseWindow";

export const dynamic = "force-dynamic";
export const metadata = { title: "Choose a time — Larabee Homes", robots: { index: false } };

/** Public. A tenant choosing when somebody may come. The token opens this one
 *  question and nothing else about them or their home. */
export default async function Visit({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const db = supabaseAdmin();
  const { data: q } = token.length >= 32
    ? await db.from("visit_requests").select("work_order_id, step, want_from, want_to, declined").eq("token", token).maybeSingle()
    : { data: null };
  const v = q ? await loadVisit(db, q.work_order_id) : null;
  const closed = !v || ["done", "cancelled"].includes(v.status);
  return (
    <main className="jobs visitpick">
      <p className="brand">Larabee Homes</p>
      {closed ? <><h1>This link is no longer active</h1><p className="lede">Please text us and we will help.</p></>
        : v.from ? <><h1>Your visit is confirmed</h1><p className="lede">{visitSaid(v.from, v.to)}, at {v.place}.</p></>
        : ["window", "proposed"].includes(q!.step) ? (
          <ChooseWindow token={token} place={v.place} windows={offered(Date.now(), q!.declined ?? [])}
                        chosen={q!.step === "proposed" && q!.want_from ? windowSaid(q!.want_from, q!.want_to!) : null} />
        ) : <><h1>This link is no longer active</h1><p className="lede">Please text us and we will help.</p></>}
    </main>
  );
}

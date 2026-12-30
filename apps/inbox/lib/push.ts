import webpush from "web-push";
import { supabaseAdmin } from "./supabase-admin";
import { isDesk } from "./roles";

let configured = false;
function configure() {
  if (configured) return;
  webpush.setVapidDetails(
    process.env.VAPID_SUBJECT || "mailto:office@larabeehomesllc.com",
    process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY!,
    process.env.VAPID_PRIVATE_KEY!,
  );
  configured = true;
}

export type Push = {
  title: string;
  body: string;
  url: string;
  tag?: string;
  /** Keeps the notification in the shade and buzzes harder. Android only. */
  urgent?: boolean;
  /** Enables acting from the shade. Needed by the claim/close actions. */
  conversationId?: string;
  /** Up to two. Chrome/Android renders them; iOS ignores the array. */
  actions?: { action: "claim" | "close"; title: string }[];
};

/** The two buttons a maintenance push should carry on Android. Harmless
 *  everywhere else — iOS drops them and the notification still opens the
 *  thread when tapped. */
export const CLAIM_ACTIONS: Push["actions"] = [
  { action: "claim", title: "I've got it" },
  { action: "close", title: "Already done" },
];

/**
 * Notify specific people. Endpoints die when someone reinstalls or clears the
 * browser, and the push service answers 404/410 for those -- delete rather than
 * retry, or the dead rows accumulate forever and every send gets slower.
 */
/** Returns how many devices took it, so a caller that keeps a record can say
 *  "delivered" only when something was. Existing callers ignore it. */
export async function pushToStaff(staffIds: string[], payload: Push): Promise<number> {
  if (!staffIds.length) return 0;
  if (!process.env.VAPID_PRIVATE_KEY) return 0; // push not configured yet
  configure();

  const db = supabaseAdmin();

  /* A PRIVATE CONVERSATION'S NEWS GOES ONLY TO ITS PEOPLE.
     The notification carries the first words of the message, so sending it
     to somebody the conversation is hidden from would tell them exactly
     what the privacy is for. Filtered here, in the one function every push
     goes through, rather than in each of the eight places that send one. */
  if (payload.conversationId) {
    staffIds = await mayHear(db, payload.conversationId, staffIds);
    if (!staffIds.length) return 0;
  }
  const { data: subs } = await db
    .from("push_subscriptions")
    .select("id, endpoint, p256dh, auth")
    .in("staff_id", staffIds);
  if (!subs?.length) return 0;

  const dead: string[] = [];
  let took = 0;
  await Promise.all(subs.map(async (s) => {
    try {
      await webpush.sendNotification(
        { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
        JSON.stringify(payload),
        // Without this a phone asleep in a pocket may be told whenever it
        // next wakes up, which is not "immediately".
        { urgency: "high" },
      );
      took++;
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) dead.push(s.id);
      else console.error("push failed", code);
    }
  }));

  if (dead.length) await db.from("push_subscriptions").delete().in("id", dead);
  return took;
}

/** Of these people, the ones a conversation is not hidden from: everyone
 *  when it is not private, otherwise its own people and whoever reads
 *  everything (072). */
export async function mayHear(
  db: ReturnType<typeof supabaseAdmin>, conversationId: string, ids: string[],
): Promise<string[]> {
  const { data: convo } = await db.from("conversations")
    .select("private_to").eq("id", conversationId).maybeSingle();
  const only = (convo as { private_to?: string[] | null } | null)?.private_to ?? null;
  if (!only?.length) return ids;
  const { data: readers } = await db.from("staff")
    .select("id").eq("active", true).eq("reads_all_dms", true);
  const allowed = new Set([...only, ...(readers ?? []).map((r) => r.id as string)]);
  return ids.filter((id) => allowed.has(id));
}

/** Who hears about a conversation, given who is on its team.
 *
 *  A TEAM WITH NOBODY ON IT IS NOT AN AUDIENCE. The four teams exist and
 *  nobody has ever been put on one, so every maintenance request was sent to
 *  its team, which was no one, while a text with no team at all reached the
 *  office (found 30 December 2026). Empty now means the office, the same as
 *  no team.
 *
 *  And whoever reads everything is always told, so that putting two people
 *  on Maintenance one day does not quietly stop the owner's alerts. */
export async function whoHears(
  db: ReturnType<typeof supabaseAdmin>, teamId: string | null,
): Promise<string[]> {
  const { data: staff, error } = await db.from("staff")
    .select("id, role, reads_all_dms").eq("active", true);
  if (error) console.error("push: could not read staff", error.message);
  const active = staff ?? [];

  let team: string[] = [];
  if (teamId) {
    const { data } = await db.from("team_members").select("staff_id").eq("team_id", teamId);
    const on = new Set((data ?? []).map((r) => r.staff_id as string));
    team = active.filter((s) => on.has(s.id)).map((s) => s.id as string);
  }
  if (!team.length) team = active.filter((s) => isDesk(s.role)).map((s) => s.id as string);
  const owners = active.filter((s) => s.reads_all_dms).map((s) => s.id as string);
  return [...new Set([...team, ...owners])];
}

/** Everyone who should hear about this conversation, minus the person who
 *  caused the event -- nobody needs their own action pushed back at them. */
export async function pushToTeam(
  teamId: string | null, payload: Push, exceptStaffId?: string | null,
) {
  const ids = await whoHears(supabaseAdmin(), teamId);
  await pushToStaff(ids.filter((id) => id !== exceptStaffId), payload);
}

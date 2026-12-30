/** Who a new message or maintenance request alerts.
 *  Run: node lib/__fixtures__/alerts.test.mjs
 *
 *  The real push.ts, against a stand-in database and a stand-in push service.
 *  Every maintenance request used to go to a team nobody is on, so it alerted
 *  no one, and nothing said so. */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import ts from "typescript";

const lib = join(dirname(fileURLToPath(import.meta.url)), "..");
const url = (js) => "data:text/javascript," + encodeURIComponent(js);
const js = (f) => ts.transpileModule(readFileSync(join(lib, f), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText;

let T, sent;
const from = (table) => {
  let rows = T[table] ?? [];
  const q = {
    select: () => q, delete: () => q,
    eq: (k, v) => { rows = rows.filter((r) => r[k] === v); return q; },
    in: (k, v) => { rows = rows.filter((r) => v.includes(r[k])); return q; },
    maybeSingle: async () => ({ data: rows[0] ?? null }),
    then: (ok) => ok({ data: rows, error: null }),
  };
  return q;
};
globalThis.__alerts = { db: { from }, push: { setVapidDetails() {},
  sendNotification: async (s, body, opt) => { sent.push({ to: s.endpoint, body: JSON.parse(body), opt }); } } };
process.env.VAPID_PRIVATE_KEY = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY = "x";

const { pushToTeam } = await import(url(js("push.ts")
  .replace('"web-push"', JSON.stringify(url("export default globalThis.__alerts.push")))
  .replace('"./supabase-admin"', JSON.stringify(url("export const supabaseAdmin = () => globalThis.__alerts.db")))
  .replace('"./roles"', JSON.stringify(url(js("roles.ts"))))));
const { deviceName, isPhone } = await import(url(js("device-name.ts")));

const person = (id, role, more = {}) => ({ id, role, active: true, reads_all_dms: false, ...more });
const staff = [person("owner", "admin", { reads_all_dms: true }), person("office", "office"),
  person("gone", "office", { active: false }), person("tech", "tech"), person("crew", "crew")];
const heard = async ({ members = [], teamId = "maint", privateTo = null, except }) => {
  sent = [];
  T = { staff, team_members: members.map((staff_id) => ({ team_id: "maint", staff_id })),
    conversations: [{ id: "c1", private_to: privateTo }],
    push_subscriptions: staff.map((s) => ({ id: s.id, staff_id: s.id, endpoint: s.id })) };
  await pushToTeam(teamId, { title: "t", body: "b", url: "/c/c1", conversationId: "c1" }, except);
  return sent.map((s) => s.to).sort().join();
};

const checks = [];
const t = (name, fn) => checks.push([name, fn]);
t("a team with nobody on it alerts the office", async () => (await heard({})) === "office,owner");
t("so does no team at all", async () => (await heard({ teamId: null })) === "office,owner");
t("a team with people on it alerts them, and the owner still",
  async () => (await heard({ members: ["tech"] })) === "owner,tech");
t("somebody on two lists is alerted once", async () => (await heard({ members: ["owner"] })) === "owner");
t("a team of people who have left is a team with nobody on it",
  async () => (await heard({ members: ["gone"] })) === "office,owner");
t("a private conversation alerts only its people and the owner",
  async () => (await heard({ privateTo: ["crew"] })) === "owner");
t("nobody is alerted to what they did themselves",
  async () => (await heard({ except: "owner" })) === "office");
t("it is sent to arrive now, not when the phone next wakes",
  async () => { await heard({}); return sent.length && sent.every((s) => s.opt?.urgency === "high"); });
t("a Mac is not a phone and an iPhone is", () =>
  !isPhone("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)") && isPhone("Mozilla/5.0 (iPhone; CPU iPhone OS 26_0)")
  && deviceName("Mozilla/5.0 (Macintosh; Intel)") === "Mac");

let failed = 0;
for (const [name, fn] of checks) {
  let ok = false, why = "";
  try { ok = await fn(); } catch (e) { why = ` (${e.message})`; }
  if (!ok) failed++;
  console.log(`${ok ? "  ok " : "FAIL "} ${name}${why}`);
}
console.log(failed ? `\n${failed} of ${checks.length} wrong` : `\nall ${checks.length} good`);
process.exit(failed ? 1 : 0);

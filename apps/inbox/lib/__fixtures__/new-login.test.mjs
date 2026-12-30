/** Adding somebody whose email already has a sign-in that belongs to nobody.
 *  Run: node lib/__fixtures__/new-login.test.mjs   (see lib/new-login.ts) */
import { readFileSync } from "node:fs";
import ts from "typescript";
const js = ts.transpileModule(readFileSync(new URL("../new-login.ts", import.meta.url), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
const { newLogin, undoLogin } = await import("data:text/javascript," + encodeURIComponent(js));

/** Users, and which of them are staff. Remembers what was changed. */
function fake(users, staff, { staffError = null } = {}) {
  const did = { updated: [], deleted: [] };
  return { did,
    auth: { admin: {
      createUser: async ({ email }) => {
        if (users.some((u) => u.email === email)) {
          return { data: { user: null }, error: { message: "A user with this email address has already been registered" } };
        }
        if (email.startsWith("broken")) return { data: { user: null }, error: { message: "database down" } };
        const user = { id: "new", email }; users.push(user);
        return { data: { user }, error: null };
      },
      listUsers: async ({ page, perPage }) =>
        ({ data: { users: users.slice((page - 1) * perPage, page * perPage) }, error: null }),
      updateUserById: async (id, patch) => { did.updated.push([id, patch]); return { error: null }; },
      deleteUser: async (id) => { did.deleted.push(id); },
    } },
    from: () => ({ select: () => ({ eq: (_c, id) => ({ maybeSingle: async () =>
      staffError ? { data: null, error: staffError }
                 : { data: staff.includes(id) ? { id } : null, error: null } }) }) }),
  };
}
// The wanted one is past the first page, among people who are not him.
const crowd = () => [...Array(250)].map((_, i) => ({ id: `u${i}`, email: `u${i}@x.com` }))
  .concat({ id: "orphan", email: "sam@x.com" }, { id: "worker", email: "pat@x.com" });

const checks = [];
const t = async (name, fn) => {
  try { checks.push([name, !!(await fn())]); } catch (e) { checks.push([`${name} (threw ${e.message})`, false]); }
};
await t("a new address gets a new sign-in", async () => {
  const r = await newLogin(fake(crowd(), ["worker"]), "new@x.com"); return r.ok && r.made && r.id === "new"; });
await t("a sign-in that belongs to nobody is taken up", async () => {
  const r = await newLogin(fake(crowd(), ["worker"]), "sam@x.com"); return r.ok && !r.made && r.id === "orphan"; });
await t("and its old password stops working", async () => {
  const f = fake(crowd(), ["worker"]); await newLogin(f, "sam@x.com");
  return f.did.updated.length === 1 && f.did.updated[0][0] === "orphan" && f.did.updated[0][1].password.length > 30; });
await t("a member of staff's sign-in is refused and untouched", async () => {
  const f = fake(crowd(), ["worker"]); const r = await newLogin(f, "pat@x.com");
  return !r.ok && r.taken && f.did.updated.length === 0; });
await t("not being able to read staff is not a yes", async () => {
  const f = fake(crowd(), [], { staffError: { message: "no" } }); const r = await newLogin(f, "sam@x.com");
  return !r.ok && r.taken && f.did.updated.length === 0; });
await t("another failure is not called taken", async () => {
  const r = await newLogin(fake(crowd(), []), "broken@x.com"); return !r.ok && !r.taken && r.error === "database down"; });
await t("undo deletes what was made, never what was there", async () => {
  const f = fake([], []); await undoLogin(f, { id: "a", made: true }); await undoLogin(f, { id: "b", made: false });
  return f.did.deleted.join() === "a"; });

const bad = checks.filter(([, ok]) => !ok);
for (const [n, ok] of checks) console.log(ok ? "  ok  " : "  FAIL", n);
console.log(`${checks.length - bad.length}/${checks.length}`);
process.exit(bad.length ? 1 : 0);

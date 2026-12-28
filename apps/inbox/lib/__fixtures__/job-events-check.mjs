/** Migration 078 on a real Postgres: a job's history can be read by whoever
 *  can read the job, written by the server, and changed by nobody.
 *  Run: node lib/__fixtures__/job-events-check.mjs */
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const SQL = join(here, "../../../../docs/shared-line/078-what-happened-on-a-job.sql");
const PGROOT = "/usr/lib/postgresql";
const BIN = existsSync(PGROOT)
  ? readdirSync(PGROOT).map((v) => join(PGROOT, v, "bin")).find((d) => existsSync(join(d, "initdb"))) : null;
if (!BIN) { console.log("skipped: no postgres here."); process.exit(0); }

const PORT = "55478";
const dir = mkdtempSync(join(tmpdir(), "job-events-"));
const run = (cmd, args) => execFileSync(cmd, args, { encoding: "utf8", stdio: "pipe" });
const asPg = (line) => {
  try { run("id", ["postgres"]); return ["su", ["postgres", "-c", line]]; }
  catch { return ["sh", ["-c", line]]; }
};
const psql = (...a) => run("psql", ["-h", "/tmp", "-p", PORT, "-U", "postgres", "-v", "ON_ERROR_STOP=1", "-qtA", ...a]).trim();
const refused = (sql, want) => {
  try { psql("-c", sql); return false; } catch (e) { return want.test(String(e.stderr)); }
};

const results = [];
const t = (name, fn) => {
  let ok = false, why = "";
  try { ok = Boolean(fn()); } catch (e) { why = ` (threw: ${String(e.stderr ?? e.message).split("\n")[0]})`; }
  results.push(`${ok ? "  ok " : "FAIL "} ${name}${why}`);
};

const SEEN = "10000000-0000-0000-0000-000000000001";
const HIDDEN = "10000000-0000-0000-0000-000000000002";
const add = (id, kind = "note") =>
  `insert into work_order_events (work_order_id, kind, body) values ('${id}','${kind}','x')`;

try {
  run("chmod", ["777", dir]);
  run(...asPg(`${BIN}/initdb -D ${dir}/d -A trust -U postgres`));
  run(...asPg(`${BIN}/pg_ctl -w -D ${dir}/d -o '-p ${PORT} -k /tmp' -l ${dir}/log start`));
  /* The blanket grant is what a Supabase project carries, and is the case
     where the revoke has something to take back. */
  psql("-c", `create role anon; create role authenticated; create role service_role bypassrls;
    alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
    create table staff (id uuid primary key);
    create table work_orders (id uuid primary key, visible boolean);
    alter table work_orders enable row level security;
    create policy seen on work_orders for select using (visible);
    insert into work_orders values ('${SEEN}', true), ('${HIDDEN}', false);`);
  t("078 applies", () => { psql("-1", "-f", SQL); return true; });
  t("and replays", () => { psql("-1", "-f", SQL); return true; });
  t("the server can write a line", () => {
    psql("-c", `set role service_role; ${add(SEEN)}; ${add(HIDDEN)}`); return true;
  });
  t("the office reads the history of a job it can see, and only that",
    () => psql("-c", "set role authenticated; select string_agg(work_order_id::text, ',') from work_order_events") === SEEN);
  t("nobody signed out reads any of it",
    () => refused("set role anon; select * from work_order_events", /permission denied/));
  t("a signed-in person cannot write one", () => refused(`set role authenticated; ${add(SEEN)}`, /permission denied/));
  t("or change one", () => refused("set role authenticated; update work_order_events set body = 'y'", /permission denied/));
  t("or delete one", () => refused("set role authenticated; delete from work_order_events", /permission denied/));
  t("nor can the server rewrite one", () => refused("set role service_role; update work_order_events set body = 'y'", /permission denied/));
  t("a made-up kind is refused", () => refused(add(SEEN, "gossip"), /violates check constraint/));
} catch (e) {
  results.push(`FAIL  the harness itself fell over: ${String(e.stderr ?? e.message).slice(0, 300)}`);
} finally {
  try { run(...asPg(`${BIN}/pg_ctl -D ${dir}/d stop -m fast`)); } catch { /* never started */ }
}
console.log(results.join("\n"));
const bad = results.filter((r) => r.startsWith("FAIL")).length;
console.log(bad ? `\n${bad} failed` : "\na job's history holds");
process.exit(bad ? 1 : 0);

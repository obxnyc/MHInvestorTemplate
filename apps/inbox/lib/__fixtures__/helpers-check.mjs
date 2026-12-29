/** Migration 082 on a real Postgres: a second person on a work order is seen by
 *  the office and by themselves, nobody else, and the two policies that lean on
 *  each other's tables do not go round for ever.
 *  Run: node lib/__fixtures__/helpers-check.mjs */
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const SQL = join(here, "../../../../docs/shared-line/082-more-than-one-person-on-a-job.sql");
const PGROOT = "/usr/lib/postgresql";
const BIN = existsSync(PGROOT)
  ? readdirSync(PGROOT).map((v) => join(PGROOT, v, "bin")).find((d) => existsSync(join(d, "initdb"))) : null;
if (!BIN) { console.log("skipped: no postgres here."); process.exit(0); }

const PORT = "55482";
const dir = mkdtempSync(join(tmpdir(), "helpers-"));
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

const W1 = "10000000-0000-0000-0000-000000000001", W2 = "10000000-0000-0000-0000-000000000002";
const OFFICE = "20000000-0000-0000-0000-000000000001", TECH = "20000000-0000-0000-0000-000000000002",
  OTHER = "20000000-0000-0000-0000-000000000003", MAN = "30000000-0000-0000-0000-000000000001";
const as = (who, sql) => psql("-c", `set role authenticated; set app.uid = '${who}'; ${sql}`);
const JOBS = "select coalesce(string_agg(id::text, ',' order by id), '') from work_orders";

try {
  run("chmod", ["777", dir]);
  run(...asPg(`${BIN}/initdb -D ${dir}/d -A trust -U postgres`));
  run(...asPg(`${BIN}/pg_ctl -w -D ${dir}/d -o '-p ${PORT} -k /tmp' -l ${dir}/log start`));
  /* The blanket grant is what a Supabase project carries. */
  psql("-c", `create role anon; create role authenticated; create role service_role bypassrls;
    alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
    create schema auth; grant usage on schema auth to authenticated;
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('app.uid', true), '')::uuid $$;
    create type staff_role as enum ('admin','office','tech');
    create table staff (id uuid primary key, role staff_role);
    create table contacts (id uuid primary key);
    create function staff_has_role(variadic r staff_role[]) returns boolean language sql stable security definer as
      $$ select exists (select 1 from staff where id = auth.uid() and role = any(r)) $$;
    create table work_orders (id uuid primary key, assigned_tech uuid);
    alter table work_orders enable row level security;
    create policy office_reads on work_orders for select using (staff_has_role('admin','office'));
    create policy own on work_orders for select using (assigned_tech = auth.uid());
    insert into staff values ('${OFFICE}','office'),('${TECH}','tech'),('${OTHER}','tech');
    insert into contacts values ('${MAN}');
    insert into work_orders values ('${W1}'),('${W2}');`);
  t("082 applies", () => { psql("-1", "-f", SQL); return true; });
  t("and replays", () => { psql("-1", "-f", SQL); return true; });
  t("the server can put two people beside the main one", () => {
    psql("-c", `set role service_role; insert into work_order_helpers (work_order_id, contact_id) values ('${W1}','${MAN}');
      insert into work_order_helpers (work_order_id, staff_id) values ('${W1}','${TECH}')`); return true;
  });
  t("nobody is on one twice", () => refused(
    `insert into work_order_helpers (work_order_id, contact_id) values ('${W1}','${MAN}')`, /duplicate key/));
  t("a row names one person, not two and not none", () => refused(
    `insert into work_order_helpers (work_order_id) values ('${W2}')`, /helper_is_one_person/) && refused(
    `insert into work_order_helpers (work_order_id, contact_id, staff_id) values ('${W2}','${MAN}','${OTHER}')`, /helper_is_one_person/));
  t("the office reads both work orders and everybody on them",
    () => as(OFFICE, JOBS) === `${W1},${W2}` && as(OFFICE, "select count(*) from work_order_helpers") === "2");
  t("somebody added reads the one they are on, and no other", () => as(TECH, JOBS) === W1);
  t("and only their own line of it", () => as(TECH, "select count(*) from work_order_helpers") === "1");
  t("somebody not on it reads nothing", () => as(OTHER, JOBS) === "");
  t("a signed-in person cannot add themselves", () => refused(
    `set role authenticated; insert into work_order_helpers (work_order_id, staff_id) values ('${W2}','${OTHER}')`, /permission denied/));
  t("nobody signed out reads any of it", () => refused("set role anon; select * from work_order_helpers", /permission denied/));
} catch (e) {
  results.push(`FAIL  the harness itself fell over: ${String(e.stderr ?? e.message).slice(0, 300)}`);
} finally {
  try { run(...asPg(`${BIN}/pg_ctl -D ${dir}/d stop -m fast`)); } catch { /* never started */ }
}
console.log(results.join("\n"));
const bad = results.filter((r) => r.startsWith("FAIL")).length;
console.log(bad ? `\n${bad} failed` : "\ntwo people on one work order holds");
process.exit(bad ? 1 : 0);

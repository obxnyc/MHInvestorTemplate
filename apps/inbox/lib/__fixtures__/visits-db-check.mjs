/** Migration 083 on a real Postgres: who may read what a tenant was asked, that
 *  a moved visit settles the question and drops its window, and that a reminder
 *  can be claimed once. Run: node lib/__fixtures__/visits-db-check.mjs */
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const SQL = join(dirname(fileURLToPath(import.meta.url)), "../../../../docs/shared-line/083-visits-the-tenant-answers.sql");
const PGROOT = "/usr/lib/postgresql";
const BIN = existsSync(PGROOT)
  ? readdirSync(PGROOT).map((v) => join(PGROOT, v, "bin")).find((d) => existsSync(join(d, "initdb"))) : null;
if (!BIN) { console.log("skipped: no postgres here."); process.exit(0); }
const PORT = "55483", dir = mkdtempSync(join(tmpdir(), "visits-"));
const run = (cmd, args) => execFileSync(cmd, args, { encoding: "utf8", stdio: "pipe" });
const asPg = (line) => {
  try { run("id", ["postgres"]); return ["su", ["postgres", "-c", line]]; } catch { return ["sh", ["-c", line]]; }
};
const psql = (...a) => run("psql", ["-h", "/tmp", "-p", PORT, "-U", "postgres", "-v", "ON_ERROR_STOP=1", "-qtA", ...a]).trim();
const q = (sql) => psql("-c", sql);
const refused = (sql, want) => { try { q(sql); return false; } catch (e) { return want.test(String(e.stderr)); } };
const results = [];
const t = (name, fn) => {
  let ok = false, why = "";
  try { ok = Boolean(fn()); } catch (e) { why = ` (threw: ${String(e.stderr ?? e.message).split("\n")[0]})`; }
  results.push(`${ok ? "  ok " : "FAIL "} ${name}${why}`);
};
const W = "10000000-0000-0000-0000-000000000001", C = "40000000-0000-0000-0000-000000000001";
const OFFICE = "20000000-0000-0000-0000-000000000001", TECH = "20000000-0000-0000-0000-000000000002";
const as = (who, sql) => q(`set role authenticated; set app.uid = '${who}'; ${sql}`);
const server = (sql) => q(`set role service_role; ${sql}`);
const step = () => q("select step from visit_requests");
const asked = (s) => server(`update visit_requests set step = '${s}'`);

try {
  run("chmod", ["777", dir]);
  run(...asPg(`${BIN}/initdb -D ${dir}/d -A trust -U postgres`));
  run(...asPg(`${BIN}/pg_ctl -w -D ${dir}/d -o '-p ${PORT} -k /tmp' -l ${dir}/log start`));
  q(`create role anon; create role authenticated; create role service_role bypassrls;
    alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
    create schema auth; grant usage on schema auth to authenticated;
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('app.uid', true), '')::uuid $$;
    create type staff_role as enum ('admin','office','tech');
    create type wo_status as enum ('new','assigned','accepted','scheduled','in_progress','needs_parts','done','cancelled');
    create table staff (id uuid primary key, role staff_role);
    create function staff_has_role(variadic r staff_role[]) returns boolean language sql stable security definer as
      $$ select exists (select 1 from staff where id = auth.uid() and role = any(r)) $$;
    create table conversations (id uuid primary key);
    create table work_orders (id uuid primary key, status wo_status default 'new', scheduled_for timestamptz);
    insert into staff values ('${OFFICE}','office'),('${TECH}','tech');
    insert into conversations values ('${C}');
    insert into work_orders values ('${W}', 'scheduled', '2026-12-30 14:00+00');
    create schema private; create table private.cron_tokens (name text, token text);
    insert into private.cron_tokens values ('clock-texts', 'tok');
    create schema net; create table net.called (url text, headers jsonb);
    create function net.http_get(url text, headers jsonb, timeout_milliseconds int) returns bigint language sql as
      $$ insert into net.called values (url, headers) returning 1::bigint $$;
    create schema cron; create table cron.job (jobname text primary key, schedule text, command text);
    create function cron.schedule(text, text, text) returns bigint language sql as
      $$ insert into cron.job values ($1,$2,$3) on conflict (jobname) do update set command = $3 returning 1::bigint $$;`);
  t("083 applies", () => { psql("-1", "-f", SQL); return true; });
  t("and replays", () => { psql("-1", "-f", SQL); return q("select count(*) from cron.job") === "1"; });

  t("the server writes down what was asked", () => {
    server(`insert into visit_requests (work_order_id, conversation_id, step, token) values ('${W}','${C}','confirm','secret')`);
    return step() === "confirm"; });
  t("the office reads it", () => as(OFFICE, "select step from visit_requests") === "confirm");
  t("somebody in the field does not", () => as(TECH, "select count(step) from visit_requests") === "0");
  t("nobody signed in is handed the tenant's link", () => refused(
    `set role authenticated; set app.uid = '${OFFICE}'; select token from visit_requests`, /permission denied/));
  t("nor can they answer for the tenant", () => refused(
    `set role authenticated; set app.uid = '${OFFICE}'; update visit_requests set step = 'gone'`, /permission denied/));
  t("nobody signed out reads any of it", () => refused("set role anon; select step from visit_requests", /permission denied/)
    && refused("set role anon; select key from visit_texts", /permission denied/));

  t("a text is claimed once", () => {
    server(`insert into visit_texts (key, work_order_id, body) values ('k','${W}','hello')`);
    return refused(`set role service_role; insert into visit_texts (key, work_order_id, body) values ('k','${W}','hello')`, /duplicate key/); });

  t("taking a visit off the schedule leaves the question open", () => {
    server("update work_orders set scheduled_for = null, status = 'assigned'"); return step() === "confirm"; });
  t("a window confirmed is kept whole, and settles it", () => { asked("proposed");
    server("update work_orders set scheduled_for = '2026-12-31 18:00+00', visit_ends_at = '2026-12-31 23:00+00', status = 'scheduled'");
    return step() === "settled" && q("select visit_ends_at is not null from work_orders") === "t"; });
  t("saving anything else leaves the window alone", () => { server("update work_orders set visit_reminders = false");
    return q("select visit_ends_at is not null from work_orders") === "t"; });
  t("a visit moved by hand is not in the old window", () => {
    server("update work_orders set scheduled_for = '2027-01-02 15:00+00'"); return q("select visit_ends_at is null from work_orders") === "t"; });
  t("a finished work order asks nothing more", () => { asked("window");
    server("update work_orders set status = 'done'"); return step() === "settled"; });

  const wake = () => { q("truncate net.called"); q(q("select command from cron.job")); return q("select count(*) from net.called"); };
  t("the schedule calls nobody with no visit close", () => {
    server("update work_orders set status = 'scheduled', visit_reminders = true, scheduled_for = now() + interval '3 hours'"); return wake() === "0"; });
  t("it calls the app when one is", () => { server("update work_orders set scheduled_for = now() + interval '44 minutes'"); return wake() === "1"
    && q("select headers->>'authorization' from net.called") === "Bearer tok"; });
  t("and not when reminders are off", () => { server("update work_orders set visit_reminders = false"); return wake() === "0"; });
} catch (e) {
  results.push(`FAIL  the harness itself fell over: ${String(e.stderr ?? e.message).slice(0, 400)}`);
} finally {
  try { run(...asPg(`${BIN}/pg_ctl -D ${dir}/d stop -m fast`)); } catch { /* never started */ }
}
console.log(results.join("\n"));
const bad = results.filter((r) => r.startsWith("FAIL")).length;
console.log(bad ? `\n${bad} failed` : `\nall ${results.length} passed`);
process.exit(bad ? 1 : 0);

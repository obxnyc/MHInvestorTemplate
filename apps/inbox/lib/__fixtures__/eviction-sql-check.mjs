/** Migration 081 on a real Postgres: an eviction case cannot be filed without
 *  approval, a tenant has one open case, and only an admin reads any of it.
 *  Run: node lib/__fixtures__/eviction-sql-check.mjs */
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const SQL = join(here, "../../../../docs/shared-line/081-eviction-cases.sql");
const PGROOT = "/usr/lib/postgresql";
const BIN = existsSync(PGROOT)
  ? readdirSync(PGROOT).map((v) => join(PGROOT, v, "bin")).find((d) => existsSync(join(d, "initdb"))) : null;
if (!BIN) { console.log("skipped: no postgres here."); process.exit(0); }

const PORT = "55481";
const dir = mkdtempSync(join(tmpdir(), "evictions-"));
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

const ADMIN = "10000000-0000-0000-0000-000000000001", OFFICE = "10000000-0000-0000-0000-000000000002";
const CASE = "20000000-0000-0000-0000-000000000001";
const as = (who, sql) => `set role authenticated; set app.who = '${who}'; ${sql}`;
const server = (sql) => psql("-c", `set role service_role; ${sql}`);

try {
  run("chmod", ["777", dir]);
  run(...asPg(`${BIN}/initdb -D ${dir}/d -A trust -U postgres`));
  run(...asPg(`${BIN}/pg_ctl -w -D ${dir}/d -o '-p ${PORT} -k /tmp' -l ${dir}/log start`));
  psql("-c", `create role anon; create role authenticated; create role service_role bypassrls;
    alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
    create table staff (id uuid primary key, role text, active boolean);
    create table contacts (id uuid primary key); create table units (id uuid primary key);
    create table properties (id uuid primary key);
    create function staff_has_role(r text) returns boolean language sql stable security definer as
      $f$ select exists (select 1 from staff where id::text = current_setting('app.who', true) and role = r and active) $f$;
    insert into staff values ('${ADMIN}','admin',true), ('${OFFICE}','office',true);`);
  t("081 applies", () => { psql("-1", "-f", SQL); return true; });
  t("and replays", () => { psql("-1", "-f", SQL); return true; });
  t("the server opens a case and writes its history", () => {
    server(`insert into eviction_cases (id, rm_tenant_id) values ('${CASE}', 7); insert into eviction_events (case_id, body) values ('${CASE}','Case started')`);
    return true;
  });
  t("a second open case for the tenant is refused", () =>
    refused("set role service_role; insert into eviction_cases (rm_tenant_id) values (7)", /eviction_one_open_case/));
  t("filed without approval is refused", () =>
    refused(`set role service_role; update eviction_cases set status = 'filed', filed_on = '2026-12-18' where id = '${CASE}'`, /eviction_needs_approval/));
  t("approved but with no filing date is refused", () =>
    refused(`set role service_role; update eviction_cases set status = 'filed', approved_at = now(), approved_by = '${ADMIN}' where id = '${CASE}'`, /eviction_filed_has_a_day/));
  t("approved and dated goes through", () => {
    server(`update eviction_cases set status = 'filed', filed_on = '2026-12-18', approved_at = now(), approved_by = '${ADMIN}' where id = '${CASE}'`);
    return true;
  });
  t("an admin reads the case and its history", () =>
    psql("-c", as(ADMIN, "select (select count(*) from eviction_cases) || ',' || (select count(*) from eviction_events)")) === "1,1");
  t("the office reads neither", () =>
    psql("-c", as(OFFICE, "select (select count(*) from eviction_cases) || ',' || (select count(*) from eviction_events)")) === "0,0");
  t("signed out is refused", () => refused("set role anon; select * from eviction_cases", /permission denied/));
  t("an admin cannot write one past the server", () => refused(as(ADMIN, "update eviction_cases set status = 'closed'"), /permission denied/));
  t("the history cannot be rewritten or removed, even by the server", () =>
    refused("set role service_role; update eviction_events set body = 'y'", /permission denied/)
    && refused("set role service_role; delete from eviction_events", /permission denied/));
  t("nor a case deleted", () => refused("set role service_role; delete from eviction_cases", /permission denied/));
  t("once closed, the tenant can have a new case", () => {
    server(`update eviction_cases set status = 'closed' where id = '${CASE}'; insert into eviction_cases (rm_tenant_id) values (7)`);
    return true;
  });
} catch (e) {
  results.push(`FAIL  the harness itself fell over: ${String(e.stderr ?? e.message).slice(0, 300)}`);
} finally {
  try { run(...asPg(`${BIN}/pg_ctl -D ${dir}/d stop -m fast`)); } catch { /* never started */ }
}
console.log(results.join("\n"));
const bad = results.filter((r) => r.startsWith("FAIL")).length;
console.log(bad ? `\n${bad} failed` : "\neviction cases hold");
process.exit(bad ? 1 : 0);

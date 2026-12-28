/** 069 and 080 against a real Postgres.  Run: node lib/__fixtures__/collections-sql-check.mjs
 *
 *  What reading them cannot say: that they apply, that they apply twice, that
 *  a demand on file cannot be altered by anybody, that one returned payment
 *  cannot be entered twice, and that a person not shown Collections gets no
 *  rows from the database itself. The last is asked as `authenticated`, since
 *  row policies do not apply to a superuser.
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const docs = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..", "docs", "shared-line");
const F69 = join(docs, "069-rent-collections.sql"), F80 = process.env.SQL_080 ?? join(docs, "080-payment-plans-and-opt-outs.sql");
const BIN = ["/usr/lib/postgresql/16/bin", "/usr/lib/postgresql/15/bin", "/usr/local/pgsql/bin"].find((d) => existsSync(join(d, "initdb")));
if (!BIN) { console.log("SKIPPED: no postgres here to run the migration against -- this is not a pass."); process.exit(2); }

const PORT = "55447", dir = mkdtempSync(join(tmpdir(), "collections-check-"));
const run = (cmd, args, opts = {}) => execFileSync(cmd, args, { encoding: "utf8", stdio: "pipe", ...opts });
const pg = (line) => { try { run("id", ["postgres"]); return run("su", ["postgres", "-c", line]); } catch (e) { if (e.status === undefined || /no such user/.test(String(e.stderr))) return run("sh", ["-c", line]); throw e; } };
const sql = (q) => run("psql", ["-h", "127.0.0.1", "-p", PORT, "-U", "postgres", "-qAt", "-v", "ON_ERROR_STOP=1", "-c", q]).trim();
const file = (f) => run("psql", ["-h", "127.0.0.1", "-p", PORT, "-U", "postgres", "-qAt", "-1", "-v", "ON_ERROR_STOP=1", "-f", f]);
const NAT = "00000000-0000-0000-0000-00000000000b", ALEX = "00000000-0000-0000-0000-00000000000c";
const as = (who, q) => sql(`begin; set local role authenticated; set local request.jwt.claim.sub = '${who}'; ${q}; commit`);
const refused = (q, why) => { try { sql(q); return false; } catch (e) { return why.test(String(e.stderr)); } };

const results = [];
const t = (name, fn) => {
  let ok = false, why = "";
  try { ok = Boolean(fn()); } catch (e) { why = ` (threw: ${String(e.stderr ?? e.message).split("\n").find((l) => l.includes("ERROR")) ?? e.message})`; }
  results.push([ok, name + why]);
};

try {
  run("chmod", ["777", dir]);
  pg(`${BIN}/initdb -D ${dir}/data -U postgres -A trust >/dev/null && ${BIN}/pg_ctl -D ${dir}/data -o '-p ${PORT} -k ${dir}' -w start >/dev/null`);
  sql(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create schema cron;
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    grant usage on schema auth to authenticated;
    create function cron.schedule(a text, b text, c text) returns bigint language sql as $$ select 1::bigint $$;
    create table staff (id uuid primary key, full_name text, role text, hidden_areas text[] default '{}');
    insert into staff values ('${NAT}','Nat','office','{collections}'), ('${ALEX}','Alex','office','{}');
    create function staff_has_role(variadic r text[]) returns boolean language sql stable security definer as $$ select exists (select 1 from staff where id = auth.uid() and role = any(r)) $$;
    create function area_hidden(p_area text) returns boolean language sql stable security definer as $$ select exists (select 1 from staff s where s.id = auth.uid() and p_area = any(s.hidden_areas)) $$;
    create table contacts (id uuid primary key, phone text); create table units (id uuid primary key);
    create table conversations (id uuid primary key, contact_id uuid);
    create table messages (id uuid primary key default gen_random_uuid(), conversation_id uuid, direction text, body text, created_at timestamptz);
    insert into contacts values ('10000000-0000-0000-0000-000000000001','+12525550101'), ('10000000-0000-0000-0000-000000000002','+12525550102'), ('10000000-0000-0000-0000-000000000003','+12525550103');
    insert into conversations select id, id from contacts;
    insert into messages (conversation_id, direction, body, created_at) values
      ('10000000-0000-0000-0000-000000000001','inbound','Stop','2026-11-01'), ('10000000-0000-0000-0000-000000000002','inbound','STOP','2026-11-01'),
      ('10000000-0000-0000-0000-000000000002','inbound','Start','2026-11-02'), ('10000000-0000-0000-0000-000000000003','outbound','Reply STOP','2026-11-02'),
      ('10000000-0000-0000-0000-000000000003','inbound','the water will not stop','2026-11-03');
    grant usage on schema public to anon, authenticated, service_role;
    alter default privileges in schema public grant all on tables to anon, authenticated, service_role;`);
  t("069 applies", () => (file(F69), true));
  t("080 applies", () => (file(F80), true));
  t("and again, changing nothing", () => (file(F80), true));
  t("everything that acts starts switched off", () => sql("select sending, auto_send, returns_mode from collection_settings") === "f|f|off");
  t("the follow-up text is in the list once", () => sql("select count(*) from collection_settings, unnest(enabled) e where e = 'follow_up'") === "1");
  t("somebody who already texted STOP is on file, and nobody else", () => sql("select phone from text_optouts") === "+12525550101");

  sql("insert into collection_accounts (rm_tenant_id, name) values (7,'Dana Whitlock'), (8,'Theo Marsh')");
  sql("insert into rent_demands (rm_tenant_id, served_on, method, amount_cents, body) values (7,'2026-12-06','hand',125000,'pay')");
  t("a demand on file cannot be changed", () => refused("update rent_demands set served_on = '2026-12-01'", /is not changed/));
  t("nor deleted", () => refused("delete from rent_demands", /is not deleted/));
  t("one recorded by mistake can be set aside, once", () => (sql("update rent_demands set voided_at = now()"), refused("update rent_demands set voided_at = null", /is not changed/)));
  t("one agreement at a time", () => (sql("insert into collection_plans (rm_tenant_id, balance_at_cents) values (7,1)"), refused("insert into collection_plans (rm_tenant_id, balance_at_cents) values (7,1)", /one_plan_per_tenant/)));

  const ret = (txn, pay = "null") => `insert into payment_returns (txn, paid_on, resident, reason, cents, rm_payment_id) values ('${txn}','2026-12-01','Dana Whitlock','x',100,${pay})`;
  t("one Zego transaction is one row", () => (sql(ret("900", "10")), refused(ret("900"), /payment_returns_pkey/)));
  t("two returns cannot claim one Rent Manager payment", () => refused(ret("901", "10"), /one_return_per_payment/));
  t("a fee over $35 cannot be set", () => refused("update collection_settings set nsf_fee_cents = 3600", /check constraint/));
  t("the server cannot delete a demand or a returned payment", () => refused("set role service_role; delete from payment_returns", /permission denied/) && refused("set role service_role; delete from rent_demands", /permission denied/));

  for (const table of ["collection_accounts", "payment_returns", "rent_demands", "collection_plans"]) {
    t(`${table}: the office reads it, somebody not shown Collections does not`, () =>
      Number(as(ALEX, `select count(*) from ${table}`)) > 0 && as(NAT, `select count(*) from ${table}`) === "0");
  }
  t("nobody signed in can write a returned payment", () => refused(`set role authenticated; ${ret("902")}`, /permission denied/));
  t("a stranger reads nothing", () => refused("set role anon; select * from payment_returns", /permission denied/) && refused("set role anon; select * from text_optouts", /permission denied/));
} catch (e) {
  results.push([false, `the harness could not finish: ${String(e.stderr ?? e.message).slice(0, 400)}`]);
} finally {
  try { pg(`${BIN}/pg_ctl -D ${dir}/data -m immediate stop >/dev/null`); } catch { /* it never started */ }
}
const bad = results.filter(([ok]) => !ok).length;
for (const [ok, name] of results) console.log(`${ok ? "ok  " : "FAIL"} ${name}`);
console.log(bad ? `\n${bad} of ${results.length} failed` : `\nall ${results.length} good`);
process.exit(bad ? 1 : 0);

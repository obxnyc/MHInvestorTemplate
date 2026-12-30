/** Migration 084 on a real Postgres, as each kind of person: maintenance
 *  staff start projects and write scope, and cannot read an invoice.
 *  Run: node lib/__fixtures__/maintenance-staff-db-check.mjs */
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const SQL = join(here, "../../../../docs/shared-line/084-what-maintenance-staff-may-do.sql");
const PGROOT = "/usr/lib/postgresql";
const BIN = existsSync(PGROOT)
  ? readdirSync(PGROOT).map((v) => join(PGROOT, v, "bin")).find((d) => existsSync(join(d, "initdb"))) : null;
if (!BIN) { console.log("skipped: no postgres here."); process.exit(0); }

const PORT = "55484";
const dir = mkdtempSync(join(tmpdir(), "maint-staff-"));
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

const as = (role, sql) => psql("-c", `set role authenticated; set app.role = '${role}'; ${sql}`);
const P = "10000000-0000-0000-0000-000000000001";
const project = (cols = "", vals = "") => `insert into projects (id${cols}) values (gen_random_uuid()${vals})`;
const denied = /row-level security/;
const kept = (role, sql) => refused(`set role authenticated; set app.role = '${role}'; ${sql}`, denied);

try {
  run("chmod", ["777", dir]);
  run(...asPg(`${BIN}/initdb -D ${dir}/d -A trust -U postgres`));
  run(...asPg(`${BIN}/pg_ctl -w -D ${dir}/d -o '-p ${PORT} -k /tmp' -l ${dir}/log start`));
  /* The tables with the policies 029 and 075 left on them, and a role read
     from a setting in place of a signed-in person. */
  psql("-c", `create role authenticated;
    create type staff_role as enum ('admin','office','tech','shower','crew','viewer');
    create function staff_has_role(variadic r staff_role[]) returns boolean language sql stable
      as $$ select current_setting('app.role')::staff_role = any(r) $$;
    create function is_active_staff() returns boolean language sql as $$ select true $$;
    create schema storage; grant usage on schema storage to authenticated;
    create table storage.objects (bucket_id text, name text);
    create function storage.foldername(n text) returns text[] language sql as $$ select string_to_array(n, '/') $$;
    create table vendor_invoices (id int);
    create table projects (id uuid primary key, stage text not null default 'pre', budget_cents int, approved_by uuid);
    create table project_scope (project_id uuid, description text);
    alter table storage.objects enable row level security; alter table vendor_invoices enable row level security;
    alter table projects enable row level security; alter table project_scope enable row level security;
    grant select, insert, update on all tables in schema public, storage to authenticated;
    create policy staff_reads_invoices on vendor_invoices for select using (is_active_staff());
    create policy staff_adds_invoices on vendor_invoices for insert with check (is_active_staff());
    create policy staff_reads_invoice_files on storage.objects for select using (is_active_staff());
    create policy staff_read_projects on projects for select using (is_active_staff());
    create policy desk_writes_projects on projects for insert with check (staff_has_role('admin','office'));
    create policy desk_changes_projects on projects for update using (staff_has_role('admin','office'));
    create policy desk_writes_scope on project_scope for insert with check (staff_has_role('admin','office'));
    insert into vendor_invoices values (1); insert into projects (id) values ('${P}');
    insert into storage.objects values ('attachments', 'invoices/a.pdf');`);
  t("before: maintenance staff can read invoices", () => as("tech", "select count(*) from vendor_invoices") === "1");
  t("before: and cannot start a project", () => kept("tech", project()));
  t("084 applies", () => { psql("-1", "-f", SQL); return true; });
  t("and replays", () => { psql("-1", "-f", SQL); return true; });
  for (const r of ["tech", "shower", "crew"]) {
    t(`${r} reads no invoice and no invoice file`, () =>
      as(r, "select (select count(*) from vendor_invoices) + (select count(*) from storage.objects)") === "0");
    t(`${r} cannot enter one`, () => kept(r, "insert into vendor_invoices values (2)"));
  }
  for (const r of ["admin", "office", "viewer"]) {
    t(`${r} still reads them`, () =>
      as(r, "select (select count(*) from vendor_invoices) + (select count(*) from storage.objects)") === "2");
  }
  t("the office still enters one", () => { as("office", "insert into vendor_invoices values (3)"); return true; });
  for (const r of ["admin", "office", "tech"]) {
    t(`${r} starts a project and writes its scope`, () => {
      as(r, `${project()}; insert into project_scope values ('${P}', 'x')`); return true; });
  }
  for (const r of ["shower", "crew", "viewer"]) {
    t(`${r} does neither`, () => kept(r, project()) && kept(r, `insert into project_scope values ('${P}', 'x')`));
  }
  t("maintenance staff cannot start one already approved, moved on or budgeted", () =>
    kept("tech", project(", approved_by", ", gen_random_uuid()")) && kept("tech", project(", stage", ", 'approved'"))
    && kept("tech", project(", budget_cents", ", 100")));
  t("nor change one", () => as("tech", "with u as (update projects set budget_cents = 1 returning 1) select count(*) from u") === "0");
} catch (e) {
  results.push(`FAIL  the harness itself fell over: ${String(e.stderr ?? e.message).slice(0, 300)}`);
} finally {
  try { run(...asPg(`${BIN}/pg_ctl -D ${dir}/d stop -m fast`)); } catch { /* never started */ }
}
console.log(results.join("\n"));
const bad = results.filter((r) => r.startsWith("FAIL")).length;
console.log(bad ? `\n${bad} failed` : "\nmaintenance staff hold");
process.exit(bad ? 1 : 0);

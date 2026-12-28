/**
 * 077 against a real Postgres: who can read the park owner list.
 *
 * Asked as each role, never read off the grants. The grants are what misled
 * everybody: `anon` was listed as holding SELECT on `mhp_owners` and could not
 * read a row of it, because the view asks as the reader and the table under it
 * says no.
 *
 * The database is built the way 069 and 070 left the live one, including the
 * default privileges that hand every new object to `anon` -- without those the
 * revoke is a no-op and proves nothing.
 *
 *   node lib/__fixtures__/owner-list-check.mjs
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const SQL = process.env.OWNERS_SQL ?? join(here, "..", "..", "..", "..", "docs", "shared-line",
  "077-what-we-are-trying-to-buy.sql");
const BIN = ["/usr/lib/postgresql/17/bin", "/usr/lib/postgresql/16/bin",
  "/usr/lib/postgresql/15/bin", "/usr/local/pgsql/bin"].find((d) => existsSync(join(d, "initdb")));
if (!BIN || !existsSync(SQL)) {
  console.log("SKIPPED: no postgres here to run the migration against -- this is not a pass.");
  process.exit(2);
}

const PORT = "55477";
const dir = mkdtempSync(join(tmpdir(), "owner-list-check-"));
const run = (cmd, args) => execFileSync(cmd, args, { encoding: "utf8", stdio: "pipe" });
const asPg = (line) => {
  try { run("id", ["postgres"]); return ["su", ["postgres", "-c", line]]; }
  catch { return ["sh", ["-c", line]]; }
};

const ALEX = "00000000-0000-0000-0000-00000000000a"; // office, nothing hidden
const NAT = "00000000-0000-0000-0000-00000000000b";  // office, acquisitions hidden
const CREW = "00000000-0000-0000-0000-00000000000c";

const results = [];
const t = (name, fn) => {
  let ok = false, why = "";
  try { ok = Boolean(fn()); }
  catch (e) { why = ` (threw: ${String(e.stderr ?? e.message).split("\n").find((l) => l.includes("ERROR")) ?? e.message})`; }
  results.push(`${ok ? "  ok " : "FAIL"}  ${name}${why}`);
};

const VIEW = `
  select upper(trim(ownname)) as owner, max(ownname2) as owner2, count(*) as parcels,
    string_agg(distinct cnty, ', ') as counties,
    md5(upper(trim(ownname)) || '|' || upper(coalesce(mailadd,'')) || '|' || upper(coalesce(mzip,''))) as key
  from mhp_parcels where ownname is not null
  group by upper(trim(ownname)), upper(coalesce(mailadd,'')), upper(coalesce(mzip,''))`;

const SETUP = `
  create role anon; create role authenticated; create role service_role bypassrls;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  create schema auth;
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema auth to anon, authenticated, service_role;

  create type staff_role as enum ('admin', 'office', 'crew');
  create table staff (id uuid primary key, role staff_role, hidden_areas text[] not null default '{}');
  revoke all on staff from anon;
  insert into staff values ('${ALEX}', 'office', '{}'), ('${NAT}', 'office', '{acquisitions}'),
    ('${CREW}', 'crew', '{}');
  create function staff_has_role(variadic r staff_role[]) returns boolean
    language sql stable security definer set search_path = public as
    $$ select exists (select 1 from staff s where s.id = auth.uid() and s.role = any(r)) $$;
  create function area_hidden(p_area text) returns boolean
    language sql stable security definer set search_path = public as
    $$ select exists (select 1 from staff s where s.id = auth.uid() and p_area = any(s.hidden_areas)) $$;

  create table mhp_parcels (key text primary key, cnty text, ownname text, ownname2 text,
    mailadd text, mzip text);
  alter table mhp_parcels enable row level security;
  revoke all on mhp_parcels from anon;
  create policy office_reads_mhp_parcels on mhp_parcels for select
    using (staff_has_role('admin', 'office'));
  insert into mhp_parcels values ('1', 'Burke', 'Test Owner One', null, '1 Test St', '00001'),
    ('2', 'Burke', 'TEST OWNER ONE ', null, '1 TEST ST', '00001'),
    ('3', 'Wake', 'Test Owner Two', null, '2 Test St', '00002');
  create view mhp_owners with (security_invoker = true) as ${VIEW};

  create table mhp_leads (owner_key text primary key, stage text default 'new');
  create table mhp_touches (id bigserial primary key, owner_key text);
  create table brokers (id int); create table broker_touches (id int);
  create table broker_listings (id int); create table acquisition_settings (id int);
  do $$ declare t text; begin
    foreach t in array array['mhp_leads','mhp_touches','brokers','broker_touches',
                             'broker_listings','acquisition_settings'] loop
      execute format('alter table %I enable row level security', t);
      execute format('revoke all on %I from anon', t);
      execute format('create policy office_works on %I for all using (staff_has_role(''admin'',''office''))', t);
    end loop; end $$;
  insert into mhp_leads values ('a-key', 'talking');`;

let fell = null;
try {
  if (asPg("true")[0] === "su") run("chown", ["postgres", dir]);
  run(...asPg(`${BIN}/initdb -D ${dir}/d -A trust -U postgres`));
  run(...asPg(`${BIN}/pg_ctl -w -D ${dir}/d -o '-p ${PORT} -k /tmp' -l ${dir}/log start`));
  const base = ["-h", "/tmp", "-p", PORT, "-U", "postgres", "-d", "postgres",
    "-v", "ON_ERROR_STOP=1", "-qtA"];
  const psql = (sql) => run("psql", [...base, "-c", sql]).trim();
  const as = (role, who, sql) => psql(
    `begin; set local role ${role}; set local "request.jwt.claim.sub" = '${who}'; ${sql}; commit;`);
  // The reason as well as the refusal: "it threw" is true of a typo.
  const denied = (role, who, sql) => {
    try { as(role, who, sql); return false; }
    catch (e) { return /permission denied/.test(String(e.stderr)); }
  };
  const apply = () => {
    try { run("psql", [...base, "-1", "-f", SQL]); return null; }
    catch (e) { return String(e.stderr); }
  };
  const COUNT = "select count(*) from mhp_owners";
  const holds = (role, right) =>
    psql(`select has_table_privilege('${role}', 'mhp_owners', '${right}')`) === "t";

  psql(SETUP);

  // Before: the finding itself, so nobody has to take it on trust again.
  t("before: the grants say the public key may read the view", () => holds("anon", "SELECT"));
  t("before: and asked, it is refused", () => denied("anon", "", COUNT));

  const why = apply();
  t("the migration applies to a view, in one transaction", () => {
    if (why) throw new Error(why.split("\n")[0]);
    return true;
  });
  t("the public key holds nothing on the view", () =>
    !["SELECT", "INSERT", "UPDATE", "DELETE", "TRUNCATE"].some((r) => holds("anon", r)));
  t("the public key is refused", () => denied("anon", "", COUNT));
  t("signed in but not staff sees nobody", () => as("authenticated", "", COUNT) === "0");
  t("crew see nobody", () => as("authenticated", CREW, COUNT) === "0");
  t("the office sees the list", () => as("authenticated", ALEX, COUNT) === "2");
  t("an office person with acquisitions hidden sees nobody", () =>
    as("authenticated", NAT, COUNT) === "0");
  t("and none of the leads, which the others still see", () =>
    as("authenticated", NAT, "select count(*) from mhp_leads") === "0"
    && as("authenticated", ALEX, "select count(*) from mhp_leads") === "1");
  t("nobody signed in can write or empty the parcels", () =>
    denied("authenticated", ALEX, "truncate mhp_parcels")
    && denied("authenticated", ALEX, "delete from mhp_parcels"));

  // The Buying page and its route read with the service role.
  t("the app still reads the list, filtered and counted", () =>
    as("service_role", "", COUNT) === "2"
    && as("service_role", "", "select parcels from mhp_owners where counties = 'Burke'") === "2");
  t("and still finds one owner by key, exactly once each", () =>
    as("service_role", "", "select count(*) = count(distinct key) from mhp_owners") === "t");
  t("and still files a lead", () => as("service_role", "",
    "insert into mhp_leads values ('b-key') on conflict (owner_key) do update set stage = 'new' returning owner_key") === "b-key");

  t("running it twice is safe", () => apply() === null);

  // What the revoke is FOR. `create or replace view` keeps the grants, so with
  // them left in place this one forgotten word publishes the list.
  psql(`create or replace view mhp_owners with (security_invoker = false) as ${VIEW}`);
  t("a view re-made without security_invoker is still shut to the public key", () =>
    denied("anon", "", COUNT));
  t("and a re-run puts the setting back", () =>
    apply() === null && as("authenticated", CREW, COUNT) === "0");
} catch (e) {
  fell = String(e.stderr ?? e.message);
} finally {
  try { run(...asPg(`${BIN}/pg_ctl -D ${dir}/d stop -m fast`)); } catch { /* fine */ }
  rmSync(dir, { recursive: true, force: true });
}

console.log(results.join("\n"));
if (fell) { console.log(`FAIL  the harness could not finish: ${fell}`); process.exit(1); }
const bad = results.filter((r) => r.startsWith("FAIL")).length;
console.log(bad ? `\n${bad} failed` : "\nthe owner list holds");
process.exit(bad ? 1 : 0);

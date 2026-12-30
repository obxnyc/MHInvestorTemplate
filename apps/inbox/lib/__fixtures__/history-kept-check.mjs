/** Migration 085 on a real Postgres, as the superuser, who is let past every
 *  row policy: the history of a work order cannot be deleted or rewritten.
 *  Run: node lib/__fixtures__/history-kept-check.mjs */
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const SQL = join(dirname(fileURLToPath(import.meta.url)), "../../../../docs/shared-line/085-the-history-cannot-be-removed.sql");
const PGROOT = "/usr/lib/postgresql";
const BIN = existsSync(PGROOT)
  ? readdirSync(PGROOT).map((v) => join(PGROOT, v, "bin")).find((d) => existsSync(join(d, "initdb"))) : null;
if (!BIN) { console.log("skipped: no postgres here."); process.exit(0); }
const PORT = "55485", dir = mkdtempSync(join(tmpdir(), "history-"));
const run = (cmd, args) => execFileSync(cmd, args, { encoding: "utf8", stdio: "pipe" });
const asPg = (line) => { try { run("id", ["postgres"]); return ["su", ["postgres", "-c", line]]; } catch { return ["sh", ["-c", line]]; } };
const psql = (...a) => run("psql", ["-h", "/tmp", "-p", PORT, "-U", "postgres", "-v", "ON_ERROR_STOP=1", "-qtA", ...a]).trim();
const results = [];
const t = (name, fn) => { let ok = false, why = "";
  try { ok = Boolean(fn()); } catch (e) { why = ` (threw: ${String(e.stderr ?? e.message).split("\n")[0]})`; }
  results.push(`${ok ? "  ok " : "FAIL "} ${name}${why}`); };
const refused = (sql, want = /history (cannot|stays)/) => {
  try { psql("-c", sql); return false; } catch (e) { return want.test(String(e.stderr)); } };
const W = "10000000-0000-0000-0000-000000000001";

try {
  run("chmod", ["777", dir]);
  run(...asPg(`${BIN}/initdb -D ${dir}/d -A trust -U postgres`));
  run(...asPg(`${BIN}/pg_ctl -w -D ${dir}/d -o '-p ${PORT} -k /tmp' -l ${dir}/log start`));
  psql("-c", `create table work_orders (id uuid primary key, status text default 'new');
    create table work_order_events (id serial, work_order_id uuid references work_orders(id) on delete cascade, body text);
    create table work_order_helpers (id uuid default gen_random_uuid(), work_order_id uuid references work_orders(id) on delete cascade);
    create table audit_log (id serial, entity text, action text);
    create function log_change() returns trigger language plpgsql as $$ begin
      insert into audit_log (entity, action) values (tg_table_name, lower(tg_op)); return coalesce(new, old); end $$;
    insert into work_orders values ('${W}'); insert into work_order_events (work_order_id, body) values ('${W}', 'x');`);
  t("before: deleting a work order takes its history with it", () =>
    psql("-c", `begin; delete from work_orders; select count(*) from work_order_events; rollback`) === "0");
  t("085 applies", () => { psql("-1", "-f", SQL); return true; });
  t("and replays", () => { psql("-1", "-f", SQL); return true; });
  t("a work order cannot be deleted", () => refused("delete from work_orders"));
  t("a history line cannot be deleted", () => refused("delete from work_order_events"));
  t("or reworded", () => refused("update work_order_events set body = 'y'"));
  t("or cleared with the rest", () => refused("truncate work_order_events") && refused("truncate work_orders cascade"));
  t("a step can still be added and the work order moved on", () => { psql("-c",
    `insert into work_order_events (work_order_id, body) values ('${W}', 'z'); update work_orders set status = 'done'`); return true; });
  t("somebody put on a work order and taken off it is in the log", () => { psql("-c",
    `insert into work_order_helpers (work_order_id) values ('${W}'); delete from work_order_helpers`);
    return psql("-c", "select string_agg(action, ',' order by id) from audit_log where entity = 'work_order_helpers'") === "insert,delete"; });
  t("and the log itself cannot be changed or cleared", () => refused("update audit_log set action = 'none'")
    && refused("delete from audit_log") && refused("truncate audit_log"));
} catch (e) { results.push(`FAIL  the harness itself fell over: ${String(e.stderr ?? e.message).slice(0, 300)}`); }
finally { try { run(...asPg(`${BIN}/pg_ctl -D ${dir}/d stop -m fast`)); } catch { /* never started */ } }
console.log(results.join("\n"));
const bad = results.filter((r) => r.startsWith("FAIL")).length;
console.log(bad ? `\n${bad} failed` : "\nthe history holds");
process.exit(bad ? 1 : 0);

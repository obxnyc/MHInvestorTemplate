-- 085: the history of a work order cannot be removed or rewritten.
--
-- "Never delete the audit trail though so I can ultimately hold everyone
-- accountable" (the owner, 30 December 2026). 078 kept people from changing a
-- history line, and deleting the WORK ORDER still took its whole history with
-- it. So a work order cannot be deleted either: a mistake is cancelled, which
-- is itself in the history. The change log behind every table gets the same
-- rule message_record has had since 072.
--
-- By trigger, so it holds for the server, the SQL editor and a cascade alike.
-- Nothing in the app deletes any of these. Removes nothing. Safe to run twice.

create or replace function history_is_permanent() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_table_name = 'work_orders' then
    raise exception 'A work order cannot be deleted. Cancel it, and its history stays.';
  end if;
  raise exception 'The history cannot be changed or deleted.';
end $$;

create or replace trigger work_order_kept before delete on work_orders
  for each row execute function history_is_permanent();
create or replace trigger work_order_kept_whole before truncate on work_orders
  for each statement execute function history_is_permanent();

create or replace trigger work_order_events_permanent before update or delete on work_order_events
  for each row execute function history_is_permanent();
create or replace trigger work_order_events_no_truncate before truncate on work_order_events
  for each statement execute function history_is_permanent();

create or replace trigger audit_log_permanent before update or delete on audit_log
  for each row execute function history_is_permanent();
create or replace trigger audit_log_no_truncate before truncate on audit_log
  for each statement execute function history_is_permanent();

-- Who else was put on a work order, and taken off it, in the same log.
create or replace trigger audit_work_order_helpers after insert or update or delete on work_order_helpers
  for each row execute function log_change();

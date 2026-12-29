-- 082: more than one person on a work order.
--
-- The owner, 29 December 2026: "is there an option to send it to two people
-- in my company?" and "lets say Dana picks it up but he is going to have Jay
-- work on it. how can Jay view it after I send it to Dana?" The link that is
-- texted opens everything its holder has, under the holder's name, so passing
-- it on was the only way and the wrong one.
--
-- `work_orders.assigned_vendor` / `assigned_tech` stays the main person, the
-- one the next step is asked about. This table is everybody else on it.
--
-- Written by the server only. Read by the office, and by the member of staff
-- a row names. Safe to run twice.

create table if not exists work_order_helpers (
  id            uuid primary key default gen_random_uuid(),
  work_order_id uuid not null references work_orders(id) on delete cascade,
  contact_id    uuid references contacts(id) on delete cascade,
  staff_id      uuid references staff(id) on delete cascade,
  -- Not a foreign key: a second link to staff would make every unnamed
  -- embed of staff on this table ambiguous.
  added_by      uuid,
  added_at      timestamptz not null default now(),
  -- Null when nobody was texted from here.
  texted_at     timestamptz,
  constraint helper_is_one_person check (num_nonnulls(contact_id, staff_id) = 1)
);

create unique index if not exists work_order_helpers_contact on work_order_helpers (work_order_id, contact_id);
create unique index if not exists work_order_helpers_staff on work_order_helpers (work_order_id, staff_id);
create index if not exists work_order_helpers_who on work_order_helpers (contact_id);
create index if not exists work_order_helpers_whose on work_order_helpers (staff_id);

alter table work_order_helpers enable row level security;

/* Not "through work_orders", the way the history is: the policy below reads
   this table from work_orders, and the two would ask each other for ever. */
drop policy if exists office_or_the_helper on work_order_helpers;
create policy office_or_the_helper on work_order_helpers for select to authenticated
  using (staff_has_role('admin', 'office') or staff_id = (select auth.uid()));

drop policy if exists helper_reads_the_work_order on work_orders;
create policy helper_reads_the_work_order on work_orders for select to authenticated
  using (exists (select 1 from work_order_helpers h
                 where h.work_order_id = work_orders.id and h.staff_id = (select auth.uid())));

revoke all on work_order_helpers from anon, authenticated, service_role;
grant select on work_order_helpers to authenticated;
grant select, insert, update, delete on work_order_helpers to service_role;

-- When they last opened their link. "Texted" and "has seen it" are different
-- questions, and only the first had an answer.
alter table contacts add column if not exists jobs_seen_at timestamptz;

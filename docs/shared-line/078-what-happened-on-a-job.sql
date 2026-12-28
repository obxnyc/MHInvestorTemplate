-- 078: what happened on a job, in order.
--
-- A work order said where it had got to and never how. "Dispatched to David
-- and he went Sunday" was typed into the description of a SECOND ticket on
-- 28 December 2026, because there was nowhere on the first one to say it.
-- One person running every repair needs to open a job and read: who was sent,
-- when they were told, when they are coming, what the tenant has been told.
--
-- Written by the server only, never changed and never deleted: a history
-- somebody can tidy is not one. Read by whoever can read the job itself.
--
-- Safe to run twice.

create table if not exists work_order_events (
  id            uuid primary key default gen_random_uuid(),
  work_order_id uuid not null references work_orders(id) on delete cascade,
  at            timestamptz not null default now(),
  -- Null when a vendor did it from their own link; who_name says who.
  by_staff      uuid references staff(id) on delete set null,
  who_name      text,
  kind          text not null check (kind in (
    'assigned','unassigned','vendor_texted','vendor_told','scheduled','started',
    'parts','tenant_told','place','urgency','trade','note','done','cancelled',
    'reopened','wrapped')),
  -- 'wrapped' is the office saying the tenant needs no message.
  body          text not null default '' check (length(body) <= 2000)
);

create index if not exists work_order_events_job on work_order_events (work_order_id, at);

alter table work_order_events enable row level security;

-- Through work_orders, so whoever may read a job may read its history and
-- there is one rule rather than two that drift.
drop policy if exists reads_with_the_job on work_order_events;
create policy reads_with_the_job on work_order_events for select to authenticated
  using (exists (select 1 from work_orders w where w.id = work_order_id));

revoke all on work_order_events from anon, authenticated, service_role;
grant select on work_order_events to authenticated;
grant select, insert on work_order_events to service_role;

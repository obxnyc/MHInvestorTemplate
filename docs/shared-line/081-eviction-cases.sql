-- 081: eviction cases, from preparing the complaint to getting the home back.
--
-- One row per case. `facts` holds the answers the court forms ask for, so
-- every form at every step is filled from the same answers. The dates are
-- columns, because the list is sorted and chased by them.
--
-- Two rules are kept here rather than in the app, because the next route
-- written is the one that forgets them:
--   * a case cannot be filed without the owner's approval of that case;
--   * one tenant has one open case.
--
-- Read by admins only, the same as court_filings, so nobody working a
-- maintenance request learns the household is being evicted. Written by the
-- server only. The history can be added to and never changed.
--
-- Safe to run twice.

create table if not exists eviction_cases (
  id            uuid primary key default gen_random_uuid(),
  rm_tenant_id  int,
  contact_id    uuid references contacts(id) on delete set null,
  unit_id       uuid references units(id) on delete set null,
  property_id   uuid references properties(id) on delete set null,
  status        text not null default 'preparing' check (status in
                  ('preparing','filed','judgment','appeal','writ','possession','closed')),
  facts         jsonb not null default '{}'::jsonb,
  approved_by   uuid,
  approved_at   timestamptz,
  filed_on      date,
  envelope      text,
  -- Why the clerk sent the last filing back. Cleared when it is filed again.
  returned_why  text,
  case_number   text,
  court_at      timestamptz,
  court_place   text,
  -- The day the filed papers were given to the sheriff to serve.
  service_on    date,
  -- The sheriff's return. Posted on the door is enough for possession and not
  -- for money unless the tenant comes to court (G.S. 42-29, 7A-223(b1)).
  served_on     date,
  served_how    text check (served_how in ('person','posted')),
  judgment_on   date,
  money_cents   int,
  appeal_on     date,
  writ_on       date,
  lockout_at    timestamptz,
  possession_on date,
  closed_on     date,
  closed_why    text,
  created_by    uuid,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint eviction_needs_approval check
    (status in ('preparing','closed') or (approved_at is not null and approved_by is not null)),
  constraint eviction_filed_has_a_day check
    (status in ('preparing','closed') or filed_on is not null)
);

create unique index if not exists eviction_one_open_case
  on eviction_cases (rm_tenant_id) where status <> 'closed' and rm_tenant_id is not null;
create index if not exists eviction_by_contact on eviction_cases (contact_id);

create table if not exists eviction_events (
  id       uuid primary key default gen_random_uuid(),
  case_id  uuid not null references eviction_cases(id) on delete cascade,
  at       timestamptz not null default now(),
  by_staff uuid,
  who_name text,
  body     text not null check (length(body) between 1 and 2000)
);
create index if not exists eviction_events_case on eviction_events (case_id, at);

alter table eviction_cases enable row level security;
alter table eviction_events enable row level security;

drop policy if exists admin_reads_evictions on eviction_cases;
create policy admin_reads_evictions on eviction_cases for select to authenticated
  using ((select staff_has_role('admin')));

-- Through the case, so there is one rule and not two that drift.
drop policy if exists reads_with_the_case on eviction_events;
create policy reads_with_the_case on eviction_events for select to authenticated
  using (exists (select 1 from eviction_cases c where c.id = case_id));

revoke all on eviction_cases, eviction_events from anon, authenticated, service_role;
grant select on eviction_cases, eviction_events to authenticated;
grant select, insert, update on eviction_cases to service_role;
grant select, insert on eviction_events to service_role;

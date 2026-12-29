-- 083: reminders before a visit, and a visit the tenant can call off.
--
-- The owner, 29 December 2026: a text to the tenant and to everybody going,
-- forty-five minutes before; if the tenant cancels, everybody going is told;
-- if they need another time they ask for a five-hour window, and "Dana or we
-- need to confirm that window or nothing gets scheduled".
--
--   visit_requests  what a tenant was last asked about a work order's visit,
--                   and what they answered. One row per work order.
--   visit_texts     every automatic text, claimed before it is sent, so two
--                   overlapping wakes cannot send one twice.
--   the trigger     a visit that is scheduled, or a work order that is
--                   finished, settles whatever was being asked. In the
--                   database because half a dozen routes move a work order.
--   the schedule    wakes the app only when a visit is close.
--
-- Safe to run twice.

alter table work_orders add column if not exists visit_ends_at timestamptz;
alter table work_orders add column if not exists visit_reminders boolean not null default true;

create table if not exists visit_requests (
  work_order_id   uuid primary key references work_orders(id) on delete cascade,
  conversation_id uuid not null references conversations(id) on delete cascade,
  -- confirm  asked "1 to confirm, 2 to cancel"
  -- why      cancelled, asked why
  -- window   asked to choose a five-hour window
  -- proposed chose one; waiting for the person going, or the office
  -- gone     says there is nothing left to repair
  -- other    cancelled for some other reason, or cannot be texted
  -- settled  nothing outstanding
  step        text not null check (step in ('confirm','why','window','proposed','gone','other','settled')),
  asked_at    timestamptz not null default now(),
  -- The visit the question was about. An answer about one since moved is not
  -- an answer about the new one.
  visit_at    timestamptz,
  confirmed   boolean not null default false,
  -- The tenant's own page for choosing a window.
  token       text unique,
  want_from   timestamptz,
  want_to     timestamptz,
  declined    timestamptz[] not null default '{}'
);
create index if not exists visit_requests_thread on visit_requests (conversation_id);
alter table visit_requests enable row level security;

create table if not exists visit_texts (
  key           text primary key,
  work_order_id uuid not null references work_orders(id) on delete cascade,
  body          text not null,
  ok            boolean,
  at            timestamptz not null default now()
);
alter table visit_texts enable row level security;

do $$ begin
  if not exists (select 1 from pg_policies where tablename = 'visit_requests' and policyname = 'office_reads') then
    create policy office_reads on visit_requests for select to authenticated
      using (staff_has_role('admin', 'office'));
  end if;
end $$;
-- The token opens the tenant's page, so nobody signed in is handed it.
revoke all on visit_requests, visit_texts from anon, authenticated, service_role;
grant select (work_order_id, conversation_id, step, asked_at, visit_at, confirmed, want_from, want_to)
  on visit_requests to authenticated;
grant select, insert, update on visit_requests, visit_texts to service_role;

create or replace function work_order_visit_moved() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.scheduled_for is distinct from old.scheduled_for
     and new.visit_ends_at is not distinct from old.visit_ends_at then
    new.visit_ends_at := null;
  end if;
  if (new.scheduled_for is not null and new.scheduled_for is distinct from old.scheduled_for)
     or (new.status is distinct from old.status
         and new.status::text in ('done', 'cancelled', 'in_progress', 'needs_parts')) then
    update visit_requests set step = 'settled' where work_order_id = new.id and step <> 'settled';
  end if;
  return new;
end $$;
create or replace trigger work_order_visit_moved before update on work_orders
  for each row execute function work_order_visit_moved();

-- Five minutes apart, and it calls nobody unless a visit is under an hour off.
do $$ begin
  if to_regprocedure('cron.schedule(text,text,text)') is not null then
    perform cron.schedule('visit-reminders', '*/5 * * * *', $job$
      select net.http_get(
        url := 'https://app.larabeehomesllc.com/api/cron/visit-reminders',
        headers := jsonb_build_object('authorization',
          'Bearer ' || (select token from private.cron_tokens where name = 'clock-texts')),
        timeout_milliseconds := 55000)
      where exists (select 1 from public.work_orders
                    where scheduled_for between now() and now() + interval '50 minutes'
                      and visit_reminders and status::text not in ('done','cancelled','needs_parts'));
    $job$);
  end if;
end $$;

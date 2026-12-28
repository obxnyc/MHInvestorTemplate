-- 080 Payment plans, demands, opt-outs, and rent texts that stay off.
--
-- 069 made the tables for late rent. This adds what they could not say:
--
--   collection_plans  what a tenant agreed: one payment or several. The
--                     payments themselves are rows in collection_promises.
--   rent_demands      the 10-day demand, as a person gave it: the day, how,
--                     the exact words. The ten days count from this and from
--                     nothing else, so it cannot be edited afterwards.
--   text_optouts      who asked not to be texted, in their own words.
--   collection_settings.sending   off until the owner turns it on. While it
--                     is off no rent text leaves, reviewed or automatic.
--   payment_returns   payments the bank sent back, as Zego reported them, and
--                     whether Rent Manager says so too. The key is Zego's own
--                     transaction number, so one can never be entered twice.
--   collection_settings.returns_mode   'off' until the owner says otherwise:
--                     nothing here is written to Rent Manager while it is.
--   the area          'collections', so it can be hidden from a person (072).
--
-- The "Potential issue detected" warning is the `revoke`s, the constraint
-- that is widened, and the `drop policy if exists` before each create policy.
-- No data is removed. Safe to re-run.

alter table collection_accounts add column if not exists late_cents     integer not null default 0;
alter table collection_accounts add column if not exists upcoming_cents integer not null default 0;
-- The open charges as Rent Manager gave them: [{"due":"2026-12-01","cents":90000}]
alter table collection_accounts add column if not exists charges        jsonb not null default '[]'::jsonb;
-- Somebody in the office turned rent texts off for this one tenant.
alter table collection_accounts add column if not exists texts_off      boolean not null default false;

-- When the balance last came down to nothing, for the Paid list.
alter table collection_accounts add column if not exists paid_up_at     timestamptz;

create table if not exists collection_plans (
  id                uuid primary key default gen_random_uuid(),
  rm_tenant_id      integer not null references collection_accounts(rm_tenant_id) on delete cascade,
  made_at           timestamptz not null default now(),
  made_by           uuid references staff(id),
  balance_at_cents  integer not null,
  note              text,
  message_id        uuid references messages(id) on delete set null,
  -- Where it stood at the last reading, kept so a change can be told.
  state             text not null default 'on_track' check (state in ('on_track','behind','done')),
  ended_at          timestamptz,
  ended_by          uuid references staff(id)
);
-- One agreement at a time. A new one ends the old one.
create unique index if not exists one_plan_per_tenant on collection_plans (rm_tenant_id) where ended_at is null;
alter table collection_promises add column if not exists plan_id uuid references collection_plans(id) on delete cascade;
create index if not exists collection_promises_plan on collection_promises (plan_id);

create table if not exists rent_demands (
  id            uuid primary key default gen_random_uuid(),
  rm_tenant_id  integer not null references collection_accounts(rm_tenant_id) on delete restrict,
  served_on     date not null,
  method        text not null check (method in ('hand','posted','mail','text')),
  amount_cents  integer not null check (amount_cents > 0),
  body          text not null check (length(trim(body)) > 0),
  served_by     uuid references staff(id),
  recorded_at   timestamptz not null default now(),
  -- Recorded by mistake: it stays on file and stops counting.
  voided_at     timestamptz,
  voided_by     uuid references staff(id)
);
create index if not exists rent_demands_by on rent_demands (rm_tenant_id, served_on desc);

create or replace function rent_demands_fixed() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'a demand on file is not deleted';
  end if;
  if (new.id, new.rm_tenant_id, new.served_on, new.method, new.amount_cents, new.body, new.served_by, new.recorded_at)
     is distinct from
     (old.id, old.rm_tenant_id, old.served_on, old.method, old.amount_cents, old.body, old.served_by, old.recorded_at)
     or old.voided_at is not null then
    raise exception 'a demand on file is not changed';
  end if;
  return new;
end $$;
drop trigger if exists rent_demands_fixed on rent_demands;
create trigger rent_demands_fixed before update or delete on rent_demands
  for each row execute function rent_demands_fixed();

create table if not exists text_optouts (
  phone       text primary key check (phone ~ '^\+[1-9][0-9]{7,14}$'),
  -- 'all': they sent STOP. 'rent': they asked in words, or the office did.
  scope       text not null check (scope in ('all','rent')),
  words       text,
  message_id  uuid references messages(id) on delete set null,
  at          timestamptz not null default now(),
  by          uuid references staff(id)
);

-- Anybody who has already texted STOP and nothing since that undoes it.
insert into text_optouts (phone, scope, words, message_id, at)
select phone, 'all', words, id, created_at from (
  select distinct on (c.phone) c.phone, trim(m.body) as words, m.id, m.created_at
  from messages m
  join conversations v on v.id = m.conversation_id
  join contacts c on c.id = v.contact_id
  where m.direction = 'inbound' and c.phone ~ '^\+[1-9][0-9]{7,14}$'
    and upper(trim(both ' .!' from m.body)) in
      ('STOP','STOPALL','QUIT','END','REVOKE','OPT OUT','OPTOUT','CANCEL','UNSUBSCRIBE','START','UNSTOP')
  order by c.phone, m.created_at desc
) last
where upper(trim(both ' .!' from words)) not in ('START','UNSTOP')
on conflict (phone) do nothing;

alter table collection_settings add column if not exists sending     boolean not null default false;
alter table collection_settings add column if not exists wording     jsonb   not null default '{}'::jsonb;
alter table collection_settings add column if not exists sending_by  uuid references staff(id);
alter table collection_settings add column if not exists sending_at  timestamptz;
alter table collection_settings alter column enabled
  set default array['before_due','due_today','last_day','late','follow_up','promise_eve','promise_missed'];
-- The follow-up is new. Only while nothing has been switched on, so a re-run
-- never puts back one somebody turned off.
update collection_settings set enabled = array_append(enabled, 'follow_up')
 where not sending and updated_by is null and not ('follow_up' = any(enabled));

create table if not exists payment_returns (
  txn             text primary key check (length(trim(txn)) > 0),
  paid_on         date not null,
  resident        text not null,
  account         text not null default '',
  property        text,
  reason          text not null,
  code            text,
  cents           integer not null check (cents > 0),
  bank            text,
  reported_at     timestamptz not null default now(),
  -- The report came from Zego itself, or a person put it in. Anything else is
  -- shown and never acted on without a press.
  trusted         boolean not null default false,
  -- Who it is in Rent Manager. Null until known; a person picks when a name is
  -- shared. Not a foreign key: a report can name somebody not read yet.
  rm_tenant_id    integer,
  matched_by      uuid references staff(id),
  -- What Rent Manager said the last time it was asked.
  books           text not null default 'unchecked' check (books in ('unchecked','standing','reversed','unsure')),
  books_why       text,
  checked_at      timestamptz,
  rm_payment_id   integer,
  reversed_on     date,
  fee_cents       integer,
  -- Claimed BEFORE anything is sent to Rent Manager, and never cleared once an
  -- answer was in doubt: a second reversal is worse than none.
  entry_at        timestamptz,
  entry_by        uuid references staff(id),
  entry_done_at   timestamptz,
  entry_problem   text,
  -- Dealt with some other way, in somebody's words.
  settled_at      timestamptz,
  settled_by      uuid references staff(id),
  settled_how     text
);
create unique index if not exists one_return_per_payment on payment_returns (rm_payment_id) where rm_payment_id is not null;
create index if not exists payment_returns_tenant on payment_returns (rm_tenant_id);

create table if not exists return_reports (
  id        bigserial primary key,
  at        timestamptz not null default now(),
  source    text not null check (source in ('email','upload')),
  found     integer not null default 0,
  added     integer not null default 0,
  problems  text[] not null default '{}',
  by        uuid references staff(id)
);

alter table collection_settings add column if not exists returns_mode text not null default 'off'
  check (returns_mode in ('off','press','auto'));
alter table collection_settings add column if not exists nsf_fee_cents integer not null default 3500
  check (nsf_fee_cents between 0 and 3500);

do $$
declare t text;
begin
  if to_regproc('public.area_hidden(text)') is null and to_regprocedure('public.area_hidden(text)') is null then
    raise exception 'area_hidden() is missing -- apply 072-private-record-watch first';
  end if;
  foreach t in array array['collection_plans','rent_demands','text_optouts','payment_returns','return_reports'] loop
    execute format('alter table %I enable row level security', t);
    execute format('revoke all on %I from anon', t);
    execute format('revoke insert, update, delete, truncate on %I from authenticated', t);
    execute format('grant select on %I to authenticated', t);
    execute format('grant select, insert, update, delete on %I to service_role', t);
    execute format('drop policy if exists desk_reads_%s on %I', t, t);
    execute format($p$create policy desk_reads_%s on %I for select
                     using (staff_has_role('admin','office','viewer'))$p$, t, t);
  end loop;
  foreach t in array array['collection_accounts','collection_readings','collection_promises',
                           'collection_events','collection_texts','collection_settings','collection_pulls',
                           'collection_plans','rent_demands','payment_returns','return_reports'] loop
    execute format('drop policy if exists hidden_area on %I', t);
    execute format('create policy hidden_area on %I as restrictive for all using (not area_hidden(%L)) with check (not area_hidden(%L))',
                   t, 'collections', 'collections');
  end loop;
end $$;
grant usage, select on sequence return_reports_id_seq to service_role;
revoke delete, truncate on rent_demands from service_role;
revoke delete, truncate on payment_returns from service_role;

comment on table rent_demands is
  'The 10-day demand for rent as a person gave it. Not editable: the ten days count from it.';

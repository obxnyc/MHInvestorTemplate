-- 076: listing alerts. Saved searches on Crexi, LoopNet, Zillow, Realtor.com,
-- MobileHomeParkStore and the rest email one Gmail inbox; a Google Apps
-- Script in that inbox hands each new alert to /api/listings/inbound; the
-- app reads the listings out of it, checks them against the buy boxes
-- (074), keeps every one, and texts the matches.
--
-- Every alert email is recorded (`listing_emails`), read or not, with what
-- happened to it -- because "no listings came in today" and "the reader
-- broke this morning" look identical from the outside, and only a ledger
-- can tell them apart.
--
-- A listing is one per URL: the same park in Monday's and Tuesday's alert
-- is one row, first seen Monday. Nothing here deletes; a listing somebody
-- is not interested in is marked pass.

create table if not exists listing_emails (
  id             uuid primary key default gen_random_uuid(),
  message_id     text not null unique,     -- Gmail's id: a re-sent email is the same email
  from_addr      text,
  subject        text,
  received_at    timestamptz,
  status         text not null check (status in ('read','none','failed','refused')),
  detail         text,
  listings       int not null default 0,
  matched        int not null default 0,
  created_at     timestamptz not null default now()
);
create index if not exists listing_emails_when on listing_emails (created_at desc);

create table if not exists listings (
  id             uuid primary key default gen_random_uuid(),
  url            text not null unique,      -- canonical: no tracking parameters
  source         text not null,             -- crexi, loopnet, zillow, realtor, mhpstore, mhbay, other
  title          text,
  asset_class    text,                      -- buy_boxes.asset_class vocabulary
  price          numeric,
  units          int,                       -- lots, pads, units, homes
  acres          numeric,
  address        text,
  city           text,
  state          text,
  occupancy      numeric,
  summary        text,
  broker_name    text,
  broker_firm    text,
  matched_boxes  uuid[] not null default '{}',
  match_note     text,
  status         text not null default 'new' check (status in ('new','watching','pursuing','pass')),
  alerted_at     timestamptz,
  alert_detail   text,
  first_email    uuid references listing_emails(id),
  times_seen     int not null default 1,
  first_seen     timestamptz not null default now(),
  last_seen      timestamptz not null default now(),
  updated_by     uuid references staff(id)
);
create index if not exists listings_when on listings (first_seen desc);

-- Who is texted. Numbers, on the settings row the pitch already lives on.
alter table acquisition_settings add column if not exists alert_phones text[] not null default '{}';
alter table acquisition_settings add column if not exists alerts_on boolean not null default true;

alter table listing_emails enable row level security;
alter table listings       enable row level security;
revoke all on listing_emails, listings from anon;
grant select on listing_emails to authenticated;
grant select, update on listings to authenticated;
revoke insert, delete on listing_emails, listings from authenticated;  -- only the inbound route writes
drop policy if exists office_reads_listing_emails on listing_emails;
create policy office_reads_listing_emails on listing_emails for select using (staff_has_role('admin','office'));
drop policy if exists office_works_listings on listings;
create policy office_works_listings on listings for all
  using (staff_has_role('admin','office')) with check (staff_has_role('admin','office'));

-- The key the Gmail script presents. Generated here, never typed by anyone.
do $$
begin
  if not exists (select 1 from vault.secrets where name = 'listings_inbound_key') then
    perform vault.create_secret(
      replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
      'listings_inbound_key',
      'Presented by the Gmail Apps Script to /api/listings/inbound');
  end if;
end $$;

create or replace function public.listings_key_ok(k text)
returns boolean language sql security definer set search_path = '' as $$
  select exists (
    select 1 from vault.decrypted_secrets
    where name = 'listings_inbound_key' and decrypted_secret = k and length(k) >= 32
  );
$$;
revoke all on function public.listings_key_ok(text) from public, anon, authenticated;
grant execute on function public.listings_key_ok(text) to service_role;

-- The key itself, for the setup card that writes it into the script an
-- admin copies. Admins only; asked as themselves, so the check is theirs.
create or replace function public.listings_inbound_key()
returns text language plpgsql security definer set search_path = '' as $$
begin
  if not public.staff_has_role('admin') then
    raise exception 'admins only';
  end if;
  return (select decrypted_secret from vault.decrypted_secrets where name = 'listings_inbound_key');
end $$;
revoke all on function public.listings_inbound_key() from public, anon;
grant execute on function public.listings_inbound_key() to authenticated;

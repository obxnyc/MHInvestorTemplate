-- 077 — What we are trying to buy
--
-- The acquisitions tables have been in the schema with nothing reading or
-- writing them: 3,575 rows in `mhp_owners`, 6,267 in `mhp_parcels`, and
-- `mhp_leads`, `mhp_touches`, `brokers`, `broker_touches`, `broker_listings`
-- and `acquisition_settings` all empty. The sourcing was done and the working
-- end was never built. This file is the database half of building it.
--
-- Three things, and the first is a hole rather than a feature.
--
-- 1. `mhp_owners` HAS ROW LEVEL SECURITY TURNED OFF and `anon` holds
--    SELECT, INSERT, UPDATE, DELETE and TRUNCATE on it. The anon key is in
--    the browser bundle by definition, so every one of those 3,575 owner
--    records -- name, mailing address, what they own and what it is assessed
--    at -- is readable by anyone who opens the page source, and the table can
--    be emptied by anyone who does. Every other acquisitions table was given
--    RLS and an office policy; this one was missed. It is the table with the
--    data in it.
--
-- 2. `mhp_leads.owner_key` is the primary key of the lead and points at
--    `mhp_owners.key`, which has NO UNIQUE INDEX -- in fact `mhp_owners` has
--    no indexes at all. All 3,575 keys happen to be distinct today. Nothing
--    says they must be, and a duplicate key means one lead row standing for
--    two owners, with somebody's notes on the wrong one.
--
--    Deliberately NOT a foreign key. This table is bulk-loaded from county
--    records and will be reloaded; a foreign key would either refuse the
--    reload or, with `on delete cascade`, quietly take the stage, the phone
--    number and the notes somebody typed along with it. A lead whose owner
--    row has gone is a lead that still says what was agreed on the phone.
--
-- 3. The area. `staff.hidden_areas` (072) is on the person rather than the
--    role -- Alex and Natashia are both Office and only one of them sees the
--    distributions -- and what the company is trying to buy and for how much
--    belongs in that family. `acquisitions` joins the four that exist, with
--    the same restrictive policies, so the rows are not one direct database
--    call away either. Nobody has it hidden by default: `hidden_areas`
--    defaults to empty and who has what hidden is set on the People screen,
--    never here, so a re-run cannot put back something since shown.
--
-- Safe to re-run.

-- ---------------------------------------------------------------------------
-- 1. mhp_owners is not public data
-- ---------------------------------------------------------------------------
alter table mhp_owners enable row level security;

drop policy if exists office_reads_mhp_owners on mhp_owners;
create policy office_reads_mhp_owners on mhp_owners
  for select using (staff_has_role(variadic array['admin'::staff_role, 'office'::staff_role]));

-- `anon` has no business with this table at all. The revoke is what actually
-- shuts the door for a reader -- enabling RLS without a policy would too, but
-- a policy added later for one purpose should not hand the browser the lot.
revoke all on mhp_owners from anon;

-- Writes arrive through the service role (the loader) and nowhere else. RLS
-- with a select-only policy already refuses them; the grants are revoked as
-- well so that the day somebody adds a broader policy, the grant is not
-- sitting there waiting. `mhp_parcels` carries the same pointless write
-- grants behind an RLS that refuses them, so it gets the same treatment.
revoke insert, update, delete, truncate on mhp_owners from authenticated;
revoke insert, update, delete, truncate on mhp_parcels from authenticated;
grant select on mhp_owners to authenticated;

-- ---------------------------------------------------------------------------
-- 2. One row per owner key
-- ---------------------------------------------------------------------------
create unique index if not exists mhp_owners_key_once on mhp_owners (key);

-- The list is filtered by county and sorted by size. 3,575 rows is small
-- enough that a sequential scan costs nothing, so this is for the day the
-- loader brings in the rest of the state rather than for today.
create index if not exists mhp_owners_county on mhp_owners (counties);

-- ---------------------------------------------------------------------------
-- 3. The acquisitions area
-- ---------------------------------------------------------------------------
do $$
declare t text;
begin
  -- 072 made this. Said out loud, because the alternative is "function
  -- area_hidden does not exist" against a `create policy` and a guess about
  -- which migration is missing.
  if to_regproc('public.area_hidden(text)') is null then
    raise exception 'area_hidden() is missing -- apply 072-private-record-watch first';
  end if;

  foreach t in array array['mhp_owners', 'mhp_parcels', 'mhp_leads', 'mhp_touches',
                           'brokers', 'broker_touches', 'broker_listings',
                           'acquisition_settings'] loop
    if to_regclass('public.' || t) is null then continue; end if;
    execute format('drop policy if exists hidden_area on %I', t);
    execute format(
      'create policy hidden_area on %I as restrictive for all '
      || 'using (not area_hidden(%L)) with check (not area_hidden(%L))',
      t, 'acquisitions', 'acquisitions');
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- Ask whether it worked, rather than taking the absence of an error as an
-- answer. Running 038 taught that a grant to a role that does not exist is an
-- error and that a revoke can be a no-op; both are the sort of thing that
-- reads as applied and is not.
-- ---------------------------------------------------------------------------
do $$
declare n int;
begin
  if not (select relrowsecurity from pg_class
          where oid = 'public.mhp_owners'::regclass) then
    raise exception 'mhp_owners still has row level security turned off';
  end if;

  select count(*) into n from information_schema.role_table_grants
   where table_schema = 'public' and table_name = 'mhp_owners' and grantee = 'anon';
  if n > 0 then
    raise exception 'anon still holds % grants on mhp_owners', n;
  end if;

  select count(*) into n from information_schema.role_table_grants
   where table_schema = 'public' and table_name in ('mhp_owners', 'mhp_parcels')
     and grantee = 'authenticated'
     and privilege_type in ('INSERT', 'UPDATE', 'DELETE', 'TRUNCATE');
  if n > 0 then
    raise exception 'authenticated can still write the county tables (% grants)', n;
  end if;

  select count(*) into n from pg_policies
   where schemaname = 'public' and tablename = 'mhp_owners'
     and policyname = 'office_reads_mhp_owners';
  if n <> 1 then
    raise exception 'mhp_owners has no office read policy';
  end if;

  select count(*) into n from pg_policies
   where schemaname = 'public' and policyname = 'hidden_area'
     and tablename in ('mhp_owners', 'mhp_parcels', 'mhp_leads', 'mhp_touches',
                       'brokers', 'broker_touches', 'broker_listings',
                       'acquisition_settings');
  if n <> 8 then
    raise exception 'the acquisitions area covers % of 8 tables', n;
  end if;

  if not exists (select 1 from pg_indexes where schemaname = 'public'
                  and tablename = 'mhp_owners' and indexname = 'mhp_owners_key_once') then
    raise exception 'mhp_owners.key is still not unique';
  end if;
end $$;

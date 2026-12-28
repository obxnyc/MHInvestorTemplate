-- 077 — What we are trying to buy
--
-- The acquisitions tables were in the schema with nothing reading or writing
-- them until /buying. This is the database half of that screen: who may see
-- the county list, and the leads worked off it.
--
-- REWRITTEN 28 December 2026, before it was ever applied. The first version
-- said `mhp_owners` was a table with row level security turned off, readable
-- by anyone holding the public key. It is a VIEW, and it was never readable
-- that way:
--
--   * 070 made it `security_invoker = true`, so it reads `mhp_parcels` with
--     the rights of whoever is asking, not of whoever made it.
--   * 069 took every right on `mhp_parcels` away from `anon` and gave the
--     table an office-only policy.
--
-- Asked of the live database as `anon`: "permission denied for table
-- mhp_parcels". As a signed-in person who is not staff: no rows. A view has
-- no row level security of its own to turn on, which is what "off" meant, and
-- the first version would have failed on its first statement.
--
-- What IS wrong is smaller. Supabase's default privileges hand every new
-- object in `public` to `anon`, and nobody took them back off the view. Today
-- they open nothing. The day somebody re-creates the view and forgets
-- `security_invoker`, they open all of it. So:
--
-- 1. The public key loses every right on the view, and the signed-in role
--    keeps SELECT and nothing else, on the view and on the parcels under it.
--    The screen reads both with the service role, which is not touched.
--
-- 2. The area. `staff.hidden_areas` (072) is on the person rather than the
--    role, and what the company is trying to buy belongs in that family. The
--    policy goes on `mhp_parcels` and the view follows it, because the view
--    asks as the reader. Nobody has it hidden by default, and who has what
--    hidden is set on the People screen, never here, so a re-run cannot put
--    back something since shown.
--
-- No unique index on the owner key, which the first version wanted: a view
-- cannot carry one, and does not need one. The key is a hash of exactly the
-- three things the view groups by, so it is one row per key already.
--
-- `mhp_leads.owner_key` is still deliberately not a foreign key. It could not
-- point at a view, and a lead whose owner has gone from the county's records
-- is a lead that still says what was agreed on the phone.
--
-- Changes no rows. Safe to re-run.

-- ---------------------------------------------------------------------------
-- 1. Only what each role needs
-- ---------------------------------------------------------------------------
-- Said again rather than assumed: this is the one setting that keeps the list
-- behind the policy on the table underneath.
alter view mhp_owners set (security_invoker = true);

revoke all on mhp_owners, mhp_parcels from anon;
revoke all on mhp_owners, mhp_parcels from authenticated;
grant select on mhp_owners, mhp_parcels to authenticated;

-- ---------------------------------------------------------------------------
-- 2. The acquisitions area
-- ---------------------------------------------------------------------------
do $$
declare t text;
begin
  -- 072 made this. Said out loud, because the alternative is "function
  -- area_hidden does not exist" against a `create policy` and a guess about
  -- which migration is missing.
  if to_regprocedure('public.area_hidden(text)') is null then
    raise exception 'area_hidden() is missing -- apply 072-private-record-watch first';
  end if;

  -- Not `mhp_owners`: a policy cannot be put on a view.
  -- `(select ...)` so it is asked once per query rather than once per row,
  -- which on 6,267 parcels is the difference that matters.
  foreach t in array array['mhp_parcels', 'mhp_leads', 'mhp_touches',
                           'brokers', 'broker_touches', 'broker_listings',
                           'acquisition_settings'] loop
    execute format('drop policy if exists hidden_area on %I', t);
    execute format(
      'create policy hidden_area on %I as restrictive for all '
      || 'using ((select not area_hidden(%L))) with check ((select not area_hidden(%L)))',
      t, 'acquisitions', 'acquisitions');
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- Ask whether it worked, rather than taking the absence of an error as an
-- answer.
-- ---------------------------------------------------------------------------
do $$
declare n int; o text; p text;
begin
  if not exists (select 1 from pg_class where oid = 'public.mhp_owners'::regclass
                  and 'security_invoker=true' = any(reloptions)) then
    raise exception 'mhp_owners does not run with the rights of whoever is asking';
  end if;

  if not (select relrowsecurity from pg_class
          where oid = 'public.mhp_parcels'::regclass) then
    raise exception 'mhp_parcels has row level security turned off';
  end if;

  -- The effective right, which counts one inherited from PUBLIC as well as
  -- one granted by name.
  foreach o in array array['public.mhp_owners', 'public.mhp_parcels'] loop
    foreach p in array array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE'] loop
      if has_table_privilege('anon', o, p) then
        raise exception 'anon still holds % on %', p, o;
      end if;
      if p <> 'SELECT' and has_table_privilege('authenticated', o, p) then
        raise exception 'authenticated still holds % on %', p, o;
      end if;
    end loop;
    if not has_table_privilege('service_role', o, 'SELECT') then
      raise exception 'the app can no longer read %', o;
    end if;
  end loop;

  select count(*) into n from pg_policies
   where schemaname = 'public' and policyname = 'hidden_area'
     and permissive = 'RESTRICTIVE'
     and tablename in ('mhp_parcels', 'mhp_leads', 'mhp_touches', 'brokers',
                       'broker_touches', 'broker_listings', 'acquisition_settings');
  if n <> 7 then
    raise exception 'the acquisitions area covers % of 7 tables', n;
  end if;
end $$;

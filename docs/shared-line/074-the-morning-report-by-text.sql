-- 074: the morning report by text as well as email.
--
-- The owner asked for it texted to him (28 November 2026). A short version
-- of the same report goes, after the email, to every recipient with a
-- phone number on file here. A person with a phone and no wish for email
-- is not a case yet, so email stays required.
--
-- Safe to run twice.

alter table public.report_recipients
  add column if not exists phone text
    check (phone is null or phone ~ '^\+[1-9][0-9]{7,14}$');

comment on column public.report_recipients.phone is
  'E.164. When set, the morning report is also texted here.';

-- Cade's own number, the one his calls already ring.
update public.report_recipients
   set phone = (select forward_to from public.staff
                 where full_name = 'Cade Larabee' and forward_to ~ '^\+[1-9][0-9]{7,14}$'
                 limit 1)
 where report = 'delinquency'
   and email = 'cade@larabeehomesllc.com'
   and phone is null;

-- 076: the crews a project can be given, as a list the office picks from.
--
-- Jose's, Dana's and Hennie's crews to start with. A name typed under
-- "Other" on the new-project form is added here, so it is in the list the
-- next time. On the settings row rather than in code, so adding a crew is
-- never a deployment.
--
-- Safe to re-run.

alter table project_settings
  add column if not exists crews text[] not null
  default array['Jose''s crew', 'Dana''s crew', 'Hennie''s crew'];

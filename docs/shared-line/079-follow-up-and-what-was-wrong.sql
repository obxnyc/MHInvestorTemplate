-- 079: a day to follow up on a job, and what turned out to be wrong.
--
-- A repair arranged by phone can go quiet. The owner, 28 December 2026: "have
-- an open note to follow up with him if i dont hear anything about this being
-- completed". On that day the job comes back to the office's list. It is a
-- reminder to a person and texts nobody.
--
-- `finding` is what the person who went said the trouble was. It is not known
-- while the job is out, so nothing asks for it until the job is finished, and
-- it is what makes the next fault at the same home quicker to read.
--
-- Two empty columns: nothing already on file changes. Safe to run twice.

alter table work_orders add column if not exists follow_up_at timestamptz;
alter table work_orders add column if not exists finding text;

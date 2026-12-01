-- 075: projects -- planned work on a home, with checklists, photos, voice
-- notes and measurements.
--
-- A work order is one fix a tenant reported. A project is planned work with a
-- budget: a turn, a rehab, a new home set up, a big replacement. It belongs to
-- a property and, usually, one home on it.
--
-- The checklist is copied from a template in the code (lib/project-templates.ts)
-- when the project is made, so changing a template later never rewrites a
-- checklist somebody has already ticked half of.
--
-- Everybody who works here reads projects, crew included, and anybody
-- working may tick items, add photos, voice notes and measurements. Making a
-- project, changing its budget or stage, and approving scope are the desk's.
-- Nothing is deleted by the app: a mistake is skipped with a reason.
--
-- Safe to re-run.

do $$ begin
  create type project_type as enum ('new_construction', 'rehab', 'maintenance');
exception when duplicate_object then null; end $$;

do $$ begin
  create type project_stage as enum ('pre', 'approved', 'in_progress', 'closeout', 'closed');
exception when duplicate_object then null; end $$;

create sequence if not exists project_number;

create table if not exists projects (
  id            uuid primary key default gen_random_uuid(),
  -- LH-2026-014: the reference on a supplier quote and the PO at the register.
  code          text not null unique
                default 'LH-' || to_char(now(), 'YYYY') || '-' || lpad(nextval('project_number')::text, 3, '0'),
  property_id   uuid not null references properties(id) on delete restrict,
  unit_id       uuid references units(id) on delete set null,
  type          project_type not null,
  template      text not null,
  title         text not null check (length(trim(title)) > 0),
  stage         project_stage not null default 'pre',
  crew          text,
  budget_cents  integer check (budget_cents is null or budget_cents >= 0),
  -- Where the key is. "In the mailbox" most of the time.
  key_location  text,
  key_confirmed_by uuid references staff(id) on delete set null,
  key_confirmed_at timestamptz,
  approved_by   uuid references staff(id) on delete set null,
  approved_at   timestamptz,
  closed_at     timestamptz,
  created_by    uuid references staff(id) on delete set null,
  created_at    timestamptz not null default now()
);
create index if not exists projects_property on projects (property_id);
create index if not exists projects_open on projects (stage) where stage <> 'closed';

create table if not exists project_items (
  id           uuid primary key default gen_random_uuid(),
  project_id   uuid not null references projects(id) on delete cascade,
  phase        text not null check (phase in ('pre', 'during', 'post')),
  sort         integer not null default 0,
  key          text,
  label_en     text not null,
  label_es     text not null,
  help_en      text,
  help_es      text,
  needs_photo  boolean not null default false,
  done_at      timestamptz,
  done_by      uuid references staff(id) on delete set null,
  -- "I can't do this step": the reason goes to the office instead of the item
  -- quietly staying undone. An empty reason is not a reason.
  skipped_reason text check (skipped_reason is null or length(trim(skipped_reason)) >= 3),
  note         text,
  created_at   timestamptz not null default now()
);
create index if not exists project_items_project on project_items (project_id, phase, sort);

create table if not exists project_media (
  id          uuid primary key default gen_random_uuid(),
  project_id  uuid not null references projects(id) on delete cascade,
  item_id     uuid references project_items(id) on delete set null,
  room        text,
  stage       text not null check (stage in ('before', 'during', 'after')),
  kind        text not null check (kind in ('photo', 'video')),
  path        text not null unique,
  bytes       bigint,
  lat         double precision,
  lng         double precision,
  taken_by    uuid references staff(id) on delete set null,
  taken_at    timestamptz not null default now()
);
create index if not exists project_media_project on project_media (project_id, taken_at);

create table if not exists project_notes (
  id          uuid primary key default gen_random_uuid(),
  project_id  uuid not null references projects(id) on delete cascade,
  item_id     uuid references project_items(id) on delete set null,
  room        text,
  kind        text not null check (kind in ('voice', 'text')),
  audio_path  text,
  -- What was said, as said. The English is a reading of it, never a
  -- replacement (lib/translate.ts).
  transcript  text,
  lang        text,
  english     text,
  -- What the app thinks it means for the scope. A suggestion only: nothing
  -- reaches the scope until somebody at the desk presses Add to scope.
  suggestion  jsonb,
  author      uuid references staff(id) on delete set null,
  created_at  timestamptz not null default now(),
  ack_by      uuid references staff(id) on delete set null,
  ack_at      timestamptz,
  outcome     text check (outcome is null or outcome in ('scope', 'note')),
  check (kind = 'text' or audio_path is not null)
);
create index if not exists project_notes_waiting on project_notes (created_at) where ack_at is null;

create table if not exists project_scope (
  id          uuid primary key default gen_random_uuid(),
  project_id  uuid not null references projects(id) on delete cascade,
  trade       text,
  description text not null check (length(trim(description)) > 0),
  qty         numeric,
  unit        text,
  from_note   uuid references project_notes(id) on delete set null,
  created_by  uuid references staff(id) on delete set null,
  created_at  timestamptz not null default now()
);
create index if not exists project_scope_project on project_scope (project_id);

-- Measurements, in inches: the unit everybody holding the tape reads.
create table if not exists project_rooms (
  id          uuid primary key default gen_random_uuid(),
  project_id  uuid not null references projects(id) on delete cascade,
  name        text not null check (length(trim(name)) > 0),
  sort        integer not null default 0,
  length_in   numeric check (length_in is null or length_in > 0),
  width_in    numeric check (width_in is null or width_in > 0),
  height_in   numeric check (height_in is null or height_in > 0),
  openings    jsonb not null default '[]',
  notes       text,
  updated_by  uuid references staff(id) on delete set null,
  updated_at  timestamptz not null default now(),
  unique (project_id, name)
);

-- One row. The number the Call office button rings.
create table if not exists project_settings (
  id           boolean primary key default true check (id),
  office_phone text
);
insert into project_settings (id) values (true) on conflict do nothing;

-- Who may approve budgets and scope. A tick on the person, so adding
-- somebody later is a click, not a deployment.
alter table staff add column if not exists approves_projects boolean not null default false;

-- ---------------------------------------------------------------- access
alter table projects         enable row level security;
alter table project_items    enable row level security;
alter table project_media    enable row level security;
alter table project_notes    enable row level security;
alter table project_scope    enable row level security;
alter table project_rooms    enable row level security;
alter table project_settings enable row level security;

revoke all on projects, project_items, project_media, project_notes,
              project_scope, project_rooms, project_settings from anon;
revoke delete on projects, project_items, project_media, project_notes,
                 project_scope, project_rooms, project_settings from authenticated;
grant select, insert, update on projects, project_items, project_media,
                                project_notes, project_scope, project_rooms to authenticated;
grant select, update on project_settings to authenticated;
grant usage on sequence project_number to authenticated;

drop policy if exists staff_read_projects on projects;
create policy staff_read_projects on projects for select using (is_active_staff());
drop policy if exists desk_writes_projects on projects;
create policy desk_writes_projects on projects for insert
  with check (staff_has_role('admin', 'office'));
drop policy if exists desk_changes_projects on projects;
create policy desk_changes_projects on projects for update
  using (staff_has_role('admin', 'office')) with check (staff_has_role('admin', 'office'));

do $$
declare t text;
begin
  foreach t in array array['project_items', 'project_media', 'project_notes', 'project_rooms'] loop
    execute format('drop policy if exists staff_read on %I', t);
    execute format('create policy staff_read on %I for select using (is_active_staff())', t);
    execute format('drop policy if exists staff_add on %I', t);
    execute format('create policy staff_add on %I for insert with check (is_active_staff())', t);
    execute format('drop policy if exists staff_change on %I', t);
    execute format('create policy staff_change on %I for update using (is_active_staff()) with check (is_active_staff())', t);
  end loop;
end $$;

drop policy if exists staff_read on project_scope;
create policy staff_read on project_scope for select using (is_active_staff());
drop policy if exists desk_writes_scope on project_scope;
create policy desk_writes_scope on project_scope for insert
  with check (staff_has_role('admin', 'office'));
drop policy if exists desk_changes_scope on project_scope;
create policy desk_changes_scope on project_scope for update
  using (staff_has_role('admin', 'office')) with check (staff_has_role('admin', 'office'));

drop policy if exists staff_read on project_settings;
create policy staff_read on project_settings for select using (is_active_staff());
drop policy if exists desk_changes on project_settings;
create policy desk_changes on project_settings for update
  using (staff_has_role('admin', 'office')) with check (staff_has_role('admin', 'office'));

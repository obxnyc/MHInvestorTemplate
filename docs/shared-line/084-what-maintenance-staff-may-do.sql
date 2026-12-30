-- 084: what maintenance staff may do: scope projects, and not see invoices.
--
-- INVOICES are read and entered by the office.
--
-- 029 let every signed-in person read them. An employee signing in as
-- Maintenance is not to see anything about invoices (the owner, 29 and
-- 30 December 2026), and a page that hides them is not enough: the browser
-- can ask the database directly. A vendor's own upload is not affected, it
-- comes through the server.

drop policy if exists staff_reads_invoices on vendor_invoices;
create policy staff_reads_invoices on vendor_invoices
  for select using (staff_has_role('admin', 'office', 'viewer'));

drop policy if exists staff_adds_invoices on vendor_invoices;
create policy staff_adds_invoices on vendor_invoices
  for insert with check (staff_has_role('admin', 'office'));

drop policy if exists staff_reads_invoice_files on storage.objects;
create policy staff_reads_invoice_files on storage.objects
for select to authenticated
using (
  bucket_id = 'attachments'
  and (storage.foldername(name))[1] = 'invoices'
  and staff_has_role('admin', 'office', 'viewer')
);

-- PROJECTS. Maintenance staff start projects and write their scope of work
-- (the owner, 30 December 2026). Changing a project -- its stage, its budget,
-- its approval -- stays with the office, so desk_changes_projects is as it was.
drop policy if exists desk_writes_projects on projects;
create policy desk_writes_projects on projects for insert
  with check (staff_has_role('admin', 'office', 'tech')
              and (staff_has_role('admin', 'office')
                   or (budget_cents is null and approved_by is null and stage = 'pre')));

drop policy if exists desk_writes_scope on project_scope;
create policy desk_writes_scope on project_scope for insert
  with check (staff_has_role('admin', 'office', 'tech'));

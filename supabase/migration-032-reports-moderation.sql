-- migration-032: make player reports reviewable, and reportable beyond listings
--
-- Before this, reports could only point at a listing, had no status, and no
-- admin screen read them: the listing page told reporters "our team will
-- review this", but nothing surfaced the rows. This adds:
--   * status ('open' -> 'actioned' | 'dismissed') + resolved_at, for the
--     admin dashboard's Reports tab (admin-reports.js)
--   * builder_profile_id and registry_entry_id targets, so builder bios and
--     registry entries (free text + photos, no pre-review) can be reported
--   * reasons 'personal_info' and 'inappropriate_content'
--   * a check that each report has exactly one target
--
-- Run once against the live database (Neon SQL editor). Safe to re-run.
--
-- PostgREST embedding note: this adds reports -> profiles and
-- reports -> build_registry foreign keys. reports had no FK to either before,
-- so no existing embed becomes ambiguous; admin-reports.js fetches targets
-- with separate queries rather than embeds anyway.

alter table reports alter column listing_id drop not null;

alter table reports
  add column if not exists builder_profile_id uuid references profiles(id) on delete cascade,
  add column if not exists registry_entry_id uuid references build_registry(id) on delete cascade,
  add column if not exists status text not null default 'open',
  add column if not exists resolved_at timestamptz;

-- The original reason check was declared inline, so its name is generated.
-- Drop whichever check mentions reason, then add the widened one by name.
do $$
declare c record;
begin
  for c in
    select conname from pg_constraint
    where conrelid = 'reports'::regclass and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%reason%'
  loop
    execute format('alter table reports drop constraint %I', c.conname);
  end loop;
end $$;

alter table reports add constraint reports_reason_check check (reason in (
  'crosstrading', 'proxy_trading', 'misrepresented_clone', 'scam_or_no_show',
  'personal_info', 'inappropriate_content', 'other'
));

alter table reports drop constraint if exists reports_status_check;
alter table reports add constraint reports_status_check
  check (status in ('open', 'actioned', 'dismissed'));

alter table reports drop constraint if exists reports_one_target;
alter table reports add constraint reports_one_target
  check (num_nonnulls(listing_id, builder_profile_id, registry_entry_id) = 1);

create index if not exists reports_open_idx on reports (created_at desc) where status = 'open';

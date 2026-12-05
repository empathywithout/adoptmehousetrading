-- migration-033: 13+ accounts (COPPA)
--
-- Sign-up now asks for birth month and year and refuses under 13 without
-- storing anything. These columns record only the outcome, never the date:
--   age_checked_at  set when a 13+ answer was given (sign-up, or the one-time
--                   question for older accounts via profile-age-check.js);
--                   null = not asked yet, and content endpoints refuse until
--                   it's answered (ageCheckResponse in _lib/supabase.js)
--   closed_at       set when an existing account answered under 13; login
--   closed_reason   and requireProfile then refuse it (closeProfile)
--
-- Run once against the live database (Neon SQL editor). Safe to re-run.

alter table profiles
  add column if not exists age_checked_at timestamptz,
  add column if not exists closed_at timestamptz,
  add column if not exists closed_reason text;

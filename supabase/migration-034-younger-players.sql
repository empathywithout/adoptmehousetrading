-- migration-034: younger players (under 13) keep an account in restricted mode
--
-- Replaces closing under-13 accounts (migration-033's closed_at path). An
-- under-13 answer at sign-up or on the one-time question now sets
-- younger_player = true. Those accounts can list, offer items and use the
-- preset trade chat, but can't type text other players see. See
-- netlify/functions/_lib/younger.js.
--
-- No account had been closed for being under 13 when this ran, so nothing
-- needs reopening.
--
-- Run once against the live database (Neon SQL editor). Safe to re-run.

alter table profiles
  add column if not exists younger_player boolean not null default false;

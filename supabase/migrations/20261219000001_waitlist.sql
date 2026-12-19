-- ════════════════════════════════════════════════════════════════════
-- Foundry · Waiting list
--
-- People who want to hear when Foundry opens to everyone. A row is a
-- name, an Imperial email and the exact consent sentence they ticked;
-- at launch the team emails the list once and each person signs up
-- for themselves. Nothing here creates an account.
--
-- Who can do what:
--   * Nobody writes this table directly. The public form's server
--     action verifies the captcha and the rate limit, then calls
--     waitlist_join() with the service role. That function is the only
--     way in, and only service_role may execute it, so the anon key
--     cannot skip the captcha by talking to PostgREST.
--   * Admins read it (the admin panel's count, list and CSV export).
--     Members and visitors cannot read a single row.
--
-- The email rule is public.is_imperial_email (20260529000001), the same
-- one that gates student accounts, so the list can only hold addresses
-- that could later sign up as students.
-- ════════════════════════════════════════════════════════════════════

create table public.waitlist (
  id          bigint      generated always as identity primary key,
  first_name  text        not null,
  surname     text        not null,
  email       text        not null,
  -- The sentence the person agreed to, verbatim, so the record of
  -- consent says what they were told and not just that they ticked.
  consent     text        not null,
  created_at  timestamptz not null default now(),

  constraint waitlist_first_name_check check (
    char_length(first_name) between 1 and 80
    and first_name = btrim(first_name)
    and first_name !~ '[[:cntrl:]]'
  ),
  constraint waitlist_surname_check check (
    char_length(surname) between 1 and 80
    and surname = btrim(surname)
    and surname !~ '[[:cntrl:]]'
  ),
  -- Stored trimmed and lower-cased, so the unique index below is the
  -- whole duplicate rule.
  constraint waitlist_email_check check (
    char_length(email) <= 254
    and email = lower(btrim(email))
    and email ~ '^[^@[:space:]]+@[^@[:space:]]+$'
    and public.is_imperial_email(email)
  ),
  constraint waitlist_consent_check check (char_length(consent) between 1 and 500)
);

create unique index waitlist_email_key on public.waitlist (email);
-- The admin list reads newest first.
create index waitlist_created_at_idx on public.waitlist (created_at desc);

alter table public.waitlist enable row level security;

-- Supabase's default privileges hand anon and authenticated full table
-- grants; RLS alone would stop them, but nothing here needs more than an
-- admin's read, so take the rest away as well.
revoke all on table public.waitlist from anon, authenticated;
grant select on table public.waitlist to authenticated;

create policy waitlist_select_admin
  on public.waitlist for select
  to authenticated
  using ((select public.is_admin()));

-- ─── Joining ───────────────────────────────────────────────────────
-- Adds the person if they are new and returns their place in the list
-- (1 for the first to join). Joining twice changes nothing and returns
-- the place they already had, so the form answers a repeat exactly as it
-- answered the first time. The response is the same shape either way.
--
-- SECURITY INVOKER: its only caller is service_role, which already owns
-- every privilege it needs. The table's checks do the validating; a bad
-- value raises and the caller shows a generic error.
create or replace function public.waitlist_join(
  p_first_name text,
  p_surname    text,
  p_email      text,
  p_consent    text
)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_email text := lower(btrim(p_email));
  v_id    bigint;
begin
  insert into public.waitlist (first_name, surname, email, consent)
  values (btrim(p_first_name), btrim(p_surname), v_email, p_consent)
  on conflict (email) do nothing
  returning id into v_id;

  if v_id is null then
    select w.id into v_id from public.waitlist w where w.email = v_email;
  end if;

  -- Identity values can skip (a conflicting insert still spends one), so
  -- the place is a count, not the id.
  return (select count(*) from public.waitlist w where w.id <= v_id)::integer;
end;
$$;

revoke all on function public.waitlist_join(text, text, text, text) from public, anon, authenticated;
grant execute on function public.waitlist_join(text, text, text, text) to service_role;

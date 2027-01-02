-- ════════════════════════════════════════════════════════════════════
-- Foundry · Students can graduate this year
--
-- 20260603000001 made students pick next year or later. On 1 January that
-- shut out everyone finishing that summer: they could not save their
-- profile, or sign up, without choosing a wrong year. The rule is now this
-- year or later, which confirm_my_graduation already accepted.
--
-- Both functions are their latest definitions with only the two lines of
-- that check changed: submit_onboarding from 20261026000019, update_profile
-- from 20261011000007. Same signatures, so grants carry over.
--
-- Client mirror: frontend/src/lib/gradYears.ts.
-- ════════════════════════════════════════════════════════════════════

create or replace function public.submit_onboarding(
  p_course text, p_grad_year integer, p_linkedin_url text, p_github_url text, p_portfolio_url text
)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_caller       uuid := auth.uid();
  v_role         user_role;
  v_status       user_status;
  v_new_status   user_status;
  v_current_year int := extract(year from now())::int;
  v_course       text;
  v_linkedin     text;
  v_github       text;
  v_portfolio    text;
  v_needs_year   boolean;
  v_banned       boolean;
begin
  if v_caller is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  select role, status into v_role, v_status
    from public.profiles where id = v_caller;
  if not found then
    raise exception 'Profile not found' using errcode = 'P0002';
  end if;
  if v_status <> 'pending_onboarding' then
    raise exception 'Onboarding already submitted' using errcode = '22023';
  end if;
  if v_role = 'student' and not public.is_imperial_email(
       (select email from auth.users where id = v_caller)) then
    raise exception 'Student accounts must use an @imperial.ac.uk or @ic.ac.uk email address.'
      using errcode = '42501';
  end if;
  v_course    := nullif(trim(coalesce(p_course,        '')), '');
  v_linkedin  := nullif(trim(coalesce(p_linkedin_url,  '')), '');
  v_github    := nullif(trim(coalesce(p_github_url,    '')), '');
  v_portfolio := nullif(trim(coalesce(p_portfolio_url, '')), '');
  if v_course is null then
    raise exception 'Course is required';
  end if;
  v_needs_year := v_role in ('student', 'recent_grad', 'alum');
  if v_needs_year and p_grad_year is null then
    raise exception 'Graduation year is required';
  end if;
  if v_role = 'student' and p_grad_year < v_current_year then
    raise exception 'Students must set an expected graduation year of % or later', v_current_year
      using errcode = '22023';
  end if;
  if v_role in ('recent_grad', 'alum') and p_grad_year > v_current_year then
    raise exception 'Graduation year cannot be in the future once you have graduated'
      using errcode = '22023';
  end if;
  if v_role <> 'student' and v_linkedin is null then
    raise exception 'A LinkedIn URL is required for accounts without an Imperial email address';
  end if;
  -- An address whose previous account was banned does not get the instant approval: it waits in
  -- the same review queue as everyone else who is not auto-approved.
  select exists (
    select 1 from public.banned_email_hashes b
     where b.email_hash = public.email_ban_hash((select email from auth.users where id = v_caller))
  ) into v_banned;
  v_new_status := case
    when v_role = 'student' and not v_banned then 'approved'::user_status
    else 'pending_review'::user_status
  end;
  perform set_config('foundry.onboarding_submission', 'true', true);
  update public.profiles
     set course        = v_course,
         grad_year     = case when v_needs_year then p_grad_year else null end,
         linkedin_url  = v_linkedin,
         github_url    = v_github,
         portfolio_url = v_portfolio,
         status        = v_new_status
   where id = v_caller;
  perform set_config('foundry.onboarding_submission', 'false', true);
end;
$function$;

create or replace function public.update_profile(
  p_first_name         text,
  p_surname            text,
  p_course             text,
  p_grad_year          int,
  p_linkedin_url       text,
  p_github_url         text,
  p_portfolio_url      text,
  p_preferred_name     text default null,
  p_bio_focus          text default null,
  p_bio_hobbies        text default null,
  p_current_focus      text default null,
  p_venture_stage      text default null,
  p_venture_name       text default null,
  p_venture_url        text default null,
  p_venture_one_liner  text default null,
  p_recruiting_status  text default null,
  p_intent_urgency     text default null,
  p_availability_hours text default null,
  p_skill_ids          smallint[] default '{}',
  p_core_skill_ids     smallint[] default '{}',
  p_sector_ids         smallint[] default '{}',
  p_academic_interests text[] default '{}',
  p_hobbies            text[] default '{}',
  p_intents            text[] default '{}',
  p_expected_version bigint default null
) returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  v_edit_version bigint;
  v_caller       uuid := auth.uid();
  v_role         user_role;
  v_status       user_status;
  v_current_year int := extract(year from now())::int;
  v_first        text;
  v_last         text;
  v_course       text;
  v_linkedin     text;
  v_github       text;
  v_portfolio    text;
  v_needs_year   boolean;
begin
  if v_caller is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  select role, status, edit_version into v_role, v_status, v_edit_version from public.profiles where id = v_caller for update;
  if not found then
    raise exception 'Profile not found' using errcode = 'P0002';
  end if;
  if v_status <> 'approved' then
    raise exception 'Your membership must be approved before you can edit your profile'
      using errcode = '42501';
  end if;

  if p_expected_version is null or p_expected_version <> v_edit_version then
    raise exception 'This changed in another tab — reload before saving.' using errcode = 'PT409';
  end if;

  v_first     := nullif(trim(coalesce(p_first_name,    '')), '');
  v_last      := nullif(trim(coalesce(p_surname,       '')), '');
  v_course    := nullif(trim(coalesce(p_course,        '')), '');
  v_linkedin  := nullif(trim(coalesce(p_linkedin_url,  '')), '');
  v_github    := nullif(trim(coalesce(p_github_url,    '')), '');
  v_portfolio := nullif(trim(coalesce(p_portfolio_url, '')), '');

  if v_first    is null then raise exception 'First name is required';      end if;
  if v_last     is null then raise exception 'Surname is required';         end if;
  if v_course   is null then raise exception 'Course is required';          end if;
  if length(v_first) > 50 or length(v_last) > 50 then
    raise exception 'First name and surname must be 50 characters or fewer';
  end if;
  if v_first ~ '[0-9@£$%^&*()+=/{}<>!?#~_;:",|]'
     or v_last ~ '[0-9@£$%^&*()+=/{}<>!?#~_;:",|]' then
    raise exception 'First name and surname can only contain letters, spaces, hyphens, apostrophes and periods';
  end if;

  v_needs_year := v_role in ('student', 'recent_grad', 'alum');

  if v_needs_year and p_grad_year is null then
    raise exception 'Graduation year is required';
  end if;
  if v_role = 'student' and p_grad_year < v_current_year then
    raise exception 'Students must set an expected graduation year of % or later', v_current_year
      using errcode = '22023';
  end if;
  if v_role in ('recent_grad', 'alum') and p_grad_year > v_current_year then
    raise exception 'Graduation year cannot be in the future once you have graduated'
      using errcode = '22023';
  end if;
  if v_role <> 'student' and v_linkedin is null then
    raise exception 'A LinkedIn URL is required for accounts without an Imperial email address';
  end if;

  update public.profiles
     set edit_version  = edit_version + 1,
         first_name    = v_first,
         surname       = v_last,
         course        = v_course,
         grad_year     = case when v_needs_year then p_grad_year else null end,
         linkedin_url  = v_linkedin,
         github_url    = v_github,
         portfolio_url = v_portfolio
   where id = v_caller;

  perform public._apply_intake_fields(
    v_caller, p_preferred_name, p_bio_focus, p_bio_hobbies, p_current_focus,
    p_venture_stage, p_venture_name, p_venture_url, p_venture_one_liner,
    p_recruiting_status, p_intent_urgency, p_availability_hours,
    p_skill_ids, p_core_skill_ids, p_sector_ids,
    p_academic_interests, p_hobbies, p_intents
  );
  return (select edit_version from public.profiles where id = v_caller);
end;
$$;

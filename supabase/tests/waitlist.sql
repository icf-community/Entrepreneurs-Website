-- ════════════════════════════════════════════════════════════════════
-- Foundry · waiting list (20261219000001)
--
-- Only service_role may join someone (through waitlist_join); a repeat
-- join changes nothing and returns the same place; only Imperial
-- addresses fit; only an admin can read the list.
--
-- Usage: psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/waitlist.sql
-- Runs in a transaction that is rolled back.
-- ════════════════════════════════════════════════════════════════════
begin;
set local role postgres;

create temp table t_ids as select gen_random_uuid() as admin_id, gen_random_uuid() as member_id;
grant select on t_ids to public;

do $$
declare v record;
begin
  select * into v from t_ids;
  perform set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);
  insert into auth.users (id, email, raw_user_meta_data, raw_app_meta_data) values
    (v.admin_id,  'wl-admin@imperial.ac.uk',  '{"first_name":"A","surname":"D","role":"student"}', '{"provider":"email"}'),
    (v.member_id, 'wl-member@imperial.ac.uk', '{"first_name":"M","surname":"E","role":"student"}', '{"provider":"email"}');
  insert into public.admins (user_id) values (v.admin_id);
end $$;

-- 1. Grants: only service_role may execute the join; nobody else may write.
do $$
declare v_sig text := 'public.waitlist_join(text, text, text, text)';
begin
  if has_function_privilege('anon', v_sig, 'execute') then raise exception 'anon can execute waitlist_join'; end if;
  if has_function_privilege('authenticated', v_sig, 'execute') then raise exception 'authenticated can execute waitlist_join'; end if;
  if not has_function_privilege('service_role', v_sig, 'execute') then raise exception 'service_role cannot execute waitlist_join'; end if;
  if has_table_privilege('anon', 'public.waitlist', 'select, insert, update, delete') then raise exception 'anon holds a privilege on waitlist'; end if;
  if has_table_privilege('authenticated', 'public.waitlist', 'insert, update, delete') then raise exception 'authenticated can write waitlist'; end if;
end $$;

-- 2. Joining: places count from 1, a repeat (any case, any spaces) keeps its place.
set local role service_role;
do $$
declare p1 int; p2 int; p3 int; n int;
begin
  p1 := public.waitlist_join(' Ada ', 'Lovelace', 'Ada.L@imperial.ac.uk', 'I agree.');
  p2 := public.waitlist_join('Alan', 'Turing', 'a.turing@ic.ac.uk', 'I agree.');
  p3 := public.waitlist_join('Someone', 'Else', '  ada.l@IMPERIAL.ac.uk ', 'I agree.');
  if p2 <> p1 + 1 then raise exception 'second join: expected place %, got %', p1 + 1, p2; end if;
  if p3 <> p1 then raise exception 'repeat join: expected place %, got %', p1, p3; end if;

  select count(*) into n from public.waitlist where email = 'ada.l@imperial.ac.uk';
  if n <> 1 then raise exception 'repeat join added a row (% rows)', n; end if;
  select count(*) into n from public.waitlist where email = 'ada.l@imperial.ac.uk' and first_name = 'Ada';
  if n <> 1 then raise exception 'repeat join changed the first row, or the name was not trimmed'; end if;
end $$;

-- 3. The rules: no non-Imperial or subdomain address, no blank or control-character name.
do $$
declare v_bad text;
begin
  foreach v_bad in array array['x@gmail.com', 'x@cs.imperial.ac.uk', 'x@imperial.ac.uk@evil.com', 'not an email'] loop
    begin
      perform public.waitlist_join('X', 'Y', v_bad, 'I agree.');
      raise exception 'accepted email %', v_bad;
    exception when check_violation then null;
    end;
  end loop;

  begin
    perform public.waitlist_join('   ', 'Y', 'blank@imperial.ac.uk', 'I agree.');
    raise exception 'accepted a blank first name';
  exception when check_violation then null;
  end;

  begin
    perform public.waitlist_join(E'X\nY', 'Y', 'ctrl@imperial.ac.uk', 'I agree.');
    raise exception 'accepted a control character in a name';
  exception when check_violation then null;
  end;

  begin
    perform public.waitlist_join('X', 'Y', 'noconsent@imperial.ac.uk', '');
    raise exception 'accepted an empty consent';
  exception when check_violation then null;
  end;
end $$;
reset role;

-- 4. Reads: a member sees nothing, an admin sees every row.
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', (select member_id from t_ids), 'role', 'authenticated')::text, true);
do $$
declare n int;
begin
  select count(*) into n from public.waitlist;
  if n <> 0 then raise exception 'a member can read % waiting list rows', n; end if;
end $$;

select set_config('request.jwt.claims', json_build_object('sub', (select admin_id from t_ids), 'role', 'authenticated')::text, true);
do $$
declare n int;
begin
  select count(*) into n from public.waitlist where email in ('ada.l@imperial.ac.uk', 'a.turing@ic.ac.uk');
  if n <> 2 then raise exception 'an admin sees % of the 2 test rows', n; end if;
end $$;
reset role;

rollback;
\echo 'waitlist: ok'

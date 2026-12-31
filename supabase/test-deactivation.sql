-- Checks that deactivated people lose access. Run after setup.sql; everything is rolled back.
begin;

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000000b1', 'deactivation-admin@example.test'),
  ('00000000-0000-4000-8000-0000000000b2', 'deactivation-admin2@example.test');
update public.profiles set role = 'admin' where id::text like '00000000-0000-4000-8000-0000000000b_';
insert into auth.sessions (id, user_id) values (gen_random_uuid(), '00000000-0000-4000-8000-0000000000b2');

create function pg_temp.act_as(_id text) returns void language sql as $$
  select set_config('request.jwt.claim.sub', _id, true),
         set_config('request.jwt.claims', json_build_object('sub', _id)::text, true);
$$;

do $$
declare
  _admin text := '00000000-0000-4000-8000-0000000000b1';
  _other text := '00000000-0000-4000-8000-0000000000b2';
  _count int;
  _blocked boolean := false;
  _table text;
begin
  -- An admin can't lock themselves out
  perform pg_temp.act_as(_admin);
  set local role authenticated;
  begin
    update public.profiles set is_active = false where id = _admin::uuid;
  exception when raise_exception then _blocked := true;
  end;
  if not _blocked then raise exception 'FAILED: admin deactivated themselves'; end if;

  -- Deactivate the other admin
  update public.profiles set is_active = false where id = _other::uuid;
  reset role;
  if not exists (select 1 from auth.users where id = _other::uuid and banned_until > now()) then
    raise exception 'FAILED: deactivated person can still sign in';
  end if;
  if exists (select 1 from auth.sessions where user_id = _other::uuid) then
    raise exception 'FAILED: deactivated person is still signed in';
  end if;

  -- A token issued before deactivation sees and changes nothing
  perform pg_temp.act_as(_other);
  set local role authenticated;
  if public.get_auth_role() is not null then raise exception 'FAILED: deactivated person kept their role'; end if;
  foreach _table in array array['profiles', 'departments', 'leave_types', 'leave_balances', 'leave_requests',
                                'public_holidays', 'notifications', 'user_approvers', 'smtp_settings'] loop
    execute format('select count(*) from public.%I', _table) into _count;
    if _count > 0 then raise exception 'FAILED: deactivated person can read %', _table; end if;
  end loop;
  update public.profiles set is_active = true where id = _other::uuid;
  reset role;
  if (select is_active from public.profiles where id = _other::uuid) then
    raise exception 'FAILED: deactivated person reactivated themselves';
  end if;

  -- Reactivating restores access
  perform pg_temp.act_as(_admin);
  set local role authenticated;
  update public.profiles set is_active = true where id = _other::uuid;
  reset role;
  if exists (select 1 from auth.users where id = _other::uuid and banned_until is not null) then
    raise exception 'FAILED: reactivated person still blocked';
  end if;
  perform pg_temp.act_as(_other);
  set local role authenticated;
  select count(*) into _count from public.profiles;
  reset role;
  if _count = 0 then raise exception 'FAILED: reactivated person sees nothing'; end if;
end $$;

rollback;
select 'All deactivation checks passed' as result;

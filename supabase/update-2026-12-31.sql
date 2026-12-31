-- One-off update for a database that is already live: leave allowances + deactivation lockout.
-- Same code as setup.sql, without its default data. Run once in Supabase -> SQL Editor.
-- All or nothing: if any step fails, nothing changes.
--
-- FIRST run this on its own. Everyone listed will be signed out and blocked from signing in:
--   select full_name, email from public.profiles where is_active is false;

begin;

-- Reads the caller's role while bypassing RLS (avoids policy recursion on profiles).
-- Deactivated people have no role, so every role check turns them away.
create or replace function public.get_auth_role()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select role from public.profiles where id = auth.uid() and is_active is distinct from false
$$;

-- 3d. SECURITY: non-admins may edit their own profile details,
--     but not their role, active flag, manager or department.
--     (auth.uid() is null for the service role / SQL editor, which stays unrestricted.)
create or replace function public.guard_profile_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Stops an admin locking themselves out by accident
  if new.id = auth.uid() and new.is_active is false and old.is_active is distinct from false then
    raise exception 'You can''t deactivate your own account';
  end if;
  if auth.uid() is not null and coalesce(public.get_auth_role(), '') <> 'admin' then
    if new.role          is distinct from old.role
    or new.is_active     is distinct from old.is_active
    or new.manager_id    is distinct from old.manager_id
    or new.department_id is distinct from old.department_id
    or new.email         is distinct from old.email then
      raise exception 'Only an admin can change role, status, manager, department or email';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists guard_profile_update on public.profiles;
create trigger guard_profile_update
  before update on public.profiles
  for each row execute function public.guard_profile_update();

-- 3d-2. SECURITY: deactivating someone blocks sign-in and ends their sessions;
--       activating them again lifts the block.
create or replace function public.sync_account_access()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.is_active is false then
    -- A far-off date rather than 'infinity', which Supabase Auth can't read
    update auth.users set banned_until = now() + interval '100 years' where id = new.id;
    delete from auth.sessions where user_id = new.id;
  else
    update auth.users set banned_until = null where id = new.id;
  end if;
  return new;
end;
$$;

drop trigger if exists sync_account_access on public.profiles;
create trigger sync_account_access
  after update on public.profiles
  for each row when (old.is_active is distinct from new.is_active)
  execute function public.sync_account_access();

-- 3j. LEAVE ALLOWANCES — admins and accounts set how many days a person gets.
--     Only total_days changes; used_days always comes from approved leave.
--     Accounts can't change their own. _allowances: [{"leave_type_id", "total_days"}]
create or replace function public.set_leave_allowances(_user_id uuid, _year integer, _allowances jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _role text := coalesce(public.get_auth_role(), '');
begin
  if _role not in ('admin', 'viewer') then
    raise exception 'Only admins and accounts can change leave balances';
  end if;
  if _role = 'viewer' and _user_id = auth.uid() then
    raise exception 'Ask an admin to change your own leave balance';
  end if;
  if not exists (select 1 from public.profiles where id = _user_id) then
    raise exception 'Unknown person';
  end if;
  if _year is null or abs(_year - public.financial_year(current_date)) > 1 then
    raise exception 'Balances can only be changed around the current financial year';
  end if;
  if exists (
    select 1 from jsonb_to_recordset(_allowances) as a(leave_type_id uuid, total_days numeric)
    where a.total_days is null or a.total_days not between 0 and 999 or a.total_days <> round(a.total_days, 1)
  ) then
    raise exception 'Allowances must be between 0 and 999 days, with at most one decimal place';
  end if;

  insert into public.leave_balances (user_id, leave_type_id, year, total_days, used_days)
  select _user_id, a.leave_type_id, _year, a.total_days, 0
  from jsonb_to_recordset(_allowances) as a(leave_type_id uuid, total_days numeric)
  on conflict (user_id, leave_type_id, year)
  do update set total_days = excluded.total_days;
end;
$$;

revoke all on function public.set_leave_allowances(uuid, integer, jsonb) from public, anon;
grant execute on function public.set_leave_allowances(uuid, integer, jsonb) to authenticated;

-- Deactivated people can't read or change anything, even with a sign-in that hasn't expired yet.
-- Restrictive: applies on top of every policy above.
do $$
declare _table text;
begin
  foreach _table in array array['departments', 'profiles', 'leave_types', 'leave_balances', 'leave_requests',
                                'public_holidays', 'notifications', 'user_approvers', 'smtp_settings'] loop
    execute format('drop policy if exists "active_people_only" on public.%I', _table);
    execute format('create policy "active_people_only" on public.%I as restrictive for all to authenticated
                    using ((select public.get_auth_role()) is not null)
                    with check ((select public.get_auth_role()) is not null)', _table);
  end loop;
end;
$$;

-- Block sign-in for people who were deactivated before that was enforced
update auth.users u set banned_until = now() + interval '100 years'
from public.profiles p
where p.id = u.id and p.is_active is false and (u.banned_until is null or u.banned_until < now());
delete from auth.sessions s using public.profiles p where p.id = s.user_id and p.is_active is false;

commit;

-- Make the API see new/changed functions straight away (otherwise RPC calls can 404 until it refreshes)
notify pgrst, 'reload schema';

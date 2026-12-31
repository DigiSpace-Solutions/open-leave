-- Checks who may change leave allowances. Run after setup.sql; everything is rolled back.
begin;

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000000a1', 'allowance-admin@example.test'),
  ('00000000-0000-4000-8000-0000000000a2', 'allowance-accounts@example.test'),
  ('00000000-0000-4000-8000-0000000000a3', 'allowance-manager@example.test'),
  ('00000000-0000-4000-8000-0000000000a4', 'allowance-staff@example.test');
update public.profiles set role = 'admin'    where id = '00000000-0000-4000-8000-0000000000a1';
update public.profiles set role = 'viewer'   where id = '00000000-0000-4000-8000-0000000000a2';
update public.profiles set role = 'approver' where id = '00000000-0000-4000-8000-0000000000a3';

-- Calls the function as _caller and compares the outcome with what we expect
create function pg_temp.check_set(_label text, _caller text, _target text, _days text, _ok boolean, _year_offset int default 0)
returns void language plpgsql as $$
declare
  _prefix text := '00000000-0000-4000-8000-0000000000';
  _type   uuid := (select id from public.leave_types where is_active order by name limit 1);
  _worked boolean := true;
  _msg    text;
begin
  perform set_config('request.jwt.claim.sub', case when _caller = '' then '' else _prefix || _caller end, true);
  perform set_config('request.jwt.claims', case when _caller = '' then '' else json_build_object('sub', _prefix || _caller)::text end, true);
  set local role authenticated;
  begin
    perform public.set_leave_allowances((_prefix || _target)::uuid, public.financial_year(current_date) + _year_offset,
      format('[{"leave_type_id":"%s","total_days":%s}]', _type, _days)::jsonb);
  exception when raise_exception then _worked := false; _msg := sqlerrm;
  end;
  reset role;
  if _worked <> _ok then
    raise exception 'FAILED: % (worked=%, message=%)', _label, _worked, _msg;
  end if;
end $$;

update public.leave_balances set used_days = 5 where user_id = '00000000-0000-4000-8000-0000000000a4';

select pg_temp.check_set('admin changes staff',            'a1', 'a4', '20',    true);
select pg_temp.check_set('admin changes self',             'a1', 'a1', '20',    true);
select pg_temp.check_set('accounts changes staff',         'a2', 'a4', '24.5',  true);
select pg_temp.check_set('accounts changes self',          'a2', 'a2', '99',    false);
select pg_temp.check_set('manager changes staff',          'a3', 'a4', '99',    false);
select pg_temp.check_set('staff changes self',             'a4', 'a4', '99',    false);
select pg_temp.check_set('signed-out caller',              '',   'a4', '99',    false);
select pg_temp.check_set('negative days',                  'a1', 'a4', '-1',    false);
select pg_temp.check_set('too many days',                  'a1', 'a4', '1000',  false);
select pg_temp.check_set('more than one decimal',          'a1', 'a4', '1.25',  false);
select pg_temp.check_set('missing days',                   'a1', 'a4', 'null',  false);
select pg_temp.check_set('unknown person',                 'a1', 'ff', '20',    false);
select pg_temp.check_set('far-off year',                   'a1', 'a4', '20',    false, 5);

do $$
declare
  _staff uuid := '00000000-0000-4000-8000-0000000000a4';
  _type  uuid := (select id from public.leave_types where is_active order by name limit 1);
  _row   public.leave_balances;
begin
  select * into _row from public.leave_balances
  where user_id = _staff and leave_type_id = _type and year = public.financial_year(current_date);
  if _row.total_days <> 24.5 or _row.used_days <> 5 then
    raise exception 'FAILED: expected 24.5 allowed / 5 used, got % / %', _row.total_days, _row.used_days;
  end if;

  -- Accounts still can't write to the table directly
  perform set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-0000000000a2', true);
  perform set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000a2"}', true);
  set local role authenticated;
  update public.leave_balances set used_days = 0 where user_id = _staff;
  reset role;
  if exists (select 1 from public.leave_balances where user_id = _staff and used_days <> 5) then
    raise exception 'FAILED: accounts changed used days directly';
  end if;
end $$;

rollback;
select 'All leave allowance checks passed' as result;

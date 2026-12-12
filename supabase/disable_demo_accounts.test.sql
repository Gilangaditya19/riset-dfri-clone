begin;

-- Run after applying all migrations, including 202612120011_disable_demo_accounts.sql, to a fresh local database.
do $$
begin
  if (select count(*) from auth.users
      where id in ('df010000-0000-4000-8000-000000000001', 'df010000-0000-4000-8000-000000000002')
        and banned_until > now()
        and encrypted_password is not null) <> 2 then
    raise exception 'Expected both seeded Auth users to be banned';
  end if;
  if (select count(*) from public.transactions
      where id in (1, 2, 3) and created_by = 'df010000-0000-4000-8000-000000000001') <> 3 then
    raise exception 'Expected the seeded transactions and their attribution to be preserved';
  end if;
end
$$;

insert into auth.users (id) values ('00000000-0000-4000-8000-000000000003');
insert into public.profiles (id, role, display_name)
values ('00000000-0000-4000-8000-000000000003', 'ketua_divisi', 'QA Ketua');

set local role authenticated;
do $$
declare
  demo_id text;
begin
  foreach demo_id in array array['df010000-0000-4000-8000-000000000001', 'df010000-0000-4000-8000-000000000002'] loop
    perform set_config('request.jwt.claim.sub', demo_id, true);
    if exists (select 1 from public.profiles)
      or exists (select 1 from public.periset)
      or exists (select 1 from public.transactions)
      or exists (select 1 from public.researchers)
      or exists (select 1 from public.pusat_riset) then
      raise exception 'Previously issued demo JWTs must not expose DFRI data';
    end if;
    delete from public.transactions where id = 2;
    if found then
      raise exception 'Previously issued demo JWTs must not delete owned transactions';
    end if;
  end loop;

  perform set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000003', true);
  if (select count(*) from public.transactions where id in (1, 2, 3)) <> 3 then
    raise exception 'Staff reviewers must still be able to see demo-attributed transaction history';
  end if;
end
$$;

rollback;

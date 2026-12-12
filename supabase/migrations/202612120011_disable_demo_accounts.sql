begin;

-- Keep the user and profile rows referenced by transaction attribution.
update auth.users
set banned_until = '9999-12-31 00:00:00+00'::timestamptz,
    encrypted_password = extensions.crypt(gen_random_uuid()::text, extensions.gen_salt('bf')),
    updated_at = now()
where id in (
  'df010000-0000-4000-8000-000000000001',
  'df010000-0000-4000-8000-000000000002'
);

-- Deleting sessions also deletes their refresh tokens.
delete from auth.sessions
where user_id in (
  'df010000-0000-4000-8000-000000000001',
  'df010000-0000-4000-8000-000000000002'
);

-- Previously issued access tokens can remain valid until they expire.
-- Other DFRI tables authorize through profiles; transactions also check ownership directly.
create policy profiles_no_demo_access on public.profiles as restrictive for all to authenticated
using ((select auth.uid()) not in (
  'df010000-0000-4000-8000-000000000001',
  'df010000-0000-4000-8000-000000000002'
));

create policy transactions_no_demo_access on public.transactions as restrictive for all to authenticated
using ((select auth.uid()) not in (
  'df010000-0000-4000-8000-000000000001',
  'df010000-0000-4000-8000-000000000002'
));

commit;

begin;

insert into auth.users (
  instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
  confirmation_token, recovery_token, email_change, email_change_token_new, email_change_token_current, reauthentication_token, phone_change, phone_change_token
)
select '00000000-0000-0000-0000-000000000000', demo.id, 'authenticated', 'authenticated',
  demo.email, extensions.crypt(demo.password, extensions.gen_salt('bf')), now(),
  '{"provider":"email","providers":["email"]}', '{}', now(), now(), '', '', '', '', '', '', '', ''
from (values
  ('df010000-0000-4000-8000-000000000001'::uuid, 'operator@example.test', 'demo-operator'),
  ('df010000-0000-4000-8000-000000000002'::uuid, 'ketua@example.test', 'demo-ketua')
) as demo(id, email, password)
where not exists (select 1 from auth.users u where u.id = demo.id)
on conflict (id) do nothing;

insert into auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
select id::text, id, jsonb_build_object('sub', id::text, 'email', email, 'email_verified', true), 'email', now(), now(), now()
from auth.users
where (id, email) in (
  ('df010000-0000-4000-8000-000000000001', 'operator@example.test'),
  ('df010000-0000-4000-8000-000000000002', 'ketua@example.test')
)
on conflict (provider_id, provider) do nothing;

insert into public.profiles (id, role, display_name) values
  ('df010000-0000-4000-8000-000000000001', 'operator', 'Operator Demo'),
  ('df010000-0000-4000-8000-000000000002', 'ketua_divisi', 'Ketua Divisi Demo')
on conflict (id) do nothing;

insert into public.periset (id, researcher_name, title, type, contract_number, total_fund, budget_items) overriding system value values
  (1, 'Kirana Contoh', 'Purwarupa Sensor Kualitas Air', 'PURWARUPA', 'DEMO/001/2026', 150000000,
    '[{"id":1,"name":"Bahan Penelitian","amount":65000000},{"id":2,"name":"Pengujian Laboratorium","amount":85000000}]'),
  (2, 'Damar Contoh', 'Model Pemantauan Energi Laboratorium', 'MODEL', 'DEMO/002/2026', 85000000,
    '[{"id":3,"name":"Operasional Penelitian","amount":85000000}]')
on conflict (id) do nothing;

insert into public.transactions (id, periset_id, budget_item_id, description, amount, transaction_date, status, recipient_name, receipt_number, spby_number, audit_status, created_by) overriding system value values
  (1, 1, 1, 'Pembelian bahan uji kualitas air', 53700000, '2026-01-08', 'APPROVED', 'Kirana Contoh', 'KW/DEMO/001', 'SPBY/DEMO/001', 'NOTED', 'df010000-0000-4000-8000-000000000001'),
  (2, 1, 2, 'Kalibrasi peralatan penelitian', 5800000, '2026-01-14', 'PENDING', 'Kirana Contoh', 'KW/DEMO/002', 'SPBY/DEMO/002', 'NOTED', 'df010000-0000-4000-8000-000000000001'),
  (3, 1, 2, 'Pengukuran sampel laboratorium', 1200000, '2026-01-19', 'PENDING', 'Kirana Contoh', 'KW/DEMO/003', 'SPBY/DEMO/003', 'NOTED', 'df010000-0000-4000-8000-000000000001')
on conflict (id) do nothing;
select setval('public.periset_id_seq', greatest(2, (select last_value from public.periset_id_seq)));
select setval('public.transactions_id_seq', greatest(3, (select last_value from public.transactions_id_seq)));

commit;

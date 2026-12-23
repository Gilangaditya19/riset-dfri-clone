begin;

-- SEMENTARA: Tim Keuangan (role 'finance') mendapat semua akses operator, di samping aksesnya
-- sendiri (verifikasi transaksi, baca profil), sampai data profil dari Tim Program tersedia.
-- Hampir semua RLS policy, trigger penjaga, dan fungsi RPC memeriksa peran lewat
-- dfri_private.has_role, jadi cukup fungsi ini yang diubah. check_transaction sudah
-- memperlakukan 'finance' sama dengan 'operator'.
--
-- Untuk mengembalikan akses Tim Keuangan biasa, jalankan definisi asli:
--   create or replace function dfri_private.has_role(allowed_roles text[]) returns boolean
--   language sql stable security definer set search_path = '' as $$
--     select exists (
--       select 1 from public.profiles p
--       where p.id = (select auth.uid()) and p.role = any (allowed_roles)
--     )
--   $$;
-- lalu set FINANCE_ACTS_AS_OPERATOR = false di src/demo.mjs.

create or replace function dfri_private.has_role(allowed_roles text[]) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid())
      and (p.role = any (allowed_roles) or (p.role = 'finance' and 'operator' = any (allowed_roles)))
  )
$$;
revoke all on function dfri_private.has_role(text[]) from public, anon, authenticated;
grant execute on function dfri_private.has_role(text[]) to authenticated;

commit;

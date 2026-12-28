-- DIJALANKAN DI PROYEK SUPABASE TIM PROGRAM (bukan proyek DFRI), oleh admin Tim Program.
-- Membuat akses BACA SAJA untuk sinkron Direktori Tim Program di aplikasi DFRI:
--   * view dfri_sync.periset: hanya id, nama, NIP, unit kerja, dan satuan kerja akun ber-role researcher;
--   * role dfri_sync_reader: hanya bisa membaca view itu, tidak bisa membaca tabel lain atau mengubah data.
-- Ganti GANTI_DENGAN_PASSWORD_KUAT dengan password panjang (huruf dan angka saja), lalu hapus query ini
-- dari riwayat SQL Editor setelah dijalankan.
begin;

create schema dfri_sync;
revoke all on schema dfri_sync from public;

create view dfri_sync.periset as
  select id, full_name, nip, unit_kerja, satuan_kerja
  from public.profiles
  where role = 'researcher';
revoke all on dfri_sync.periset from public, anon, authenticated;

create role dfri_sync_reader login password 'GANTI_DENGAN_PASSWORD_KUAT' connection limit 3;
grant usage on schema dfri_sync to dfri_sync_reader;
grant select on dfri_sync.periset to dfri_sync_reader;

commit;

-- Untuk mencabut akses ini kapan saja:
-- drop owned by dfri_sync_reader; drop role dfri_sync_reader; drop schema dfri_sync cascade;

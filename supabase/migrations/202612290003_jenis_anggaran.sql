begin;

-- Jenis anggaran riset per Tahun Anggaran. Sebelumnya hanya BKU dan RIIM (check constraint di periset);
-- sekarang daftar tiap tahun dapat ditambah atau dikurangi oleh akun berakses penuh (admin, operator,
-- ketua divisi, tim keuangan). Jenis anggaran sekaligus sumber dananya: cukup kode dan nama.
-- Proposal menyimpan kode jenisnya di periset.funding_source dan harus memakai jenis yang ada di
-- Tahun Anggarannya (foreign key fiscal_year + funding_source). Jenis yang masih dipakai proposal
-- tidak dapat dihapus, dan kodenya tidak dapat diubah; namanya boleh diubah.
create table public.jenis_anggaran (
  id bigint generated always as identity primary key,
  fiscal_year integer not null check (fiscal_year between 2000 and 2100),
  kode text not null check (kode ~ '^[A-Z0-9][A-Z0-9-]{0,19}$'),
  nama text not null check (nama = btrim(nama) and length(nama) between 1 and 120),
  created_at timestamptz not null default now(),
  constraint jenis_anggaran_year_kode_key unique (fiscal_year, kode)
);

alter table public.jenis_anggaran enable row level security;
revoke all on public.jenis_anggaran from anon, authenticated;
grant select, delete on public.jenis_anggaran to authenticated;
grant insert (fiscal_year, kode, nama), update (nama) on public.jenis_anggaran to authenticated;

-- Semua akun yang masuk membaca daftar ini (label di dashboard, proposal, dan laporan).
create policy jenis_anggaran_read on public.jenis_anggaran for select to authenticated
using ((select auth.uid()) is not null);
create policy jenis_anggaran_insert on public.jenis_anggaran for insert to authenticated
with check (dfri_private.has_role(array['admin', 'operator']));
create policy jenis_anggaran_update on public.jenis_anggaran for update to authenticated
using (dfri_private.has_role(array['admin', 'operator']))
with check (dfri_private.has_role(array['admin', 'operator']));
create policy jenis_anggaran_delete on public.jenis_anggaran for delete to authenticated
using (dfri_private.has_role(array['admin', 'operator']));

-- BKU dan RIIM untuk setiap tahun yang sudah dipakai proposal, tahun ini, dan tahun depan.
insert into public.jenis_anggaran (fiscal_year, kode, nama)
select years.fiscal_year, codes.kode, codes.kode
from (
  select distinct fiscal_year from public.periset
  union select extract(year from current_date)::integer
  union select extract(year from current_date)::integer + 1
) years
cross join (values ('BKU'), ('RIIM')) codes (kode)
where years.fiscal_year between 2000 and 2100
on conflict (fiscal_year, kode) do nothing;

-- Ganti check BKU/RIIM dengan foreign key ke daftar per tahun.
do $$
declare
  constraint_name text;
begin
  for constraint_name in
    select conname from pg_constraint
    where conrelid = 'public.periset'::regclass and contype = 'c'
      and pg_get_constraintdef(oid) like '%funding_source%'
  loop
    execute format('alter table public.periset drop constraint %I', constraint_name);
  end loop;
end
$$;
alter table public.periset add constraint periset_jenis_anggaran_fkey
  foreign key (fiscal_year, funding_source) references public.jenis_anggaran (fiscal_year, kode)
  on update restrict on delete restrict;

commit;

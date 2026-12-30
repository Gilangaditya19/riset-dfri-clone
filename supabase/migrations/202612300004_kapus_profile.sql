-- Profil Kepala Pusat Riset: satu akun Ketua Divisi memimpin satu pusat riset.
-- Data penanda tangan "Menyetujui" di RPD tetap di pusat_riset (head_name, head_nip, signature_city),
-- ditambah akun kepala, jabatan lengkap, dan pangkat/golongan. Kontak (No. HP, surel) disimpan di
-- profil akun sendiri sehingga tidak terbaca oleh periset.

alter table public.pusat_riset
  add column head_profile_id uuid references public.profiles (id) on delete set null,
  add column head_title text check (head_title is null or length(btrim(head_title)) between 1 and 200),
  add column head_rank text check (head_rank is null or length(btrim(head_rank)) between 1 and 100);
create unique index pusat_riset_head_profile_unique on public.pusat_riset (head_profile_id)
  where head_profile_id is not null;
grant insert (head_profile_id, head_title, head_rank), update (head_profile_id, head_title, head_rank)
on public.pusat_riset to authenticated;

-- Akun kepala harus berperan Ketua Divisi. Ketua Divisi hanya dapat menautkan dirinya sendiri;
-- peran akses penuh lainnya dapat menautkan atau melepas akun Ketua Divisi mana pun.
create function dfri_private.check_pusat_riset_head() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  actor_role text;
begin
  if new.head_profile_id is not distinct from (case when tg_op = 'UPDATE' then old.head_profile_id end) then
    return new;
  end if;
  if new.head_profile_id is not null and not exists (
    select 1 from public.profiles p where p.id = new.head_profile_id and p.role = 'ketua_divisi'
  ) then
    raise exception 'Kepala Pusat Riset harus akun berperan Ketua Divisi.';
  end if;
  select p.role into actor_role from public.profiles p where p.id = auth.uid();
  if actor_role = 'ketua_divisi'
    and new.head_profile_id is not null and new.head_profile_id <> auth.uid() then
    raise exception 'Ketua Divisi hanya dapat menautkan akunnya sendiri sebagai Kepala Pusat Riset.';
  end if;
  return new;
end
$$;
revoke all on function dfri_private.check_pusat_riset_head() from public, anon, authenticated;
create trigger check_pusat_riset_head before insert or update of head_profile_id on public.pusat_riset
for each row execute function dfri_private.check_pusat_riset_head();

alter table public.profiles
  add column phone text check (phone is null or length(btrim(phone)) between 3 and 40),
  add column contact_email text check (contact_email is null
    or (length(contact_email) <= 150 and contact_email ~* '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'));
grant update (phone, contact_email) on public.profiles to authenticated;
create policy profiles_own_contact_update on public.profiles for update to authenticated
using (id = (select auth.uid()))
with check (id = (select auth.uid()));

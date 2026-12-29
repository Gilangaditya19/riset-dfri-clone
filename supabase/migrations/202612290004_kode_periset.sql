begin;

-- Kode periset. Setiap pusat riset mendapat kode dari tim keuangan (misalnya CFC.1 sampai CFC.4, dan ORPA untuk
-- pegawai di luar periset yang juga berbelanja atau melakukan perjalanan dinas). Setiap data periset mendapat
-- kode pusatnya ditambah nomor urut per Tahun Anggaran: CFC.2.1, CFC.2.2, ... Kode boleh dikoreksi manual (draf
-- tim keuangan); kode yang dikosongkan diisi otomatis lagi. Kode tidak boleh dipakai dua kali dalam satu TA.
alter table public.pusat_riset add column kode text
  constraint pusat_riset_kode_check check (kode is null or kode ~ '^[A-Z0-9][A-Z0-9.-]{0,29}$');
create unique index pusat_riset_kode_unique on public.pusat_riset (kode) where kode is not null;
grant insert (kode), update (kode) on public.pusat_riset to authenticated;

alter table public.researchers add column kode text
  constraint researchers_kode_check check (kode is null or kode ~ '^[A-Z0-9][A-Z0-9.-]{0,39}$');
create index researchers_kode_idx on public.researchers (kode) where kode is not null;
grant insert (kode), update (kode) on public.researchers to authenticated;

-- Kode otomatis: kode pusat + '.' + angka.
create function dfri_private.is_auto_kode(kode text, center_kode text) returns boolean
language sql immutable set search_path = '' as $$
  select kode is not null and center_kode is not null
    and left(kode, length(center_kode) + 1) = center_kode || '.'
    and substr(kode, length(center_kode) + 2) ~ '^[0-9]{1,6}$'
$$;
revoke all on function dfri_private.is_auto_kode(text, text) from public, anon, authenticated;

create function dfri_private.assign_researcher_kode() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  center_kode text;
  old_center_kode text;
  v_year integer;
  next_number integer;
begin
  new.kode := nullif(upper(btrim(new.kode)), '');
  select p.fiscal_year into v_year from public.periset p where p.id = new.proposal_id;
  if new.pusat_riset_id is not null then
    -- Serialises numbering within one center.
    select c.kode into center_kode from public.pusat_riset c where c.id = new.pusat_riset_id for update;
  end if;

  -- An automatic code follows the researcher to another center or fiscal year; a manual code stays.
  if tg_op = 'UPDATE' and new.kode is not distinct from old.kode
     and (new.pusat_riset_id is distinct from old.pusat_riset_id or new.proposal_id is distinct from old.proposal_id) then
    select c.kode into old_center_kode from public.pusat_riset c where c.id = old.pusat_riset_id;
    if dfri_private.is_auto_kode(old.kode, old_center_kode) then new.kode := null; end if;
  end if;

  if new.kode is null and center_kode is not null then
    select coalesce(max(substr(r.kode, length(center_kode) + 2)::integer), 0) + 1 into next_number
    from public.researchers r
    join public.periset p on p.id = r.proposal_id
    where p.fiscal_year is not distinct from v_year
      and r.id is distinct from new.id
      and dfri_private.is_auto_kode(r.kode, center_kode);
    new.kode := center_kode || '.' || next_number;
  end if;

  if new.kode is not null and exists (
    select 1 from public.researchers r
    join public.periset p on p.id = r.proposal_id
    where r.kode = new.kode and r.id is distinct from new.id and p.fiscal_year is not distinct from v_year
  ) then
    raise exception 'Kode periset % sudah dipakai di TA %.', new.kode, v_year using errcode = '23505';
  end if;
  return new;
end
$$;
revoke all on function dfri_private.assign_researcher_kode() from public, anon, authenticated;
create trigger assign_researcher_kode before insert or update of kode, pusat_riset_id, proposal_id on public.researchers
for each row execute function dfri_private.assign_researcher_kode();

-- Setting or changing a center code numbers its researchers that have no code or an automatic one,
-- in the order they were added. Manual codes are kept.
create function dfri_private.renumber_center_researchers() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  researcher_id bigint;
begin
  if new.kode is not distinct from old.kode then return new; end if;
  update public.researchers r set kode = 'TMP-' || r.id
  where r.pusat_riset_id = new.id and (r.kode is null or dfri_private.is_auto_kode(r.kode, old.kode));
  for researcher_id in
    select r.id from public.researchers r where r.pusat_riset_id = new.id and r.kode = 'TMP-' || r.id order by r.id
  loop
    update public.researchers set kode = null where id = researcher_id;
  end loop;
  return new;
end
$$;
revoke all on function dfri_private.renumber_center_researchers() from public, anon, authenticated;
create trigger renumber_center_researchers after update of kode on public.pusat_riset
for each row execute function dfri_private.renumber_center_researchers();

-- researchers_update_own_phone (202612170001) lets a researcher account update its own row so it can keep its
-- RPD contact (phone and NIP) current, but the column grants (name, pagu, proposal_id, pusat_riset_id, kode, ...)
-- are shared by every signed-in role. A researcher account may change only phone and nip.
create function dfri_private.guard_researcher_self_update() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if dfri_private.has_role(array['researcher'])
     and (to_jsonb(new) - 'phone' - 'nip') is distinct from (to_jsonb(old) - 'phone' - 'nip') then
    raise exception 'Akun periset hanya dapat mengubah nomor HP dan NIP. Data periset lain diubah oleh operator, admin, atau PIC.'
      using errcode = '42501';
  end if;
  return new;
end
$$;
revoke all on function dfri_private.guard_researcher_self_update() from public, anon, authenticated;
create trigger guard_researcher_self_update before update on public.researchers
for each row execute function dfri_private.guard_researcher_self_update();

commit;

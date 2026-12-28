begin;

-- Direktori Tim Program: periset (role researcher) dari database Tim Program, diambil oleh Edge Function
-- sync-tim-program. Sinkron satu arah: Tim Program adalah sumber data, aplikasi ini hanya membaca.
-- Periset DFRI yang tertaut (tim_program_id) mengikuti NIP dan pusat riset dari direktori. Namanya tetap
-- diatur di sini, karena blok tanda tangan RPD memerlukan gelar.

create table public.tim_program_people (
  id uuid primary key,
  full_name text not null check (length(btrim(full_name)) > 0),
  nip text check (nip is null or nip ~ '^[0-9]{8,30}$'),
  unit_kerja text,
  satuan_kerja text,
  pusat_riset_id bigint references public.pusat_riset (id) on delete set null,
  synced_at timestamptz not null default now()
);
create index tim_program_people_nip_idx on public.tim_program_people (nip);
alter table public.tim_program_people enable row level security;
revoke all on public.tim_program_people from public, anon, authenticated;
grant select on public.tim_program_people to authenticated;
create policy tim_program_people_read on public.tim_program_people for select to authenticated
using (dfri_private.has_role(array['operator', 'ketua_divisi', 'program', 'finance', 'admin']));

alter table public.researchers
  add column tim_program_id uuid references public.tim_program_people (id) on delete set null;
create index researchers_tim_program_idx on public.researchers (tim_program_id);
grant insert (tim_program_id), update (tim_program_id) on public.researchers to authenticated;

-- A linked researcher takes NIP and pusat riset from Tim Program. The pusat riset is taken only when the
-- researcher's proposal funds it (or names no centers), so a researcher never leaves its proposal's centers.
create function dfri_private.follow_tim_program() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  person record;
begin
  if new.tim_program_id is null then return new; end if;
  select p.nip, p.pusat_riset_id into person from public.tim_program_people p where p.id = new.tim_program_id;
  if not found then return new; end if;
  if person.nip is not null then new.nip := person.nip; end if;
  if person.pusat_riset_id is not null and exists (
    select 1 from public.periset pr where pr.id = new.proposal_id
      and (cardinality(pr.pusat_riset_ids) = 0 or person.pusat_riset_id = any (pr.pusat_riset_ids))) then
    new.pusat_riset_id := person.pusat_riset_id;
  end if;
  return new;
end;
$$;
revoke all on function dfri_private.follow_tim_program() from public, anon, authenticated;
create trigger follow_tim_program before insert or update of tim_program_id, nip, pusat_riset_id, proposal_id
on public.researchers for each row execute function dfri_private.follow_tim_program();

create function dfri_private.center_key(name text) returns text
language sql immutable set search_path = '' as $$
  select nullif(lower(btrim(regexp_replace(coalesce(name, ''), '\s+', ' ', 'g'))), '')
$$;
revoke all on function dfri_private.center_key(text) from public, anon, authenticated;

-- Replaces the directory with the rows read from Tim Program, links researchers by NIP and refreshes
-- every linked researcher. Pusat riset are matched by name; unmatched names are reported, not created.
create function dfri_private.sync_tim_program_people(people jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  received integer;
  new_links integer;
begin
  if jsonb_typeof(people) is distinct from 'array' then
    raise invalid_parameter_value using message = 'Data Tim Program harus berupa daftar.';
  end if;

  drop table if exists pg_temp.incoming;
  create temporary table incoming on commit drop as
  select distinct on (p.id) p.id, btrim(p.full_name) as full_name,
    case when regexp_replace(coalesce(p.nip, ''), '\s', '', 'g') ~ '^[0-9]{8,30}$'
      then regexp_replace(p.nip, '\s', '', 'g') end as nip,
    nullif(btrim(p.unit_kerja), '') as unit_kerja, nullif(btrim(p.satuan_kerja), '') as satuan_kerja,
    (select c.id from public.pusat_riset c where dfri_private.center_key(c.name) = dfri_private.center_key(p.unit_kerja)
      order by c.id limit 1) as pusat_riset_id
  from jsonb_to_recordset(people) as p(id uuid, full_name text, nip text, unit_kerja text, satuan_kerja text)
  where p.id is not null and length(btrim(coalesce(p.full_name, ''))) > 0
  order by p.id;
  select count(*) into received from pg_temp.incoming;

  insert into public.tim_program_people as t (id, full_name, nip, unit_kerja, satuan_kerja, pusat_riset_id, synced_at)
  select id, full_name, nip, unit_kerja, satuan_kerja, pusat_riset_id, now() from pg_temp.incoming
  on conflict (id) do update set full_name = excluded.full_name, nip = excluded.nip, unit_kerja = excluded.unit_kerja,
    satuan_kerja = excluded.satuan_kerja, pusat_riset_id = excluded.pusat_riset_id, synced_at = excluded.synced_at;
  delete from public.tim_program_people t where not exists (select 1 from pg_temp.incoming i where i.id = t.id);

  update public.researchers r set tim_program_id = m.id
  from (select nip, (array_agg(id))[1] as id from public.tim_program_people where nip is not null
        group by nip having count(*) = 1) m
  where r.tim_program_id is null and r.nip = m.nip;
  get diagnostics new_links = row_count;

  -- Re-applies NIP and pusat riset to every linked researcher (follow_tim_program).
  update public.researchers set tim_program_id = tim_program_id where tim_program_id is not null;

  return jsonb_build_object(
    'people', received,
    'new_links', new_links,
    'linked', (select count(*) from public.researchers where tim_program_id is not null),
    'unlinked', (select count(*) from public.researchers where tim_program_id is null),
    'without_nip', (select count(*) from pg_temp.incoming where nip is null),
    'unmatched_centers', (select coalesce(jsonb_agg(distinct unit_kerja), '[]'::jsonb) from pg_temp.incoming
      where unit_kerja is not null and pusat_riset_id is null),
    'center_mismatches', (select count(*) from public.researchers r join public.tim_program_people p on p.id = r.tim_program_id
      where p.pusat_riset_id is not null and r.pusat_riset_id is distinct from p.pusat_riset_id));
end;
$$;
revoke all on function dfri_private.sync_tim_program_people(jsonb) from public, anon, authenticated;

-- Called only by the Edge Function with the service role key.
create function public.sync_tim_program_people(people jsonb) returns jsonb
language sql security definer set search_path = '' as $$
  select dfri_private.sync_tim_program_people(people)
$$;
revoke all on function public.sync_tim_program_people(jsonb) from public, anon, authenticated;
grant execute on function public.sync_tim_program_people(jsonb) to service_role;

-- The Edge Function asks this with the caller's token before it syncs.
create function public.can_sync_tim_program() returns boolean
language sql stable security definer set search_path = '' as $$
  select dfri_private.has_role(array['operator', 'admin'])
$$;
revoke all on function public.can_sync_tim_program() from public, anon;
grant execute on function public.can_sync_tim_program() to authenticated;

commit;

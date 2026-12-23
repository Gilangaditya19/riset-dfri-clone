begin;

-- A proposal can fund several research centers (e.g. one prototype per center).
-- pusat_riset_ids is the source of truth; pusat_riset_id stays in sync as the first center for older readers.
alter table public.periset add column pusat_riset_ids bigint[] not null default '{}'
  check (cardinality(pusat_riset_ids) <= 50 and array_position(pusat_riset_ids, null) is null);
update public.periset set pusat_riset_ids = array[pusat_riset_id] where pusat_riset_id is not null;
create index periset_pusat_riset_ids_idx on public.periset using gin (pusat_riset_ids);
grant insert (pusat_riset_ids), update (pusat_riset_ids) on public.periset to authenticated;

create function dfri_private.sync_proposal_centers() returns trigger
language plpgsql set search_path = '' as $$
begin
  -- Writers that only know the single-center column keep working.
  if tg_op = 'INSERT' and cardinality(new.pusat_riset_ids) = 0 and new.pusat_riset_id is not null
    or tg_op = 'UPDATE' and new.pusat_riset_ids is not distinct from old.pusat_riset_ids
      and new.pusat_riset_id is distinct from old.pusat_riset_id then
    new.pusat_riset_ids := case when new.pusat_riset_id is null then '{}'::bigint[] else array[new.pusat_riset_id] end;
  end if;
  new.pusat_riset_ids := coalesce((
    select array_agg(id order by first_position)
    from (select id, min(ord) as first_position
          from unnest(new.pusat_riset_ids) with ordinality as x(id, ord) group by id) as centers
  ), '{}'::bigint[]);
  if exists (select 1 from unnest(new.pusat_riset_ids) as x(id)
             where not exists (select 1 from public.pusat_riset c where c.id = x.id)) then
    raise foreign_key_violation using message = 'Pilih pusat riset yang valid.';
  end if;
  new.pusat_riset_id := new.pusat_riset_ids[1];
  return new;
end;
$$;
revoke all on function dfri_private.sync_proposal_centers() from public, anon, authenticated;
create trigger sync_proposal_centers before insert or update of pusat_riset_id, pusat_riset_ids on public.periset
for each row execute function dfri_private.sync_proposal_centers();

create function dfri_private.protect_funded_center() returns trigger
language plpgsql set search_path = '' as $$
begin
  if exists (select 1 from public.periset p where old.id = any (p.pusat_riset_ids)) then
    raise foreign_key_violation using message = 'Pusat riset masih digunakan oleh proposal dan tidak dapat dihapus.';
  end if;
  return old;
end;
$$;
revoke all on function dfri_private.protect_funded_center() from public, anon, authenticated;
create trigger protect_funded_center before delete on public.pusat_riset
for each row execute function dfri_private.protect_funded_center();

commit;

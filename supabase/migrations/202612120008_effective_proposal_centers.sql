begin;

alter table public.periset
  drop constraint periset_pusat_riset_id_fkey,
  add constraint periset_pusat_riset_id_fkey
    foreign key (pusat_riset_id) references public.pusat_riset (id) on delete set null;

create function dfri_private.protect_legacy_proposal_center() returns trigger
language plpgsql set search_path = '' as $$
begin
  if exists (
    select 1 from public.periset p
    where p.pusat_riset_id = old.id
      and not exists (select 1 from public.researchers r where r.proposal_id = p.id)
  ) then
    raise foreign_key_violation using message = 'Pusat riset masih digunakan oleh proposal dan tidak dapat dihapus.';
  end if;
  return old;
end;
$$;

revoke all on function dfri_private.protect_legacy_proposal_center() from public, anon, authenticated;
create trigger protect_legacy_proposal_center before delete on public.pusat_riset
for each row execute function dfri_private.protect_legacy_proposal_center();

commit;

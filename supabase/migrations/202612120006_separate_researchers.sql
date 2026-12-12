begin;

create table public.researchers (
  id bigint generated always as identity primary key,
  name text not null check (length(btrim(name)) > 0 and name = btrim(name)),
  pusat_riset_id bigint references public.pusat_riset (id) on delete restrict
);
create index researchers_pusat_riset_idx on public.researchers (pusat_riset_id);

alter table public.researchers enable row level security;
revoke all on public.researchers from public, anon, authenticated;
grant select, insert (name, pusat_riset_id), update (name, pusat_riset_id), delete
on public.researchers to authenticated;

create policy researchers_read on public.researchers for select to authenticated
using (exists (select 1 from public.profiles where id = (select auth.uid())));
create policy researchers_manage on public.researchers for all to authenticated
using (exists (select 1 from public.profiles where id = (select auth.uid()) and role = 'operator'))
with check (exists (select 1 from public.profiles where id = (select auth.uid()) and role = 'operator'));

alter table public.periset add column researcher_id bigint references public.researchers (id) on delete restrict;

do $$
declare
  proposal record;
  linked_id bigint;
begin
  for proposal in select id, researcher_name, pusat_riset_id from public.periset order by id loop
    insert into public.researchers (name, pusat_riset_id)
    values (btrim(proposal.researcher_name), proposal.pusat_riset_id)
    returning id into linked_id;
    update public.periset set researcher_id = linked_id where id = proposal.id;
  end loop;
end;
$$;

alter table public.periset alter column researcher_id set not null;
create index periset_researcher_idx on public.periset (researcher_id);
grant insert (researcher_id), update (researcher_id) on public.periset to authenticated;

-- Keep the legacy proposal columns readable and writable during the frontend rollout.
create function dfri_private.link_proposal_researcher() returns trigger
language plpgsql set search_path = '' as $$
declare
  researcher public.researchers%rowtype;
begin
  if new.researcher_id is not null then
    select * into strict researcher from public.researchers where id = new.researcher_id;
    if tg_op = 'UPDATE' then
      if new.researcher_id = old.researcher_id
        and (new.researcher_name, new.pusat_riset_id) is distinct from (old.researcher_name, old.pusat_riset_id)
        and (new.researcher_name, new.pusat_riset_id) is distinct from (researcher.name, researcher.pusat_riset_id) then
        new.researcher_id := null;
      end if;
    end if;
  end if;

  if new.researcher_id is null then
    insert into public.researchers (name, pusat_riset_id)
    values (btrim(new.researcher_name), new.pusat_riset_id)
    returning * into researcher;
    new.researcher_id := researcher.id;
  end if;

  new.researcher_name := researcher.name;
  new.pusat_riset_id := researcher.pusat_riset_id;
  return new;
end;
$$;

revoke all on function dfri_private.link_proposal_researcher() from public, anon, authenticated;
create trigger link_proposal_researcher before insert or update of researcher_id, researcher_name, pusat_riset_id
on public.periset for each row execute function dfri_private.link_proposal_researcher();

create function dfri_private.sync_legacy_proposal_researcher() returns trigger
language plpgsql set search_path = '' as $$
begin
  update public.periset
  set researcher_name = new.name, pusat_riset_id = new.pusat_riset_id
  where researcher_id = new.id;
  return new;
end;
$$;

revoke all on function dfri_private.sync_legacy_proposal_researcher() from public, anon, authenticated;
create trigger sync_legacy_proposal_researcher after update of name, pusat_riset_id on public.researchers
for each row when ((old.name, old.pusat_riset_id) is distinct from (new.name, new.pusat_riset_id))
execute function dfri_private.sync_legacy_proposal_researcher();

commit;

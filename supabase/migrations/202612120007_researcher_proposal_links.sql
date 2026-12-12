begin;

drop trigger link_proposal_researcher on public.periset;
drop trigger sync_legacy_proposal_researcher on public.researchers;
drop function dfri_private.link_proposal_researcher();
drop function dfri_private.sync_legacy_proposal_researcher();

alter table public.researchers
  add column proposal_id bigint references public.periset (id) on delete restrict;

update public.researchers r
set proposal_id = p.id
from public.periset p
where p.researcher_id = r.id;

alter table public.researchers
  alter column proposal_id set not null,
  add constraint researchers_center_required check (pusat_riset_id is not null) not valid;
create index researchers_proposal_idx on public.researchers (proposal_id);
grant insert (proposal_id), update (proposal_id) on public.researchers to authenticated;

alter table public.periset drop column researcher_id;

commit;

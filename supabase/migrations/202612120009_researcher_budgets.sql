begin;

alter table public.researchers
  add column pagu bigint not null default 0 check (pagu between 0 and 9007199254740991),
  add constraint researchers_id_proposal_key unique (id, proposal_id);
grant insert (pagu), update (pagu) on public.researchers to authenticated;

alter table public.transactions
  add column researcher_id bigint,
  add constraint transactions_researcher_proposal_fkey
    foreign key (researcher_id, periset_id) references public.researchers (id, proposal_id) on delete restrict;
create index transactions_researcher_idx on public.transactions (researcher_id);
grant insert (researcher_id) on public.transactions to authenticated;

create function dfri_private.check_researcher_pagu() returns trigger
language plpgsql set search_path = '' as $$
declare
  proposal_key bigint;
  ceiling bigint;
begin
  if tg_table_name = 'researchers' then
    proposal_key := new.proposal_id;
    update public.periset set total_fund = total_fund where id = proposal_key
    returning total_fund into ceiling;
  else
    proposal_key := new.id;
    ceiling := new.total_fund;
  end if;

  if (select coalesce(sum(r.pagu), 0) from public.researchers r where r.proposal_id = proposal_key) > ceiling then
    raise check_violation using message = 'Total pagu periset melebihi pagu proposal. Muat ulang untuk melihat sisa pagu.';
  end if;
  return null;
end;
$$;

revoke all on function dfri_private.check_researcher_pagu() from public, anon, authenticated;
create constraint trigger check_researcher_pagu after insert or update of pagu, proposal_id on public.researchers
for each row execute function dfri_private.check_researcher_pagu();
create constraint trigger check_proposal_pagu after update of total_fund on public.periset
for each row when (old.total_fund is distinct from new.total_fund)
execute function dfri_private.check_researcher_pagu();

commit;

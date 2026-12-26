begin;

-- Pagu periset is not divided per pos RAB (see 202612260002): the per-pos allocation the app never uses is removed.
-- dfri_private.budget_item_name stays, because set_jenis_belanja (202612260003) uses it.

drop trigger check_researcher_allocation on public.transactions;
drop trigger check_proposal_allocation_ceiling on public.periset;
drop trigger check_allocation_ceiling on public.researchers;
drop trigger normalize_researcher_allocations on public.researchers;

drop function dfri_private.check_researcher_allocation();
drop function dfri_private.check_allocation_ceiling();
drop function dfri_private.normalize_researcher_allocations();
drop function dfri_private.rupiah_text(numeric);

alter table public.researchers drop column budget_allocations;

commit;

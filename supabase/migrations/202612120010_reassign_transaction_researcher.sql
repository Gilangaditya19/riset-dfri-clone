begin;

grant update (researcher_id) on public.transactions to authenticated;

commit;

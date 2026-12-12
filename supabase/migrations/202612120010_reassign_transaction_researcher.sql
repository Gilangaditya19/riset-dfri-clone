begin;

grant update (researcher_id) on public.transactions to authenticated;

create function dfri_private.prevent_transaction_researcher_clear() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise check_violation using message = 'Periset yang sudah terkait dengan transaksi tidak dapat dikosongkan.';
end;
$$;

revoke all on function dfri_private.prevent_transaction_researcher_clear() from public, anon, authenticated;
create trigger prevent_transaction_researcher_clear before update of researcher_id on public.transactions
for each row when (old.researcher_id is not null and new.researcher_id is null)
execute function dfri_private.prevent_transaction_researcher_clear();

commit;

begin;

alter table public.transactions
  add column version bigint not null default 1;

create function dfri_private.bump_transaction_version() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.version := old.version + 1;
  return new;
end
$$;
revoke all on function dfri_private.bump_transaction_version() from public, anon, authenticated;
create trigger increment_transaction_version before update on public.transactions
for each row execute function dfri_private.bump_transaction_version();

commit;

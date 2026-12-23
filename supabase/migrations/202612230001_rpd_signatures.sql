begin;

-- Signature block on RPD documents: "Menyetujui, Kepala <pusat riset>" and "Pengusul" (the team leader).
alter table public.pusat_riset
  add column head_name text check (head_name is null or length(btrim(head_name)) between 1 and 150),
  add column head_nip text check (head_nip is null or head_nip ~ '^[0-9]{8,30}$'),
  add column signature_city text check (signature_city is null or length(btrim(signature_city)) between 1 and 80);
grant insert (head_name, head_nip, signature_city), update (head_name, head_nip, signature_city)
on public.pusat_riset to authenticated;

-- Researchers may set their own NIP through the existing own-row update policy; operators through researchers_manage.
alter table public.researchers
  add column nip text check (nip is null or nip ~ '^[0-9]{8,30}$');
grant insert (nip), update (nip) on public.researchers to authenticated;

-- The proposer's date is the moment the request was (re)submitted, not when a reviewer last touched it.
alter table public.rpd_requests add column submitted_at timestamptz;
alter table public.rpd_requests disable trigger guard_rpd_request;
update public.rpd_requests set submitted_at = updated_at where status <> 'DRAFT';
alter table public.rpd_requests enable trigger guard_rpd_request;

create function dfri_private.stamp_rpd_submission() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.status = 'PENDING' and (tg_op = 'INSERT' or old.status is distinct from 'PENDING') then
    new.submitted_at := statement_timestamp();
  elsif tg_op = 'UPDATE' then
    new.submitted_at := old.submitted_at;
  end if;
  return new;
end;
$$;
revoke all on function dfri_private.stamp_rpd_submission() from public, anon, authenticated;
-- Named to run after guard_rpd_request, so the guard never sees this column change.
create trigger stamp_rpd_submission before insert or update on public.rpd_requests
for each row execute function dfri_private.stamp_rpd_submission();

commit;

begin;

-- Tim Keuangan reads every submitted RPD request (drafts stay private to their author and
-- operators/admins), views its item photos, and records the signatures of approved RPDs.
-- Requires 202612230003_rpd_signature_status.sql.

create policy rpd_requests_finance_read on public.rpd_requests for select to authenticated
using (status <> 'DRAFT' and dfri_private.has_role(array['finance']));

create policy rpd_images_finance_read on storage.objects for select to authenticated
using (
  bucket_id = 'rpd-images'
  and dfri_private.has_role(array['finance'])
  and exists (
    select 1 from public.rpd_requests request
    where request.status <> 'DRAFT'
      and request.items @> jsonb_build_array(jsonb_build_object('image_path', storage.objects.name))
  )
);

drop policy rpd_signature_status_read on public.rpd_signature_status;
create policy rpd_signature_status_read on public.rpd_signature_status for select to authenticated
using (
  dfri_private.has_role(array['operator', 'finance', 'admin'])
  or exists (
    select 1 from public.rpd_requests request
    join public.researchers r on r.id = request.researcher_id
    where request.id = rpd_signature_status.rpd_request_id
      and r.profile_id = (select auth.uid())
  )
);
drop policy rpd_signature_status_insert on public.rpd_signature_status;
create policy rpd_signature_status_insert on public.rpd_signature_status for insert to authenticated
with check (
  dfri_private.has_role(array['operator', 'finance', 'admin'])
  and exists (
    select 1 from public.rpd_requests request
    where request.id = rpd_signature_status.rpd_request_id and request.status = 'APPROVED'
  )
);
drop policy rpd_signature_status_update on public.rpd_signature_status;
create policy rpd_signature_status_update on public.rpd_signature_status for update to authenticated
using (dfri_private.has_role(array['operator', 'finance', 'admin']))
with check (
  dfri_private.has_role(array['operator', 'finance', 'admin'])
  and exists (
    select 1 from public.rpd_requests request
    where request.id = rpd_signature_status.rpd_request_id and request.status = 'APPROVED'
  )
);

create or replace function dfri_private.guard_rpd_signature_status() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare
  actor uuid := auth.uid();
begin
  if not dfri_private.has_role(array['operator', 'finance', 'admin']) then
    raise exception 'Hanya operator, Tim Keuangan, atau admin yang dapat mencatat tanda tangan RPD.';
  end if;
  if not exists (
    select 1 from public.rpd_requests request
    where request.id = new.rpd_request_id and request.status = 'APPROVED'
  ) then
    raise exception 'Status tanda tangan hanya dapat dicatat untuk RPD yang sudah disetujui.';
  end if;

  if tg_op = 'UPDATE' and new.rpd_request_id is distinct from old.rpd_request_id then
    raise exception 'Ajuan RPD pada status tanda tangan tidak dapat dipindahkan.';
  end if;

  if new.head_signed and (tg_op = 'INSERT' or not old.head_signed) then
    new.head_signed_at := statement_timestamp();
    new.head_signed_by := actor;
  elsif new.head_signed then
    new.head_signed_at := old.head_signed_at;
    new.head_signed_by := old.head_signed_by;
  else
    new.head_signed_at := null;
    new.head_signed_by := null;
  end if;

  if new.leader_signed and (tg_op = 'INSERT' or not old.leader_signed) then
    new.leader_signed_at := statement_timestamp();
    new.leader_signed_by := actor;
  elsif new.leader_signed then
    new.leader_signed_at := old.leader_signed_at;
    new.leader_signed_by := old.leader_signed_by;
  else
    new.leader_signed_at := null;
    new.leader_signed_by := null;
  end if;

  new.version := case when tg_op = 'INSERT' then 1 else old.version + 1 end;
  new.updated_at := statement_timestamp();
  return new;
end
$$;
revoke all on function dfri_private.guard_rpd_signature_status() from public, anon, authenticated;

commit;

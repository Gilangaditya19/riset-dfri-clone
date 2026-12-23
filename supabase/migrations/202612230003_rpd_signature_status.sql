begin;

-- Tracks whether the printed signature block of an approved RPD has been signed by
-- the head of the research center ("Menyetujui, Kepala Pusat Riset") and by the team
-- leader ("Pengusul"). Kept outside rpd_requests so its guard trigger stays untouched.
create table public.rpd_signature_status (
  rpd_request_id bigint primary key references public.rpd_requests (id) on delete cascade,
  head_signed boolean not null default false,
  head_signed_at timestamptz,
  head_signed_by uuid references public.profiles (id),
  leader_signed boolean not null default false,
  leader_signed_at timestamptz,
  leader_signed_by uuid references public.profiles (id),
  version bigint not null default 1,
  updated_at timestamptz not null default statement_timestamp(),
  constraint rpd_signature_head_metadata check (
    (head_signed and head_signed_at is not null and head_signed_by is not null)
    or (not head_signed and head_signed_at is null and head_signed_by is null)
  ),
  constraint rpd_signature_leader_metadata check (
    (leader_signed and leader_signed_at is not null and leader_signed_by is not null)
    or (not leader_signed and leader_signed_at is null and leader_signed_by is null)
  )
);

alter table public.rpd_signature_status enable row level security;
revoke all on public.rpd_signature_status from public, anon, authenticated;
grant select on public.rpd_signature_status to authenticated;
grant insert (rpd_request_id, head_signed, leader_signed), update (head_signed, leader_signed)
on public.rpd_signature_status to authenticated;

create policy rpd_signature_status_read on public.rpd_signature_status for select to authenticated
using (
  dfri_private.has_role(array['operator', 'admin'])
  or exists (
    select 1 from public.rpd_requests request
    join public.researchers r on r.id = request.researcher_id
    where request.id = rpd_signature_status.rpd_request_id
      and r.profile_id = (select auth.uid())
  )
);
create policy rpd_signature_status_insert on public.rpd_signature_status for insert to authenticated
with check (
  dfri_private.has_role(array['operator', 'admin'])
  and exists (
    select 1 from public.rpd_requests request
    where request.id = rpd_signature_status.rpd_request_id and request.status = 'APPROVED'
  )
);
create policy rpd_signature_status_update on public.rpd_signature_status for update to authenticated
using (dfri_private.has_role(array['operator', 'admin']))
with check (
  dfri_private.has_role(array['operator', 'admin'])
  and exists (
    select 1 from public.rpd_requests request
    where request.id = rpd_signature_status.rpd_request_id and request.status = 'APPROVED'
  )
);

create function dfri_private.guard_rpd_signature_status() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare
  actor uuid := auth.uid();
begin
  if not dfri_private.has_role(array['operator', 'admin']) then
    raise exception 'Hanya operator/admin yang dapat mencatat tanda tangan RPD.';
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
create trigger guard_rpd_signature_status before insert or update on public.rpd_signature_status
for each row execute function dfri_private.guard_rpd_signature_status();

-- A request that leaves APPROVED (edited and resubmitted) needs fresh signatures on the new document.
create function dfri_private.reset_rpd_signature_status() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.rpd_signature_status where rpd_request_id = new.id;
  return null;
end
$$;
revoke all on function dfri_private.reset_rpd_signature_status() from public, anon, authenticated;
create trigger reset_rpd_signature_status after update of status on public.rpd_requests
for each row when (old.status = 'APPROVED' and new.status is distinct from 'APPROVED')
execute function dfri_private.reset_rpd_signature_status();

do $$
begin
  if not exists (
    select 1 from pg_catalog.pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'rpd_signature_status'
  ) then
    alter publication supabase_realtime add table public.rpd_signature_status;
  end if;
end;
$$;

commit;

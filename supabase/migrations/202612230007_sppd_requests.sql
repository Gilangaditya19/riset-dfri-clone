begin;

-- Pengajuan SPPD (Surat Perintah Perjalanan Dinas). A researcher, or an operator/admin on their
-- behalf, files who travels, where, when, by which transport and where they stay, with an estimate
-- of uang harian (per person per day), transport (one total) and penginapan (per person per night).
-- Same lifecycle as RPD: DRAFT -> PENDING -> APPROVED / REJECTED; edits after submission resubmit.
create table public.sppd_requests (
  id bigint generated always as identity primary key,
  researcher_id bigint not null references public.researchers (id) on delete restrict,
  proposal_id bigint not null references public.periset (id) on delete restrict,
  travelers jsonb not null check (jsonb_typeof(travelers) = 'array' and jsonb_array_length(travelers) between 1 and 30),
  destination text not null check (length(btrim(destination)) between 1 and 300),
  purpose text check (purpose is null or length(purpose) <= 2000),
  departure_date date not null,
  return_date date not null,
  transport_type text not null check (transport_type in ('PESAWAT', 'KERETA', 'RODA_4', 'RODA_2')),
  transport_detail text not null check (length(btrim(transport_detail)) between 1 and 300),
  departure_time time,
  return_time time,
  lodging text check (lodging is null or length(lodging) <= 500),
  daily_allowance_rate bigint not null default 0 check (daily_allowance_rate between 0 and 9007199254740991),
  transport_cost bigint not null default 0 check (transport_cost between 0 and 9007199254740991),
  lodging_rate bigint not null default 0 check (lodging_rate between 0 and 9007199254740991),
  status text not null default 'DRAFT' check (status in ('DRAFT', 'PENDING', 'APPROVED', 'REJECTED')),
  reviewer_note text,
  reviewed_by uuid references public.profiles (id),
  reviewed_at timestamptz,
  created_by uuid not null default auth.uid() references public.profiles (id),
  version bigint not null default 1,
  created_at timestamptz not null default statement_timestamp(),
  updated_at timestamptz not null default statement_timestamp(),
  constraint sppd_dates check (return_date >= departure_date and return_date - departure_date <= 365),
  constraint sppd_reviewer_metadata check (
    (status in ('APPROVED', 'REJECTED') and reviewed_by is not null and reviewed_at is not null)
    or (status in ('DRAFT', 'PENDING') and reviewed_by is null and reviewed_at is null)
  )
);
create index sppd_requests_researcher_idx on public.sppd_requests (researcher_id, id desc);
create index sppd_requests_status_idx on public.sppd_requests (status, updated_at desc);

alter table public.sppd_requests enable row level security;
revoke all on public.sppd_requests from public, anon, authenticated;
grant select on public.sppd_requests to authenticated;
grant insert (researcher_id, proposal_id, travelers, destination, purpose, departure_date, return_date, transport_type,
  transport_detail, departure_time, return_time, lodging, daily_allowance_rate, transport_cost, lodging_rate, status),
  update (travelers, destination, purpose, departure_date, return_date, transport_type, transport_detail, departure_time,
  return_time, lodging, daily_allowance_rate, transport_cost, lodging_rate, status, reviewer_note), delete
on public.sppd_requests to authenticated;
grant usage, select on sequence public.sppd_requests_id_seq to authenticated;

-- Operators/admins see everything, Tim Keuangan sees submitted requests, researchers see their own.
create policy sppd_requests_read on public.sppd_requests for select to authenticated
using (
  dfri_private.has_role(array['operator', 'admin'])
  or (status <> 'DRAFT' and dfri_private.has_role(array['finance']))
  or exists (
    select 1 from public.researchers r
    where r.id = sppd_requests.researcher_id and r.profile_id = (select auth.uid())
  )
);

create policy sppd_requests_create on public.sppd_requests for insert to authenticated
with check (
  created_by = (select auth.uid())
  and status in ('DRAFT', 'PENDING')
  and exists (
    select 1 from public.researchers r
    where r.id = sppd_requests.researcher_id
      and r.proposal_id = sppd_requests.proposal_id
      and (dfri_private.has_role(array['operator', 'admin'])
        or (dfri_private.has_role(array['researcher']) and r.profile_id = (select auth.uid())))
  )
);

create policy sppd_requests_researcher_update on public.sppd_requests for update to authenticated
using (
  dfri_private.has_role(array['researcher'])
  and exists (
    select 1 from public.researchers r
    where r.id = sppd_requests.researcher_id and r.profile_id = (select auth.uid())
  )
)
with check (
  status in ('DRAFT', 'PENDING')
  and dfri_private.has_role(array['researcher'])
  and exists (
    select 1 from public.researchers r
    where r.id = sppd_requests.researcher_id and r.profile_id = (select auth.uid())
  )
);

create policy sppd_requests_staff_update on public.sppd_requests for update to authenticated
using (dfri_private.has_role(array['operator', 'admin']))
with check (dfri_private.has_role(array['operator', 'admin']));

create policy sppd_requests_delete_draft on public.sppd_requests for delete to authenticated
using (
  status = 'DRAFT'
  and created_by = (select auth.uid())
  and dfri_private.has_role(array['researcher', 'operator', 'admin'])
);

create function dfri_private.guard_sppd_request() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare
  actor uuid := auth.uid();
  traveler_count integer;
  valid_travelers boolean;
begin
  select count(*), coalesce(bool_and(
    jsonb_typeof(traveler) = 'object'
    and coalesce(length(btrim(traveler ->> 'name')) between 1 and 150, false)
    and (traveler -> 'nip' is null or jsonb_typeof(traveler -> 'nip') = 'null' or (traveler ->> 'nip') ~ '^[0-9]{8,30}$')
  ), false)
  into traveler_count, valid_travelers
  from jsonb_array_elements(case when jsonb_typeof(new.travelers) = 'array' then new.travelers else '[]'::jsonb end) as traveler;
  if traveler_count = 0 or not valid_travelers then
    raise exception 'Periksa kembali nama dan NIP peserta perjalanan SPPD.';
  end if;

  if not exists (
    select 1 from public.researchers r
    where r.id = new.researcher_id and r.proposal_id = new.proposal_id
  ) then
    raise exception 'Periset dan proposal SPPD tidak cocok.';
  end if;

  new.purpose := nullif(btrim(new.purpose), '');
  new.lodging := nullif(btrim(new.lodging), '');

  if tg_op = 'INSERT' then
    if not dfri_private.has_role(array['researcher', 'operator', 'admin'])
      or new.created_by is distinct from actor
      or new.status not in ('DRAFT', 'PENDING') then
      raise exception 'Peran ini tidak dapat membuat ajuan SPPD.';
    end if;
    if not dfri_private.has_role(array['operator', 'admin']) and not exists (
      select 1 from public.researchers r
      where r.id = new.researcher_id and r.profile_id = actor
    ) then
      raise exception 'Periset hanya dapat membuat ajuan SPPD miliknya.';
    end if;
    new.reviewer_note := null;
    new.version := 1;
    new.created_at := statement_timestamp();
    new.updated_at := statement_timestamp();
    return new;
  end if;

  if new.created_by is distinct from old.created_by
    or new.researcher_id is distinct from old.researcher_id
    or new.proposal_id is distinct from old.proposal_id then
    raise exception 'Periset, proposal, dan pembuat ajuan SPPD tidak dapat diubah.';
  end if;

  if dfri_private.has_role(array['operator', 'admin']) and new.status in ('APPROVED', 'REJECTED') then
    if old.status <> 'PENDING'
      or (to_jsonb(new) - array['status', 'reviewer_note', 'reviewed_by', 'reviewed_at', 'version', 'updated_at'])
        is distinct from
        (to_jsonb(old) - array['status', 'reviewer_note', 'reviewed_by', 'reviewed_at', 'version', 'updated_at']) then
      raise exception 'Operator hanya dapat memverifikasi ajuan SPPD yang menunggu, tanpa mengubah isinya.';
    end if;
    new.reviewer_note := nullif(btrim(new.reviewer_note), '');
    if new.status = 'REJECTED' and new.reviewer_note is null then
      raise exception 'Catatan penolakan wajib diisi.';
    end if;
    new.reviewed_by := actor;
    new.reviewed_at := statement_timestamp();
  elsif dfri_private.has_role(array['operator', 'admin'])
    or (dfri_private.has_role(array['researcher']) and exists (
      select 1 from public.researchers r
      where r.id = old.researcher_id and r.profile_id = actor
    )) then
    if (old.status = 'DRAFT' and new.status not in ('DRAFT', 'PENDING'))
      or (old.status <> 'DRAFT' and new.status <> 'PENDING') then
      raise exception 'Ajuan SPPD yang sudah diajukan hanya dapat disimpan dengan diajukan ulang.';
    end if;
    new.reviewer_note := null;
    new.reviewed_by := null;
    new.reviewed_at := null;
  else
    raise exception 'Peran tidak memiliki akses ke ajuan SPPD.';
  end if;
  new.created_at := old.created_at;
  new.version := old.version + 1;
  new.updated_at := statement_timestamp();
  return new;
end
$$;
revoke all on function dfri_private.guard_sppd_request() from public, anon, authenticated;
create trigger guard_sppd_request before insert or update on public.sppd_requests
for each row execute function dfri_private.guard_sppd_request();

do $$
begin
  if not exists (
    select 1 from pg_catalog.pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'sppd_requests'
  ) then
    alter publication supabase_realtime add table public.sppd_requests;
  end if;
end;
$$;

commit;

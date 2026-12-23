begin;

-- Rekap SPPD: after an SPPD is approved and the trip has started, operator / Tim Keuangan / admin
-- collect its documents (surat tugas, tiket, invoice, kwitansi, laporan, lainnya) and the actual
-- costs. Submitting the realization creates a PENDING Kredit transaction for the researcher, so it
-- goes through the normal payment verification (Ketua Divisi / Tim Keuangan / admin, never the
-- submitter). Once that transaction is approved it counts as realisasi and reduces the researcher's
-- sisa pagu, exactly like any other approved Kredit.

-- 1. Transactions created from an SPPD realization keep a link to the SPPD. At most one such
--    transaction per SPPD may be waiting or approved; rejected ones stay as history.
alter table public.transactions
  add column sppd_request_id bigint references public.sppd_requests (id) on delete restrict;
create unique index transactions_sppd_active_idx on public.transactions (sppd_request_id)
  where sppd_request_id is not null and status in ('PENDING', 'APPROVED');

-- 2. One realization per SPPD. Written only through the functions below.
create table public.sppd_realizations (
  id bigint generated always as identity primary key,
  sppd_request_id bigint not null unique references public.sppd_requests (id) on delete restrict,
  researcher_id bigint not null references public.researchers (id) on delete restrict,
  proposal_id bigint not null references public.periset (id) on delete restrict,
  daily_allowance bigint not null default 0 check (daily_allowance between 0 and 999999999999999),
  transport_cost bigint not null default 0 check (transport_cost between 0 and 999999999999999),
  lodging_cost bigint not null default 0 check (lodging_cost between 0 and 999999999999999),
  other_cost bigint not null default 0 check (other_cost between 0 and 999999999999999),
  other_description text check (other_description is null or length(other_description) <= 300),
  total bigint generated always as (daily_allowance + transport_cost + lodging_cost + other_cost) stored,
  budget_item_id bigint,
  realization_date date,
  note text check (note is null or length(note) <= 2000),
  status text not null default 'DRAFT' check (status in ('DRAFT', 'PENDING', 'APPROVED', 'REJECTED')),
  transaction_id bigint unique references public.transactions (id) on delete set null,
  reviewer_note text,
  reviewed_by uuid references public.profiles (id),
  reviewer_name text,
  reviewed_at timestamptz,
  submitted_at timestamptz,
  submitted_by uuid references public.profiles (id),
  created_by uuid not null default auth.uid() references public.profiles (id),
  updated_by uuid references public.profiles (id),
  version bigint not null default 1,
  created_at timestamptz not null default statement_timestamp(),
  updated_at timestamptz not null default statement_timestamp(),
  constraint sppd_realization_link check ((status = 'DRAFT') = (transaction_id is null))
);
create index sppd_realizations_researcher_idx on public.sppd_realizations (researcher_id, id desc);

alter table public.sppd_realizations enable row level security;
revoke all on public.sppd_realizations from public, anon, authenticated;
grant select on public.sppd_realizations to authenticated;

create policy sppd_realizations_read on public.sppd_realizations for select to authenticated
using (dfri_private.has_role(array['operator', 'ketua_divisi', 'finance', 'admin']));

-- A realization that is waiting for verification or approved freezes its SPPD and documents.
create function dfri_private.sppd_realization_locked(request_id bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.sppd_realizations r
    where r.sppd_request_id = request_id and r.status in ('PENDING', 'APPROVED')
  )
$$;
revoke all on function dfri_private.sppd_realization_locked(bigint) from public, anon, authenticated;
grant execute on function dfri_private.sppd_realization_locked(bigint) to authenticated;

-- 3. Supporting documents of an SPPD.
create table public.sppd_documents (
  id bigint generated always as identity primary key,
  sppd_request_id bigint not null references public.sppd_requests (id) on delete restrict,
  document_type text not null check (document_type in ('SURAT_TUGAS', 'TIKET', 'INVOICE', 'KWITANSI', 'LAPORAN', 'LAINNYA')),
  storage_path text not null unique check (storage_path ~ '^[0-9a-fA-F-]{36}/[A-Za-z0-9._-]+\.(pdf|jpg|png|webp)$'),
  original_name text not null check (length(btrim(original_name)) between 1 and 255),
  mime_type text not null check (mime_type in ('application/pdf', 'image/jpeg', 'image/png', 'image/webp')),
  size_bytes bigint not null check (size_bytes > 0 and size_bytes <= 10485760),
  created_by uuid not null default auth.uid() references public.profiles (id),
  created_at timestamptz not null default statement_timestamp()
);
create index sppd_documents_request_idx on public.sppd_documents (sppd_request_id, document_type, id);

alter table public.sppd_documents enable row level security;
revoke all on public.sppd_documents from public, anon, authenticated;
grant select on public.sppd_documents to authenticated;
grant insert (sppd_request_id, document_type, storage_path, original_name, mime_type, size_bytes), delete
on public.sppd_documents to authenticated;
grant usage, select on sequence public.sppd_documents_id_seq to authenticated;

create policy sppd_documents_read on public.sppd_documents for select to authenticated
using (dfri_private.has_role(array['operator', 'ketua_divisi', 'finance', 'admin']));

create policy sppd_documents_insert on public.sppd_documents for insert to authenticated
with check (
  created_by = (select auth.uid())
  and split_part(storage_path, '/', 1) = (select auth.uid())::text
  and dfri_private.has_role(array['operator', 'finance', 'admin'])
  and exists (
    select 1 from public.sppd_requests request
    where request.id = sppd_documents.sppd_request_id and request.status = 'APPROVED'
  )
  and not dfri_private.sppd_realization_locked(sppd_request_id)
);

create policy sppd_documents_delete on public.sppd_documents for delete to authenticated
using (
  dfri_private.has_role(array['operator', 'finance', 'admin'])
  and (created_by = (select auth.uid()) or dfri_private.has_role(array['admin']))
  and not dfri_private.sppd_realization_locked(sppd_request_id)
);

create function dfri_private.guard_sppd_document() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare
  actor uuid := auth.uid();
begin
  if not dfri_private.has_role(array['operator', 'finance', 'admin'])
    or new.created_by is distinct from actor
    or split_part(new.storage_path, '/', 1) <> actor::text then
    raise exception 'Hanya operator, Tim Keuangan, atau admin yang dapat mengunggah dokumen SPPD.';
  end if;
  if not exists (
    select 1 from public.sppd_requests request
    where request.id = new.sppd_request_id and request.status = 'APPROVED'
  ) then
    raise exception 'Dokumen hanya dapat diunggah untuk SPPD yang sudah disetujui.';
  end if;
  if dfri_private.sppd_realization_locked(new.sppd_request_id) then
    raise exception 'Realisasi SPPD ini sedang diverifikasi atau sudah disetujui; dokumen tidak dapat diubah.';
  end if;
  new.created_at := statement_timestamp();
  return new;
end
$$;
revoke all on function dfri_private.guard_sppd_document() from public, anon, authenticated;
create trigger guard_sppd_document before insert on public.sppd_documents
for each row execute function dfri_private.guard_sppd_document();

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('sppd-documents', 'sppd-documents', false, 10485760, array['application/pdf', 'image/jpeg', 'image/png', 'image/webp']::text[])
on conflict (id) do update
set public = false,
    file_size_limit = 10485760,
    allowed_mime_types = array['application/pdf', 'image/jpeg', 'image/png', 'image/webp']::text[];

-- Same pattern as rpd-signed-documents: referenced files are readable by everyone who may read the
-- rows, the uploader also sees their own unreferenced files (needed to remove them), admins see all.
drop policy if exists sppd_documents_storage_read on storage.objects;
create policy sppd_documents_storage_read on storage.objects for select to authenticated
using (
  bucket_id = 'sppd-documents'
  and dfri_private.has_role(array['operator', 'ketua_divisi', 'finance', 'admin'])
  and (
    exists (
      select 1 from public.sppd_documents document
      where document.storage_path = storage.objects.name
    )
    or ((storage.foldername(name))[1] = (select auth.uid())::text
      and not exists (
        select 1 from public.sppd_documents document
        where document.storage_path = storage.objects.name
      ))
    or dfri_private.has_role(array['admin'])
  )
);

drop policy if exists sppd_documents_storage_insert on storage.objects;
create policy sppd_documents_storage_insert on storage.objects for insert to authenticated
with check (
  bucket_id = 'sppd-documents'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and dfri_private.has_role(array['operator', 'finance', 'admin'])
);

drop policy if exists sppd_documents_storage_delete on storage.objects;
create policy sppd_documents_storage_delete on storage.objects for delete to authenticated
using (
  bucket_id = 'sppd-documents'
  and (
    ((storage.foldername(name))[1] = (select auth.uid())::text
      and dfri_private.has_role(array['operator', 'finance', 'admin'])
      and not exists (
        select 1 from public.sppd_documents document
        where document.storage_path = storage.objects.name
      ))
    or dfri_private.has_role(array['admin'])
  )
);

-- 4. Ketua Divisi verifies the resulting transactions, so they may read approved SPPDs.
create policy sppd_requests_reviewer_read on public.sppd_requests for select to authenticated
using (status = 'APPROVED' and dfri_private.has_role(array['ketua_divisi']));

-- An SPPD whose realization is waiting for verification or approved can no longer be edited.
create function dfri_private.guard_sppd_realized() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if dfri_private.sppd_realization_locked(old.id) then
    raise exception 'SPPD ini sudah memiliki realisasi yang diajukan atau disetujui dan tidak dapat diubah.';
  end if;
  return new;
end
$$;
revoke all on function dfri_private.guard_sppd_realized() from public, anon, authenticated;
create trigger guard_sppd_realized before update on public.sppd_requests
for each row execute function dfri_private.guard_sppd_realized();

-- 5. Save a draft of the realization, and optionally submit it as a PENDING Kredit transaction.
create function dfri_private.sppd_amount(value jsonb) returns bigint
language plpgsql immutable set search_path = '' as $$
declare
  txt text;
begin
  if value is null or jsonb_typeof(value) = 'null' then return 0; end if;
  if jsonb_typeof(value) not in ('number', 'string') then
    raise exception 'Nominal realisasi harus rupiah bulat 0 atau lebih.';
  end if;
  txt := btrim(value #>> '{}');
  if txt = '' then return 0; end if;
  if txt !~ '^[0-9]{1,15}$' then
    raise exception 'Nominal realisasi harus rupiah bulat 0 atau lebih.';
  end if;
  return txt::bigint;
end
$$;
revoke all on function dfri_private.sppd_amount(jsonb) from public, anon, authenticated;

create function public.save_sppd_realization(
  p_sppd_request_id bigint, p_values jsonb, p_submit boolean default false, p_version bigint default null
) returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  today date := (statement_timestamp() at time zone 'Asia/Jakarta')::date;
  request public.sppd_requests;
  saved public.sppd_realizations;
  v_daily bigint;
  v_transport bigint;
  v_lodging bigint;
  v_other bigint;
  v_other_description text;
  v_budget_item bigint;
  v_date date;
  v_note text;
  v_name text;
  v_transaction bigint;
begin
  if actor is null or not dfri_private.has_role(array['operator', 'finance', 'admin']) then
    raise exception 'Hanya operator, Tim Keuangan, atau admin yang dapat mengisi realisasi SPPD.';
  end if;
  if p_values is null or jsonb_typeof(p_values) <> 'object' then
    raise exception 'Data realisasi SPPD tidak valid.';
  end if;

  select * into request from public.sppd_requests where id = p_sppd_request_id for update;
  if not found then raise exception 'Ajuan SPPD tidak ditemukan.'; end if;
  if request.status <> 'APPROVED' then
    raise exception 'Realisasi hanya dapat diisi untuk SPPD yang sudah disetujui.';
  end if;

  select * into saved from public.sppd_realizations where sppd_request_id = request.id for update;
  if found then
    if saved.status in ('PENDING', 'APPROVED') then
      raise exception 'Realisasi SPPD ini sedang diverifikasi atau sudah disetujui dan tidak dapat diubah.';
    end if;
    if p_version is distinct from saved.version then
      raise exception 'Data realisasi sudah berubah. Muat ulang lalu coba lagi.';
    end if;
  elsif p_version is not null then
    raise exception 'Data realisasi sudah berubah. Muat ulang lalu coba lagi.';
  end if;

  v_daily := dfri_private.sppd_amount(p_values -> 'daily_allowance');
  v_transport := dfri_private.sppd_amount(p_values -> 'transport_cost');
  v_lodging := dfri_private.sppd_amount(p_values -> 'lodging_cost');
  v_other := dfri_private.sppd_amount(p_values -> 'other_cost');
  v_other_description := nullif(btrim(p_values ->> 'other_description'), '');
  v_note := nullif(btrim(p_values ->> 'note'), '');
  if v_other > 0 and v_other_description is null then
    raise exception 'Isi keterangan untuk biaya lainnya.';
  end if;
  if length(v_other_description) > 300 then raise exception 'Keterangan biaya lainnya maksimal 300 karakter.'; end if;
  if length(v_note) > 2000 then raise exception 'Catatan realisasi maksimal 2000 karakter.'; end if;

  if nullif(btrim(p_values ->> 'budget_item_id'), '') is not null then
    if btrim(p_values ->> 'budget_item_id') !~ '^[0-9]{1,18}$' then raise exception 'Pilih pos anggaran yang valid.'; end if;
    v_budget_item := btrim(p_values ->> 'budget_item_id')::bigint;
    if not exists (
      select 1 from public.periset p, jsonb_to_recordset(p.budget_items) as item(id bigint)
      where p.id = request.proposal_id and item.id = v_budget_item
    ) then
      raise exception 'Pilih pos anggaran yang valid.';
    end if;
  end if;

  if nullif(btrim(p_values ->> 'realization_date'), '') is not null then
    if btrim(p_values ->> 'realization_date') !~ '^\d{4}-\d{2}-\d{2}$' then raise exception 'Tanggal realisasi tidak valid.'; end if;
    v_date := btrim(p_values ->> 'realization_date')::date;
  end if;

  if saved.id is null then
    insert into public.sppd_realizations (sppd_request_id, researcher_id, proposal_id, daily_allowance, transport_cost,
      lodging_cost, other_cost, other_description, budget_item_id, realization_date, note, created_by, updated_by)
    values (request.id, request.researcher_id, request.proposal_id, v_daily, v_transport,
      v_lodging, v_other, v_other_description, v_budget_item, v_date, v_note, actor, actor)
    returning * into saved;
  else
    update public.sppd_realizations
    set daily_allowance = v_daily, transport_cost = v_transport, lodging_cost = v_lodging, other_cost = v_other,
        other_description = v_other_description, budget_item_id = v_budget_item, realization_date = v_date, note = v_note,
        updated_by = actor, version = version + 1, updated_at = statement_timestamp()
    where id = saved.id
    returning * into saved;
  end if;

  if coalesce(p_submit, false) then
    if request.departure_date > today then
      raise exception 'Realisasi baru dapat diajukan setelah perjalanan dimulai (berangkat %).', to_char(request.departure_date, 'DD-MM-YYYY');
    end if;
    if saved.total <= 0 then raise exception 'Isi nominal realisasi sebelum mengajukan.'; end if;
    if saved.budget_item_id is null then raise exception 'Pilih pos anggaran (RAB) untuk realisasi SPPD.'; end if;
    if saved.realization_date is null then raise exception 'Isi tanggal realisasi.'; end if;
    if saved.realization_date > today then raise exception 'Tanggal realisasi tidak boleh melewati hari ini.'; end if;
    if not exists (
      select 1 from public.sppd_documents d
      where d.sppd_request_id = request.id and d.document_type = 'KWITANSI'
    ) then
      raise exception 'Unggah minimal satu kwitansi sebelum mengajukan realisasi.';
    end if;

    select r.name into v_name from public.researchers r where r.id = request.researcher_id;
    -- check_transaction still runs with the caller's role: it enforces the pagu of the researcher,
    -- the proposal and the RAB line, and records the caller as the submitter.
    insert into public.transactions (periset_id, researcher_id, budget_item_id, amount, description, transaction_date,
      recipient_name, spj_link, status, transaction_number, transaction_kind, procurement_method, proposed_by, sppd_request_id)
    values (request.proposal_id, request.researcher_id, saved.budget_item_id, saved.total,
      left('Realisasi SPPD #' || request.id || ' - ' || request.destination, 500), saved.realization_date,
      v_name, '', 'PENDING', 'SPPD-' || request.id, 'KREDIT', 'SWAKELOLA', v_name, request.id)
    returning id into v_transaction;

    update public.sppd_realizations
    set status = 'PENDING', transaction_id = v_transaction, submitted_at = statement_timestamp(), submitted_by = actor,
        reviewer_note = null, reviewed_by = null, reviewer_name = null, reviewed_at = null,
        version = version + 1, updated_at = statement_timestamp()
    where id = saved.id;
  end if;

  return saved.id;
end
$$;
revoke all on function public.save_sppd_realization(bigint, jsonb, boolean, bigint) from public, anon, authenticated;
grant execute on function public.save_sppd_realization(bigint, jsonb, boolean, bigint) to authenticated;

-- Pull a submitted realization back before it is verified (the submitter or an admin).
create function public.withdraw_sppd_realization(p_sppd_request_id bigint, p_version bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  saved public.sppd_realizations;
begin
  if actor is null or not dfri_private.has_role(array['operator', 'finance', 'admin']) then
    raise exception 'Hanya operator, Tim Keuangan, atau admin yang dapat menarik realisasi SPPD.';
  end if;
  select * into saved from public.sppd_realizations where sppd_request_id = p_sppd_request_id for update;
  if not found or saved.status <> 'PENDING' or saved.version is distinct from p_version then
    raise exception 'Realisasi sudah berubah atau sudah diverifikasi. Muat ulang lalu coba lagi.';
  end if;
  if saved.submitted_by is distinct from actor and not dfri_private.has_role(array['admin']) then
    raise exception 'Hanya pengaju realisasi atau admin yang dapat menariknya kembali.';
  end if;
  delete from public.transactions where id = saved.transaction_id and status = 'PENDING';
  if not found then
    raise exception 'Realisasi sudah diverifikasi. Muat ulang lalu coba lagi.';
  end if;
end
$$;
revoke all on function public.withdraw_sppd_realization(bigint, bigint) from public, anon, authenticated;
grant execute on function public.withdraw_sppd_realization(bigint, bigint) to authenticated;

-- 6. Keep the realization in step with its transaction.
-- Linked transactions are changed only by verification; everything else goes through Rekap SPPD.
create function dfri_private.guard_sppd_transaction() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare
  review_only constant text[] := array['status', 'reviewer_note', 'verified_by', 'verified_at', 'version'];
begin
  if new.sppd_request_id is distinct from old.sppd_request_id then
    raise exception 'Tautan transaksi ke SPPD tidak dapat diubah.';
  end if;
  if old.sppd_request_id is null then return new; end if;
  if ((old.status = 'PENDING' and new.status in ('APPROVED', 'REJECTED'))
      or (old.status = 'APPROVED' and new.status = 'REJECTED'))
    and (to_jsonb(new) - review_only) = (to_jsonb(old) - review_only) then
    return new;
  end if;
  raise exception 'Transaksi ini berasal dari Rekap SPPD. Ubah atau ajukan ulang realisasinya melalui halaman Rekap SPPD.';
end
$$;
revoke all on function dfri_private.guard_sppd_transaction() from public, anon, authenticated;
create trigger guard_sppd_transaction before update on public.transactions
for each row execute function dfri_private.guard_sppd_transaction();

create function dfri_private.sync_sppd_realization() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.sppd_request_id is not null and new.status is distinct from old.status then
    update public.sppd_realizations r
    set status = new.status, reviewer_note = new.reviewer_note, reviewed_by = new.verified_by, reviewed_at = new.verified_at,
        reviewer_name = (select p.display_name from public.profiles p where p.id = new.verified_by),
        version = r.version + 1, updated_at = statement_timestamp()
    where r.transaction_id = new.id;
  end if;
  return null;
end
$$;
revoke all on function dfri_private.sync_sppd_realization() from public, anon, authenticated;
create trigger sync_sppd_realization after update of status on public.transactions
for each row execute function dfri_private.sync_sppd_realization();

-- Deleting the current transaction (withdrawal, or the submitter removing it) reopens the draft.
create function dfri_private.release_sppd_realization() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.sppd_request_id is not null then
    update public.sppd_realizations r
    set status = 'DRAFT', transaction_id = null, submitted_at = null, submitted_by = null,
        reviewer_note = null, reviewed_by = null, reviewer_name = null, reviewed_at = null,
        version = r.version + 1, updated_at = statement_timestamp()
    where r.transaction_id = old.id;
  end if;
  return old;
end
$$;
revoke all on function dfri_private.release_sppd_realization() from public, anon, authenticated;
create trigger release_sppd_realization before delete on public.transactions
for each row execute function dfri_private.release_sppd_realization();

do $$
begin
  if not exists (
    select 1 from pg_catalog.pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'sppd_realizations'
  ) then
    alter publication supabase_realtime add table public.sppd_realizations;
  end if;
  if not exists (
    select 1 from pg_catalog.pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'sppd_documents'
  ) then
    alter publication supabase_realtime add table public.sppd_documents;
  end if;
end;
$$;

commit;

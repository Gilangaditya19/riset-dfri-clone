begin;

create table public.purchase_items (
  id bigint generated always as identity primary key,
  rpd_request_id bigint not null references public.rpd_requests (id) on delete restrict,
  researcher_id bigint not null references public.researchers (id) on delete restrict,
  proposal_id bigint not null references public.periset (id) on delete restrict,
  rpd_item_id text not null,
  item_snapshot jsonb not null check (jsonb_typeof(item_snapshot) = 'object'),
  status text not null default 'BELUM_DIBELI' check (status in ('BELUM_DIBELI', 'SUDAH_DIBELI')),
  purchased_at timestamptz,
  purchased_by uuid references public.profiles (id),
  created_by uuid not null default auth.uid() references public.profiles (id),
  version bigint not null default 1,
  created_at timestamptz not null default statement_timestamp(),
  updated_at timestamptz not null default statement_timestamp(),
  unique (rpd_request_id, rpd_item_id),
  constraint purchase_item_purchase_metadata check (
    (status = 'SUDAH_DIBELI' and purchased_at is not null and purchased_by is not null)
    or (status = 'BELUM_DIBELI' and purchased_at is null and purchased_by is null)
  ),
  constraint purchase_item_snapshot_key check (
    item_snapshot ->> 'item_id' = rpd_item_id
  )
);
create index purchase_items_status_idx on public.purchase_items (status, updated_at desc);
create index purchase_items_researcher_idx on public.purchase_items (researcher_id, id desc);
create index purchase_items_proposal_idx on public.purchase_items (proposal_id, id desc);

create table public.purchase_documents (
  id bigint generated always as identity primary key,
  purchase_item_id bigint not null references public.purchase_items (id) on delete cascade,
  document_type text not null check (document_type in ('INVOICE', 'TANDA_TERIMA')),
  storage_path text not null check (storage_path ~ '^[0-9a-fA-F-]{36}/[A-Za-z0-9._-]+\.(pdf|jpg|png|webp)$'),
  original_name text not null check (length(btrim(original_name)) between 1 and 255),
  mime_type text not null check (mime_type in ('application/pdf', 'image/jpeg', 'image/png', 'image/webp')),
  size_bytes bigint not null check (size_bytes > 0 and size_bytes <= 10485760),
  created_by uuid not null default auth.uid() references public.profiles (id),
  created_at timestamptz not null default statement_timestamp(),
  unique (purchase_item_id, storage_path)
);
create index purchase_documents_item_idx on public.purchase_documents (purchase_item_id, document_type, id);

alter table public.purchase_items enable row level security;
alter table public.purchase_documents enable row level security;

revoke all on public.purchase_items from public, anon, authenticated;
revoke all on public.purchase_documents from public, anon, authenticated;
grant select on public.purchase_items to authenticated;
grant select on public.purchase_documents to authenticated;
grant insert (rpd_request_id, researcher_id, proposal_id, rpd_item_id, item_snapshot, status)
on public.purchase_items to authenticated;
grant update (status, purchased_at, purchased_by, version, updated_at) on public.purchase_items to authenticated;
grant insert (purchase_item_id, document_type, storage_path, original_name, mime_type, size_bytes), delete
on public.purchase_documents to authenticated;
grant usage, select on sequence public.purchase_items_id_seq to authenticated;
grant usage, select on sequence public.purchase_documents_id_seq to authenticated;

drop policy if exists purchase_items_read on public.purchase_items;
create policy purchase_items_read on public.purchase_items for select to authenticated
using (dfri_private.has_role(array['operator', 'finance', 'admin']));

drop policy if exists purchase_items_insert on public.purchase_items;
create policy purchase_items_insert on public.purchase_items for insert to authenticated
with check (
  created_by = (select auth.uid())
  and dfri_private.has_role(array['operator', 'admin'])
  and exists (
    select 1 from public.rpd_requests request
    where request.id = purchase_items.rpd_request_id
      and request.researcher_id = purchase_items.researcher_id
      and request.proposal_id = purchase_items.proposal_id
      and request.status = 'APPROVED'
  )
);

drop policy if exists purchase_items_update_status on public.purchase_items;
create policy purchase_items_update_status on public.purchase_items for update to authenticated
using (dfri_private.has_role(array['operator', 'admin']))
with check (dfri_private.has_role(array['operator', 'admin']));

drop policy if exists purchase_documents_read on public.purchase_documents;
create policy purchase_documents_read on public.purchase_documents for select to authenticated
using (
  dfri_private.has_role(array['operator', 'finance', 'admin'])
  and exists (
    select 1 from public.purchase_items item
    where item.id = purchase_documents.purchase_item_id
  )
);

drop policy if exists purchase_documents_insert on public.purchase_documents;
create policy purchase_documents_insert on public.purchase_documents for insert to authenticated
with check (
  created_by = (select auth.uid())
  and split_part(storage_path, '/', 1) = (select auth.uid())::text
  and dfri_private.has_role(array['operator', 'admin'])
  and exists (
    select 1 from public.purchase_items item
    where item.id = purchase_documents.purchase_item_id
  )
);

drop policy if exists purchase_documents_delete on public.purchase_documents;
create policy purchase_documents_delete on public.purchase_documents for delete to authenticated
using (
  dfri_private.has_role(array['operator', 'admin'])
  and (
    created_by = (select auth.uid())
    or dfri_private.has_role(array['admin'])
  )
);

create function dfri_private.guard_purchase_item() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare
  actor uuid := auth.uid();
begin
  if tg_op = 'INSERT' then
    if not dfri_private.has_role(array['operator', 'admin'])
      or new.created_by is distinct from actor
      or new.status <> 'BELUM_DIBELI' then
      raise exception 'Hanya operator/admin yang dapat membuat rekap pembelian.';
    end if;
    if not exists (
      select 1 from public.rpd_requests request
      where request.id = new.rpd_request_id
        and request.researcher_id = new.researcher_id
        and request.proposal_id = new.proposal_id
        and request.status = 'APPROVED'
        and request.items @> jsonb_build_array(new.item_snapshot)
    ) then
      raise exception 'Barang pembelian harus berasal dari ajuan RPD yang disetujui.';
    end if;
    new.purchased_at := null;
    new.purchased_by := null;
    new.version := 1;
    new.updated_at := statement_timestamp();
    return new;
  end if;

  if not dfri_private.has_role(array['operator', 'admin'])
    or (to_jsonb(new) - array['status', 'purchased_at', 'purchased_by', 'version', 'updated_at'])
      is distinct from
      (to_jsonb(old) - array['status', 'purchased_at', 'purchased_by', 'version', 'updated_at']) then
    raise exception 'Hanya operator/admin yang dapat mengubah status pembelian.';
  end if;
  if new.status = 'SUDAH_DIBELI' then
    new.purchased_at := coalesce(new.purchased_at, statement_timestamp());
    new.purchased_by := actor;
  else
    new.purchased_at := null;
    new.purchased_by := null;
  end if;
  new.version := old.version + 1;
  new.updated_at := statement_timestamp();
  return new;
end
$$;
revoke all on function dfri_private.guard_purchase_item() from public, anon, authenticated;
create trigger guard_purchase_item before insert or update on public.purchase_items
for each row execute function dfri_private.guard_purchase_item();

create or replace function public.sync_purchase_items_from_rpd() returns integer
language plpgsql security invoker set search_path = '' as $$
declare
  inserted_count integer;
begin
  if not dfri_private.has_role(array['operator', 'admin']) then
    raise exception 'Hanya operator/admin yang dapat mengambil RPD ke rekap pembelian.';
  end if;

  with new_rows as (
    insert into public.purchase_items
      (rpd_request_id, researcher_id, proposal_id, rpd_item_id, item_snapshot)
    select request.id, request.researcher_id, request.proposal_id,
           source.item_id, item.snapshot
    from public.rpd_requests request
    cross join lateral jsonb_to_recordset(request.items) as source(item_id text)
    cross join lateral (
      select value as snapshot
      from jsonb_array_elements(request.items)
      where value ->> 'item_id' = source.item_id
    ) item
    where request.status = 'APPROVED'
    on conflict (rpd_request_id, rpd_item_id) do nothing
    returning 1
  )
  select count(*) into inserted_count from new_rows;

  return inserted_count;
end
$$;
revoke all on function public.sync_purchase_items_from_rpd() from public, anon, authenticated;
grant execute on function public.sync_purchase_items_from_rpd() to authenticated;

create function dfri_private.guard_purchase_document() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare
  actor uuid := auth.uid();
begin
  if not dfri_private.has_role(array['operator', 'admin'])
    or new.created_by is distinct from actor
    or split_part(new.storage_path, '/', 1) <> actor::text
    or not exists (
      select 1 from public.purchase_items item
      where item.id = new.purchase_item_id
    ) then
    raise exception 'Dokumen pembelian tidak dapat disimpan oleh akun ini.';
  end if;
  return new;
end
$$;
revoke all on function dfri_private.guard_purchase_document() from public, anon, authenticated;
create trigger guard_purchase_document before insert on public.purchase_documents
for each row execute function dfri_private.guard_purchase_document();

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('purchase-documents', 'purchase-documents', false, 10485760, array['application/pdf', 'image/jpeg', 'image/png', 'image/webp']::text[])
on conflict (id) do update
set public = false,
    file_size_limit = 10485760,
    allowed_mime_types = array['application/pdf', 'image/jpeg', 'image/png', 'image/webp']::text[];

drop policy if exists purchase_documents_storage_read on storage.objects;
create policy purchase_documents_storage_read on storage.objects for select to authenticated
using (
  bucket_id = 'purchase-documents'
  and dfri_private.has_role(array['operator', 'finance', 'admin'])
  and exists (
    select 1
    from public.purchase_documents document
    where document.storage_path = storage.objects.name
  )
);

drop policy if exists purchase_documents_storage_insert on storage.objects;
create policy purchase_documents_storage_insert on storage.objects for insert to authenticated
with check (
  bucket_id = 'purchase-documents'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and dfri_private.has_role(array['operator', 'admin'])
);

drop policy if exists purchase_documents_storage_delete on storage.objects;
create policy purchase_documents_storage_delete on storage.objects for delete to authenticated
using (
  bucket_id = 'purchase-documents'
  and (
    ((storage.foldername(name))[1] = (select auth.uid())::text
      and dfri_private.has_role(array['operator', 'admin'])
      and not exists (
        select 1 from public.purchase_documents document
        where document.storage_path = storage.objects.name
      ))
    or dfri_private.has_role(array['admin'])
  )
);

do $$
begin
  if not exists (
    select 1 from pg_catalog.pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'purchase_items'
  ) then
    alter publication supabase_realtime add table public.purchase_items;
  end if;
end
$$;

commit;

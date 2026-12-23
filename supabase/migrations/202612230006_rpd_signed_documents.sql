begin;

-- Scans/PDFs of the printed RPD after the signature block has been signed. Uploaded from
-- "Pengajuan RPD" by operator, Tim Keuangan or admin, only for approved requests. Rows are
-- kept when a request is later edited, so the history of uploaded documents is not lost;
-- the UI flags documents uploaded before the latest approval.
create table public.rpd_signed_documents (
  id bigint generated always as identity primary key,
  rpd_request_id bigint not null references public.rpd_requests (id) on delete cascade,
  storage_path text not null unique check (storage_path ~ '^[0-9a-fA-F-]{36}/[A-Za-z0-9._-]+\.(pdf|jpg|png|webp)$'),
  original_name text not null check (length(btrim(original_name)) between 1 and 255),
  mime_type text not null check (mime_type in ('application/pdf', 'image/jpeg', 'image/png', 'image/webp')),
  size_bytes bigint not null check (size_bytes > 0 and size_bytes <= 10485760),
  created_by uuid not null default auth.uid() references public.profiles (id),
  created_at timestamptz not null default statement_timestamp()
);
create index rpd_signed_documents_request_idx on public.rpd_signed_documents (rpd_request_id, id desc);

alter table public.rpd_signed_documents enable row level security;
revoke all on public.rpd_signed_documents from public, anon, authenticated;
grant select on public.rpd_signed_documents to authenticated;
grant insert (rpd_request_id, storage_path, original_name, mime_type, size_bytes), delete
on public.rpd_signed_documents to authenticated;
grant usage, select on sequence public.rpd_signed_documents_id_seq to authenticated;

create policy rpd_signed_documents_read on public.rpd_signed_documents for select to authenticated
using (dfri_private.has_role(array['operator', 'finance', 'admin']));

create policy rpd_signed_documents_insert on public.rpd_signed_documents for insert to authenticated
with check (
  created_by = (select auth.uid())
  and split_part(storage_path, '/', 1) = (select auth.uid())::text
  and dfri_private.has_role(array['operator', 'finance', 'admin'])
  and exists (
    select 1 from public.rpd_requests request
    where request.id = rpd_signed_documents.rpd_request_id and request.status = 'APPROVED'
  )
);

create policy rpd_signed_documents_delete on public.rpd_signed_documents for delete to authenticated
using (
  dfri_private.has_role(array['operator', 'finance', 'admin'])
  and (created_by = (select auth.uid()) or dfri_private.has_role(array['admin']))
);

create function dfri_private.guard_rpd_signed_document() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare
  actor uuid := auth.uid();
begin
  if not dfri_private.has_role(array['operator', 'finance', 'admin'])
    or new.created_by is distinct from actor
    or split_part(new.storage_path, '/', 1) <> actor::text then
    raise exception 'Hanya operator, Tim Keuangan, atau admin yang dapat mengunggah dokumen RPD bertanda tangan.';
  end if;
  if not exists (
    select 1 from public.rpd_requests request
    where request.id = new.rpd_request_id and request.status = 'APPROVED'
  ) then
    raise exception 'Dokumen bertanda tangan hanya dapat diunggah untuk RPD yang sudah disetujui.';
  end if;
  new.created_at := statement_timestamp();
  return new;
end
$$;
revoke all on function dfri_private.guard_rpd_signed_document() from public, anon, authenticated;
create trigger guard_rpd_signed_document before insert on public.rpd_signed_documents
for each row execute function dfri_private.guard_rpd_signed_document();

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('rpd-signed-documents', 'rpd-signed-documents', false, 10485760, array['application/pdf', 'image/jpeg', 'image/png', 'image/webp']::text[])
on conflict (id) do update
set public = false,
    file_size_limit = 10485760,
    allowed_mime_types = array['application/pdf', 'image/jpeg', 'image/png', 'image/webp']::text[];

-- Staff read files that belong to a document row. The uploader also sees their own files that
-- have no row (yet, or any more) and admins see the whole bucket: storage deletes and upload
-- responses must be able to read the object, otherwise removed rows would leave orphan files.
drop policy if exists rpd_signed_documents_storage_read on storage.objects;
create policy rpd_signed_documents_storage_read on storage.objects for select to authenticated
using (
  bucket_id = 'rpd-signed-documents'
  and dfri_private.has_role(array['operator', 'finance', 'admin'])
  and (
    exists (
      select 1 from public.rpd_signed_documents document
      where document.storage_path = storage.objects.name
    )
    or ((storage.foldername(name))[1] = (select auth.uid())::text
      and not exists (
        select 1 from public.rpd_signed_documents document
        where document.storage_path = storage.objects.name
      ))
    or dfri_private.has_role(array['admin'])
  )
);

drop policy if exists rpd_signed_documents_storage_insert on storage.objects;
create policy rpd_signed_documents_storage_insert on storage.objects for insert to authenticated
with check (
  bucket_id = 'rpd-signed-documents'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and dfri_private.has_role(array['operator', 'finance', 'admin'])
);

-- An uploader may remove their own file once its database row is gone (or if the row was never
-- written); admins may remove any file in the bucket.
drop policy if exists rpd_signed_documents_storage_delete on storage.objects;
create policy rpd_signed_documents_storage_delete on storage.objects for delete to authenticated
using (
  bucket_id = 'rpd-signed-documents'
  and (
    ((storage.foldername(name))[1] = (select auth.uid())::text
      and dfri_private.has_role(array['operator', 'finance', 'admin'])
      and not exists (
        select 1 from public.rpd_signed_documents document
        where document.storage_path = storage.objects.name
      ))
    or dfri_private.has_role(array['admin'])
  )
);

do $$
begin
  if not exists (
    select 1 from pg_catalog.pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'rpd_signed_documents'
  ) then
    alter publication supabase_realtime add table public.rpd_signed_documents;
  end if;
end;
$$;

commit;

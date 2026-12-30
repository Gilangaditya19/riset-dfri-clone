begin;

-- Periset mengunggah sendiri dokumen RPD yang sudah ditandatangani Kepala Pusat Riset di halaman
-- "Pengajuan RPD". Periset hanya melihat dan mengunggah dokumen untuk RPD miliknya (periset yang
-- ditautkan ke akunnya) yang sudah disetujui, dan hanya dapat menghapus dokumen yang ia unggah
-- sendiri. Centang TTD di rpd_signature_status tetap dicatat operator, Tim Keuangan, atau admin.
-- Requires 202612230006_rpd_signed_documents.sql.

create function dfri_private.own_rpd_request(p_request_id bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.rpd_requests request
    join public.researchers r on r.id = request.researcher_id
    join public.profiles p on p.id = r.profile_id
    where request.id = p_request_id
      and r.profile_id = (select auth.uid())
      and p.role = 'researcher'
  )
$$;
revoke all on function dfri_private.own_rpd_request(bigint) from public, anon, authenticated;
grant execute on function dfri_private.own_rpd_request(bigint) to authenticated;

drop policy rpd_signed_documents_read on public.rpd_signed_documents;
create policy rpd_signed_documents_read on public.rpd_signed_documents for select to authenticated
using (
  dfri_private.has_role(array['operator', 'finance', 'admin'])
  or dfri_private.own_rpd_request(rpd_request_id)
);

drop policy rpd_signed_documents_insert on public.rpd_signed_documents;
create policy rpd_signed_documents_insert on public.rpd_signed_documents for insert to authenticated
with check (
  created_by = (select auth.uid())
  and split_part(storage_path, '/', 1) = (select auth.uid())::text
  and (dfri_private.has_role(array['operator', 'finance', 'admin']) or dfri_private.own_rpd_request(rpd_request_id))
  and exists (
    select 1 from public.rpd_requests request
    where request.id = rpd_signed_documents.rpd_request_id and request.status = 'APPROVED'
  )
);

drop policy rpd_signed_documents_delete on public.rpd_signed_documents;
create policy rpd_signed_documents_delete on public.rpd_signed_documents for delete to authenticated
using (
  dfri_private.has_role(array['admin'])
  or (created_by = (select auth.uid())
    and (dfri_private.has_role(array['operator', 'finance', 'admin']) or dfri_private.own_rpd_request(rpd_request_id)))
);

create or replace function dfri_private.guard_rpd_signed_document() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare
  actor uuid := auth.uid();
begin
  if not (dfri_private.has_role(array['operator', 'finance', 'admin']) or dfri_private.own_rpd_request(new.rpd_request_id))
    or new.created_by is distinct from actor
    or split_part(new.storage_path, '/', 1) <> actor::text then
    raise exception 'Dokumen RPD bertanda tangan hanya dapat diunggah oleh pengelola atau periset pemilik RPD.';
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

-- Berkas: pengelola tetap seperti sebelumnya. Periset membaca berkas yang barisnya milik RPD-nya, serta
-- berkas di foldernya sendiri yang belum (atau tidak lagi) punya baris, agar unggah dan hapus berhasil.
drop policy if exists rpd_signed_documents_storage_read on storage.objects;
create policy rpd_signed_documents_storage_read on storage.objects for select to authenticated
using (
  bucket_id = 'rpd-signed-documents'
  and (
    dfri_private.has_role(array['admin'])
    or (dfri_private.has_role(array['operator', 'finance', 'admin', 'researcher'])
      and (storage.foldername(name))[1] = (select auth.uid())::text
      and not exists (
        select 1 from public.rpd_signed_documents document
        where document.storage_path = storage.objects.name
      ))
    or exists (
      select 1 from public.rpd_signed_documents document
      where document.storage_path = storage.objects.name
        and (dfri_private.has_role(array['operator', 'finance', 'admin']) or dfri_private.own_rpd_request(document.rpd_request_id))
    )
  )
);

drop policy if exists rpd_signed_documents_storage_insert on storage.objects;
create policy rpd_signed_documents_storage_insert on storage.objects for insert to authenticated
with check (
  bucket_id = 'rpd-signed-documents'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and dfri_private.has_role(array['operator', 'finance', 'admin', 'researcher'])
);

drop policy if exists rpd_signed_documents_storage_delete on storage.objects;
create policy rpd_signed_documents_storage_delete on storage.objects for delete to authenticated
using (
  bucket_id = 'rpd-signed-documents'
  and (
    ((storage.foldername(name))[1] = (select auth.uid())::text
      and dfri_private.has_role(array['operator', 'finance', 'admin', 'researcher'])
      and not exists (
        select 1 from public.rpd_signed_documents document
        where document.storage_path = storage.objects.name
      ))
    or dfri_private.has_role(array['admin'])
  )
);

commit;

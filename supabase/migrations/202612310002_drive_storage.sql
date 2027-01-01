begin;

-- Google Drive (akun Google lewat OAuth, atau Shared Drive instansi lewat akun layanan) menjadi penyimpanan
-- utama invoice dan tanda terima pembelian, serta arsip Kwitansi & Rekap. Edge Function drive-storage memegang
-- kredensial Google; browser tidak pernah memegangnya. Struktur folder: TA › Pusat Riset › Periset › RPD › Barang, dan
-- TA › Pusat Riset › Periset › RPD › Kwitansi & Rekap. Selama Drive belum dipasang, upload tetap ke Supabase Storage.

-- Dokumen pembelian dapat disimpan di Supabase Storage (lama) atau Google Drive.
alter table public.purchase_documents
  add column storage_provider text not null default 'supabase' check (storage_provider in ('supabase', 'drive')),
  add column drive_file_id text,
  add column drive_url text;
alter table public.purchase_documents alter column storage_path drop not null;
alter table public.purchase_documents drop constraint purchase_documents_storage_path_check;
alter table public.purchase_documents add constraint purchase_documents_storage_location check (
  (storage_provider = 'supabase' and storage_path is not null
    and storage_path ~ '^[0-9a-fA-F-]{36}/[A-Za-z0-9._-]+\.(pdf|jpg|png|webp)$'
    and drive_file_id is null and drive_url is null)
  or (storage_provider = 'drive' and storage_path is null
    and drive_file_id ~ '^[A-Za-z0-9_-]{10,200}$'
    and (drive_url is null or drive_url ~ '^https://(drive|docs)\.google\.com/'))
);
create unique index purchase_documents_drive_file_idx on public.purchase_documents (drive_file_id) where drive_file_id is not null;
-- Kolom Drive tidak diberi hak insert/update untuk authenticated: dokumen Drive hanya dicatat oleh Edge Function
-- (service role) lewat record_drive_purchase_document dan move_purchase_document_to_drive.

-- Pengelola barang berdasarkan akun tertentu (bukan sesi), untuk pencatatan oleh Edge Function.
create function dfri_private.manages_purchase_item_as(p_actor uuid, p_purchase_item_id bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.profiles p
    join public.purchase_items item on item.id = p_purchase_item_id
    left join public.researchers r on r.id = item.researcher_id
    where p.id = p_actor
      and (p.role in ('admin', 'operator', 'ketua_divisi', 'finance')
        or (p.role = 'pic' and p.pic_pusat_riset_id is not null and p.pic_pusat_riset_id = r.pusat_riset_id))
  )
$$;
revoke all on function dfri_private.manages_purchase_item_as(uuid, bigint) from public, anon, authenticated;

create or replace function dfri_private.guard_purchase_document() returns trigger
language plpgsql set search_path = '' as $$
declare
  actor uuid := auth.uid();
begin
  if new.storage_provider = 'drive' then
    -- Hanya Edge Function yang dapat mengisi kolom Drive; pengunggahnya tetap harus pengelola barang itu.
    if new.created_by is null or not dfri_private.manages_purchase_item_as(new.created_by, new.purchase_item_id) then
      raise exception 'Dokumen pembelian tidak dapat disimpan oleh akun ini.';
    end if;
    return new;
  end if;
  if not (dfri_private.has_role(array['operator', 'admin'])
      or (dfri_private.has_role(array['pic']) and exists (
        select 1 from public.purchase_items item
        where item.id = new.purchase_item_id and dfri_private.pic_researcher(item.researcher_id)
      )))
    or new.created_by is distinct from actor
    or new.storage_path is null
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

-- Folder Drive yang sudah dibuat, dengan kunci berbasis id (nama folder mengikuti data saat dibuat).
-- Hanya Edge Function (service role) yang membaca dan menulisnya.
create table public.drive_folders (
  key text primary key check (length(key) between 1 and 300),
  folder_id text not null check (folder_id ~ '^[A-Za-z0-9_-]{10,200}$'),
  name text not null,
  created_at timestamptz not null default statement_timestamp()
);
alter table public.drive_folders enable row level security;
revoke all on public.drive_folders from public, anon, authenticated;

-- Arsip Kwitansi & Rekap di Drive per ajuan RPD; file yang sama ditimpa saat diunduh ulang.
create table public.purchase_kwitansi_files (
  rpd_request_id bigint not null references public.rpd_requests (id) on delete cascade,
  file_name text not null check (file_name ~ '^[A-Za-z0-9 .,#&()_-]{1,150}\.xlsx$'),
  drive_file_id text not null check (drive_file_id ~ '^[A-Za-z0-9_-]{10,200}$'),
  drive_url text check (drive_url is null or drive_url ~ '^https://(drive|docs)\.google\.com/'),
  updated_by uuid references public.profiles (id),
  updated_at timestamptz not null default statement_timestamp(),
  primary key (rpd_request_id, file_name)
);
alter table public.purchase_kwitansi_files enable row level security;
revoke all on public.purchase_kwitansi_files from public, anon, authenticated;
grant select on public.purchase_kwitansi_files to authenticated;
-- Terlihat oleh akun yang dapat melihat barang pembelian ajuan itu (RLS purchase_items: pengelola, PIC, Kapus).
create policy purchase_kwitansi_files_read on public.purchase_kwitansi_files for select to authenticated
using (exists (
  select 1 from public.purchase_items item
  where item.rpd_request_id = purchase_kwitansi_files.rpd_request_id
));

create function dfri_private.drive_name(p_value text) returns text
language sql immutable set search_path = '' as $$
  select coalesce(nullif(left(btrim(regexp_replace(coalesce(p_value, ''), '[[:cntrl:]]+', ' ', 'g')), 150), ''), 'Tanpa Nama')
$$;
revoke all on function dfri_private.drive_name(text) from public, anon, authenticated;

-- Rantai folder TA › Pusat Riset › Periset › RPD (› Barang bila p_purchase_item_id diisi), dari atas ke bawah.
create function dfri_private.drive_folder_chain(p_request_id bigint, p_purchase_item_id bigint default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  request public.rpd_requests;
  researcher public.researchers;
  item public.purchase_items;
  v_year text;
  v_center_id bigint;
  v_center text;
  v_position bigint;
  base text;
  chain jsonb;
begin
  select * into request from public.rpd_requests where id = p_request_id;
  if not found then
    raise exception 'Ajuan RPD tidak ditemukan.';
  end if;
  select * into researcher from public.researchers where id = request.researcher_id;
  select coalesce(p.fiscal_year::text, 'Tanpa TA') into v_year from public.periset p where p.id = request.proposal_id;
  v_year := coalesce(v_year, 'Tanpa TA');
  v_center_id := researcher.pusat_riset_id;
  select c.name into v_center from public.pusat_riset c where c.id = v_center_id;
  base := 'ta:' || v_year;
  chain := jsonb_build_array(jsonb_build_object('key', base, 'name', dfri_private.drive_name('TA ' || v_year)));
  base := base || '/c:' || coalesce(v_center_id::text, '0');
  chain := chain || jsonb_build_object('key', base, 'name', dfri_private.drive_name(coalesce(v_center, 'Tanpa Pusat Riset')));
  base := base || '/r:' || request.researcher_id;
  chain := chain || jsonb_build_object('key', base, 'name', dfri_private.drive_name(
    case when nullif(btrim(coalesce(researcher.kode, '')), '') is null then researcher.name
      else researcher.kode || ' - ' || researcher.name end));
  base := base || '/rpd:' || request.id;
  chain := chain || jsonb_build_object('key', base, 'name', 'RPD #' || request.id);
  if p_purchase_item_id is not null then
    select * into item from public.purchase_items where id = p_purchase_item_id and rpd_request_id = request.id;
    if not found then
      raise exception 'Barang pembelian tidak ditemukan pada ajuan RPD ini.';
    end if;
    select entry.position into v_position
    from jsonb_array_elements(request.items) with ordinality as entry(value, position)
    where entry.value ->> 'item_id' = item.rpd_item_id;
    chain := chain || jsonb_build_object('key', base || '/i:' || item.id, 'name', dfri_private.drive_name(
      lpad(coalesce(v_position, 0)::text, 2, '0') || ' ' || coalesce(item.item_snapshot ->> 'item_name', 'Barang')));
  end if;
  return chain;
end
$$;
revoke all on function dfri_private.drive_folder_chain(bigint, bigint) from public, anon, authenticated;

-- Dipanggil Edge Function dengan sesi pemanggil sebelum upload: memeriksa hak, lalu memberi rantai folder
-- dan awalan nama file. Invoice pesanan yang batal hanya boleh menempel pada pembatalan barang yang sama.
create function public.purchase_drive_target(p_purchase_item_id bigint, p_document_type text, p_cancellation_id bigint default null)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  item public.purchase_items;
  cancellation public.purchase_cancellations;
  prefix text;
begin
  select * into item from public.purchase_items where id = p_purchase_item_id;
  if not found or not (
    dfri_private.has_role(array['operator', 'admin'])
    or (dfri_private.has_role(array['pic']) and dfri_private.pic_researcher(item.researcher_id))
  ) then
    raise exception 'Barang pembelian tidak ditemukan atau tidak dapat dikelola akun ini.';
  end if;
  if p_document_type is null or p_document_type not in ('INVOICE', 'TANDA_TERIMA') then
    raise exception 'Pilih jenis dokumen yang valid.';
  end if;
  prefix := case p_document_type when 'INVOICE' then 'Invoice' else 'Tanda Terima' end;
  if p_cancellation_id is not null then
    select * into cancellation from public.purchase_cancellations
    where id = p_cancellation_id and purchase_item_id = item.id;
    if not found or p_document_type <> 'INVOICE' then
      raise exception 'Invoice pembatalan harus menempel pada pembatalan barang yang sama.';
    end if;
    prefix := 'Invoice batal ' || to_char(cancellation.cancelled_at at time zone 'Asia/Jakarta', 'DD-MM-YYYY');
  end if;
  return jsonb_build_object('folders', dfri_private.drive_folder_chain(item.rpd_request_id, item.id), 'file_prefix', prefix);
end
$$;
revoke all on function public.purchase_drive_target(bigint, text, bigint) from public, anon, authenticated;
grant execute on function public.purchase_drive_target(bigint, text, bigint) to authenticated;

-- Folder Kwitansi & Rekap satu ajuan; hanya pengelola pembelian (bukan Kapus) yang menyimpan ke Drive.
create function public.purchase_drive_request_target(p_request_id bigint)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  request public.rpd_requests;
begin
  select * into request from public.rpd_requests where id = p_request_id;
  if not found or not (
    dfri_private.has_role(array['operator', 'admin'])
    or (dfri_private.has_role(array['pic']) and dfri_private.pic_researcher(request.researcher_id))
  ) then
    raise exception 'Ajuan RPD tidak ditemukan atau tidak dapat dikelola akun ini.';
  end if;
  return jsonb_build_object('folders', dfri_private.drive_folder_chain(request.id)
    || jsonb_build_object('key', 'kwitansi:' || request.id, 'name', 'Kwitansi & Rekap'));
end
$$;
revoke all on function public.purchase_drive_request_target(bigint) from public, anon, authenticated;
grant execute on function public.purchase_drive_request_target(bigint) to authenticated;

-- Fungsi berikut hanya untuk Edge Function (service role).
create function public.record_drive_purchase_document(
  p_actor uuid, p_purchase_item_id bigint, p_document_type text, p_cancellation_id bigint,
  p_drive_file_id text, p_drive_url text, p_original_name text, p_mime_type text, p_size_bytes bigint
)
returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  new_id bigint;
begin
  insert into public.purchase_documents (purchase_item_id, document_type, cancellation_id, storage_provider, storage_path,
    drive_file_id, drive_url, original_name, mime_type, size_bytes, created_by)
  values (p_purchase_item_id, p_document_type, p_cancellation_id, 'drive', null,
    p_drive_file_id, p_drive_url, p_original_name, p_mime_type, p_size_bytes, p_actor)
  returning id into new_id;
  return new_id;
end
$$;
revoke all on function public.record_drive_purchase_document(uuid, bigint, text, bigint, text, text, text, text, bigint) from public, anon, authenticated;
grant execute on function public.record_drive_purchase_document(uuid, bigint, text, bigint, text, text, text, text, bigint) to service_role;

create function public.purchase_drive_target_service(p_purchase_item_id bigint, p_cancellation_id bigint, p_document_type text)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  item public.purchase_items;
  cancelled_at timestamptz;
begin
  select * into item from public.purchase_items where id = p_purchase_item_id;
  if not found then
    raise exception 'Barang pembelian tidak ditemukan.';
  end if;
  if p_cancellation_id is not null then
    select c.cancelled_at into cancelled_at from public.purchase_cancellations c where c.id = p_cancellation_id;
  end if;
  return jsonb_build_object('folders', dfri_private.drive_folder_chain(item.rpd_request_id, item.id),
    'file_prefix', case
      when cancelled_at is not null then 'Invoice batal ' || to_char(cancelled_at at time zone 'Asia/Jakarta', 'DD-MM-YYYY')
      when p_document_type = 'INVOICE' then 'Invoice' else 'Tanda Terima' end);
end
$$;
revoke all on function public.purchase_drive_target_service(bigint, bigint, text) from public, anon, authenticated;
grant execute on function public.purchase_drive_target_service(bigint, bigint, text) to service_role;

-- Memindahkan dokumen lama dari Supabase Storage ke Drive; mengembalikan path lama untuk dihapus dari Storage.
create function public.move_purchase_document_to_drive(p_document_id bigint, p_storage_path text, p_drive_file_id text, p_drive_url text)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  old_path text;
begin
  update public.purchase_documents
  set storage_provider = 'drive', storage_path = null, drive_file_id = p_drive_file_id, drive_url = p_drive_url
  where id = p_document_id and storage_provider = 'supabase' and storage_path = p_storage_path
  returning p_storage_path into old_path;
  return old_path;
end
$$;
revoke all on function public.move_purchase_document_to_drive(bigint, text, text, text) from public, anon, authenticated;
grant execute on function public.move_purchase_document_to_drive(bigint, text, text, text) to service_role;

grant select, insert, update, delete on public.drive_folders, public.purchase_kwitansi_files to service_role;
grant select, update on public.purchase_documents to service_role;

commit;

begin;

-- Role PIC (keputusan 28-29 Des 2026): pemegang periset di SATU pusat riset; satu pusat riset boleh punya
-- beberapa PIC. PIC membaca seluruh proposal, periset, dan transaksi yang sudah diajukan (dashboard
-- anggaran, hanya baca). Untuk periset di pusat risetnya (researchers.pusat_riset_id), PIC dapat:
--   * menambah, mengubah, dan menghapus data periset;
--   * memverifikasi transaksi periset (setujui/tolak), seperti akun berakses penuh;
--   * membuat dan mengubah ajuan RPD atas nama periset, serta menyetujui atau menolaknya;
--   * mengelola Rekap Pembelian (ambil RPD disetujui, ubah status, unggah dokumen);
--   * melihat dan memverifikasi ajuan SPPD.
-- Persetujuan satu tahap: PIC atau operator, mana yang lebih dulu. Operator dan akun berakses penuh lain
-- tetap dapat melakukan semua itu untuk semua pusat riset.

alter table public.profiles drop constraint profiles_role_check;
alter table public.profiles
  add constraint profiles_role_check
  check (role in ('operator', 'ketua_divisi', 'researcher', 'program', 'finance', 'admin', 'pic'));
alter table public.profiles
  add column pic_pusat_riset_id bigint references public.pusat_riset (id) on delete restrict,
  add constraint profiles_pic_center_check check ((role = 'pic') = (pic_pusat_riset_id is not null));
create index profiles_pic_pusat_riset_id_idx on public.profiles (pic_pusat_riset_id) where pic_pusat_riset_id is not null;

create function dfri_private.pic_center() returns bigint
language sql stable security definer set search_path = '' as $$
  select p.pic_pusat_riset_id from public.profiles p where p.id = (select auth.uid()) and p.role = 'pic'
$$;
create function dfri_private.pic_researcher(p_researcher_id bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.researchers r
    where r.id = p_researcher_id and r.pusat_riset_id = dfri_private.pic_center()
  )
$$;
revoke all on function dfri_private.pic_center(), dfri_private.pic_researcher(bigint) from public, anon, authenticated;
grant execute on function dfri_private.pic_center(), dfri_private.pic_researcher(bigint) to authenticated;

-- Dashboard anggaran: PIC membaca seluruh proposal, periset, transaksi yang sudah diajukan, nama akun
-- (pengaju dan pemeriksa transaksi), dan Direktori Tim Program. Perubahan tetap dibatasi pusat risetnya.
create policy periset_pic_read on public.periset for select to authenticated
using (dfri_private.pic_center() is not null);
create policy researchers_pic_read on public.researchers for select to authenticated
using (dfri_private.pic_center() is not null);
create policy transactions_pic_read on public.transactions for select to authenticated
using (status <> 'DRAFT' and dfri_private.pic_center() is not null);
create policy profiles_pic_read on public.profiles for select to authenticated
using (dfri_private.pic_center() is not null);
create policy tim_program_people_pic_read on public.tim_program_people for select to authenticated
using (dfri_private.pic_center() is not null);

-- Data periset pusat riset PIC. Periset tidak dapat dipindahkan ke pusat riset lain oleh PIC; tautan akun
-- (profile_id) tetap hanya lewat Kelola Akun.
create policy researchers_pic_insert on public.researchers for insert to authenticated
with check (pusat_riset_id = dfri_private.pic_center());
create policy researchers_pic_update on public.researchers for update to authenticated
using (pusat_riset_id = dfri_private.pic_center())
with check (pusat_riset_id = dfri_private.pic_center());
create policy researchers_pic_delete on public.researchers for delete to authenticated
using (pusat_riset_id = dfri_private.pic_center());
-- check_researcher_pagu mengunci proposal dengan UPDATE periset. Sebagai invoker, UPDATE itu tidak mengenai
-- baris apa pun bagi akun tanpa hak ubah proposal (PIC), sehingga pagu proposal terbaca kosong dan batas
-- total pagu periset terlewati. Sebagai security definer, kunci dan batasnya berlaku untuk semua akun.
alter function dfri_private.check_researcher_pagu() security definer;

-- Verifikasi transaksi periset pusat riset PIC (menunggu -> disetujui/ditolak, disetujui -> ditolak).
create policy transactions_pic_review on public.transactions for update to authenticated
using (status in ('PENDING', 'APPROVED') and researcher_id is not null and dfri_private.pic_researcher(researcher_id))
with check (status in ('APPROVED', 'REJECTED') and researcher_id is not null and dfri_private.pic_researcher(researcher_id));

-- check_transaction (202612280002) dengan pemeriksa PIC.
create or replace function dfri_private.check_transaction() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  actor_role text;
  full_access boolean := false;
  pic_reviewer boolean := false;
  reviewing boolean := false;
  ceiling bigint;
  lines jsonb;
  line_ceiling bigint;
  committed numeric;
  line_committed numeric;
  researcher_pagu bigint;
  researcher_committed numeric;
begin
  if tg_op = 'UPDATE' and new.periset_id is distinct from old.periset_id
    and not (new.transaction_kind = 'DEBET' and new.periset_id is null
      or old.transaction_kind = 'DEBET' and old.periset_id is null and new.transaction_kind = 'KREDIT') then
    raise check_violation using message = 'Proposal transaksi tidak dapat diganti.';
  end if;

  if actor is not null then
    select role into actor_role from public.profiles where id = actor;
    full_access := coalesce(actor_role in ('admin', 'operator', 'ketua_divisi', 'finance'), false);
    -- PIC memverifikasi transaksi periset di pusat risetnya dengan aturan yang sama.
    pic_reviewer := coalesce(actor_role = 'pic' and tg_op = 'UPDATE' and old.researcher_id is not null
      and new.researcher_id is not distinct from old.researcher_id
      and dfri_private.pic_researcher(old.researcher_id), false);
    reviewing := (full_access or pic_reviewer) and tg_op = 'UPDATE'
      and ((old.status = 'PENDING' and new.status in ('APPROVED', 'REJECTED'))
        or (old.status = 'APPROVED' and new.status = 'REJECTED'));
    if reviewing then
      if old.created_by = actor then
        raise exception 'Pengguna tidak dapat memverifikasi transaksi yang diajukannya sendiri.';
      end if;
      if (to_jsonb(new) - array['status', 'reviewer_note']) is distinct from (to_jsonb(old) - array['status', 'reviewer_note']) then
        raise exception 'Pemeriksa hanya dapat mengubah status dan catatan verifikasi.';
      end if;
      new.reviewer_note := nullif(btrim(new.reviewer_note, E' \t\n\r'), '');
      if new.status = 'REJECTED' and new.reviewer_note is null then raise exception 'Catatan penolakan wajib diisi.'; end if;
      new.verified_by := actor;
      new.verified_at := statement_timestamp();
    elsif full_access then
      if new.created_by <> actor or new.status not in ('DRAFT', 'PENDING')
        or new.reviewer_note is distinct from (case when tg_op = 'UPDATE' then old.reviewer_note else null end) then
        raise exception 'Pengguna hanya dapat menyimpan draf atau mengajukan transaksi.' ;
      end if;
      if tg_op = 'UPDATE' and (old.status not in ('DRAFT', 'PENDING', 'REJECTED') or
        (old.status = 'REJECTED' and new.status <> 'PENDING')) then
        raise exception 'Transaksi tidak dapat diedit.';
      end if;
      new.reviewer_note := null;
      new.verified_by := null;
      new.verified_at := null;
    else
      raise exception 'Peran tidak memiliki akses.';
    end if;
  end if;

  if new.transaction_kind = 'KREDIT' and new.procurement_method is null
    and (tg_op = 'INSERT' or (full_access and not reviewing)) then
    raise exception 'Pilih metode pengadaan.';
  end if;

  if new.transaction_kind = 'DEBET' then
    return new;
  end if;

  if new.researcher_id is null and (tg_op = 'INSERT' or old.transaction_kind = 'DEBET') then
    raise check_violation using message = 'Pilih periset untuk transaksi kredit.';
  end if;

  if new.researcher_id is not null then
    select r.pagu into researcher_pagu from public.researchers r where r.id = new.researcher_id for update;
    if not found then raise exception 'Data periset tidak ditemukan.'; end if;
  end if;

  select total_fund, budget_items into ceiling, lines from public.periset where id = new.periset_id for update;
  if not found then raise exception 'Data periset tidak ditemukan.'; end if;

  select x.amount into line_ceiling from jsonb_to_recordset(lines) as x(id bigint, amount bigint) where x.id = new.budget_item_id;
  if not found then raise exception 'Pilih pos anggaran yang valid.'; end if;
  if new.status <> 'REJECTED' then
    select coalesce(sum(t.amount), 0), coalesce(sum(t.amount) filter (where t.budget_item_id = new.budget_item_id), 0)
    into committed, line_committed from public.transactions t
    where t.periset_id = new.periset_id and t.id <> new.id and t.transaction_kind = 'KREDIT' and t.status in ('APPROVED', 'PENDING');
    if new.amount > least(ceiling - committed, line_ceiling - line_committed) then
      raise exception 'Nominal melebihi sisa anggaran yang tersedia.';
    end if;
    if new.researcher_id is not null then
      select coalesce(sum(t.amount), 0) into researcher_committed from public.transactions t
      where t.researcher_id = new.researcher_id and t.id <> new.id and t.transaction_kind = 'KREDIT' and t.status in ('APPROVED', 'PENDING');
      if new.amount > researcher_pagu - researcher_committed then
        raise check_violation using message = 'Nominal melebihi sisa pagu periset.';
      end if;
    end if;
  end if;
  return new;
end
$$;

-- Ajuan RPD periset pusat riset PIC. Draf yang dibuat orang lain tetap tidak terlihat.
create policy rpd_requests_pic_read on public.rpd_requests for select to authenticated
using (dfri_private.pic_researcher(researcher_id) and (status <> 'DRAFT' or created_by = (select auth.uid())));
create policy rpd_requests_pic_create on public.rpd_requests for insert to authenticated
with check (
  created_by = (select auth.uid())
  and status in ('DRAFT', 'PENDING')
  and dfri_private.pic_researcher(researcher_id)
);
create policy rpd_requests_pic_manage on public.rpd_requests for update to authenticated
using (dfri_private.pic_researcher(researcher_id) and (status <> 'DRAFT' or created_by = (select auth.uid())))
with check (dfri_private.pic_researcher(researcher_id) and status in ('DRAFT', 'PENDING'));
create policy rpd_requests_pic_review on public.rpd_requests for update to authenticated
using (status = 'PENDING' and dfri_private.pic_researcher(researcher_id))
with check (status in ('APPROVED', 'REJECTED') and dfri_private.pic_researcher(researcher_id));
create policy rpd_requests_pic_delete_draft on public.rpd_requests for delete to authenticated
using (status = 'DRAFT' and created_by = (select auth.uid()) and dfri_private.pic_researcher(researcher_id));

-- guard_rpd_request: PIC diperlakukan seperti operator untuk periset di pusat risetnya. Gambar barang
-- yang diunggah PIC ada di foldernya sendiri; gambar yang sudah ada di ajuan boleh dipertahankan.
create or replace function dfri_private.guard_rpd_request() returns trigger
language plpgsql set search_path = '' as $$
declare
  actor uuid := auth.uid();
  staff boolean := dfri_private.has_role(array['operator', 'admin']);
  pic boolean := dfri_private.has_role(array['pic']) and dfri_private.pic_researcher(new.researcher_id)
    and (tg_op = 'INSERT' or dfri_private.pic_researcher(old.researcher_id));
  previous_items jsonb := case when tg_op = 'UPDATE' then old.items else '[]'::jsonb end;
  item_count integer;
  valid_items boolean;
begin
  if jsonb_typeof(new.items) is distinct from 'array' or jsonb_array_length(new.items) = 0 then
    raise exception 'Tambahkan minimal satu barang RPD.';
  end if;
  select count(*), coalesce(bool_and(
    coalesce(length(btrim(item.item_name)) between 1 and 200, false)
    and coalesce(length(btrim(item.technical_specification)) between 1 and 2000, false)
    and coalesce(length(btrim(item.brand_type)) between 1 and 200, false)
    and coalesce(length(btrim(item.justification)) between 1 and 2000, false)
    and coalesce(item.quantity > 0 and item.quantity <= 1000000000, false)
    and coalesce(length(btrim(item.unit)) between 1 and 40, false)
    and coalesce(item.estimated_unit_price between 1 and 9007199254740991, false)
    and coalesce(round(item.quantity * item.estimated_unit_price) between 1 and 9007199254740991, false)
    and coalesce(length(btrim(item.receiving_location)) between 1 and 500, false)
    and (item.reference_url is null or item.reference_url = '' or item.reference_url ~* '^https?://')
    and (item.image_path is null or item.image_path = '' or (
      item.image_path ~ '^[0-9a-fA-F-]{36}/[A-Za-z0-9._-]+$'
      and (staff
        or split_part(item.image_path, '/', 1) = actor::text
        or (pic and previous_items @> jsonb_build_array(jsonb_build_object('image_path', item.image_path))))
    ))
  ), false)
  into item_count, valid_items
  from jsonb_to_recordset(new.items) as item(
    item_id text, item_name text, image_path text, technical_specification text,
    brand_type text, justification text, quantity numeric, unit text,
    estimated_unit_price bigint, receiving_location text, reference_url text
  );
  if item_count = 0 or not valid_items
    or item_count <> (select count(distinct item.item_id) from jsonb_to_recordset(new.items) as item(item_id text))
    or exists (select 1 from jsonb_to_recordset(new.items) as item(item_id text) where item.item_id is null or item.item_id = '') then
    raise exception 'Periksa kembali nama, spesifikasi, jumlah, satuan, harga, lokasi, dan tautan barang RPD.';
  end if;
  if not exists (
    select 1 from public.researchers r
    where r.id = new.researcher_id and r.proposal_id = new.proposal_id
  ) then
    raise exception 'Periset dan proposal RPD tidak cocok.';
  end if;
  if tg_op = 'INSERT' then
    if not (staff or pic or dfri_private.has_role(array['researcher']))
      or new.created_by is distinct from actor
      or new.status not in ('DRAFT', 'PENDING') then
      raise exception 'Peran ini tidak dapat membuat ajuan RPD.';
    end if;
    if dfri_private.has_role(array['researcher']) and not exists (
      select 1 from public.researchers r
      where r.id = new.researcher_id and r.profile_id = actor
    ) then
      raise exception 'Periset hanya dapat membuat ajuan RPD miliknya.';
    end if;
    new.version := 1;
    new.updated_at := statement_timestamp();
    return new;
  end if;
  if (staff or pic) and new.status in ('APPROVED', 'REJECTED') then
    if old.status <> 'PENDING'
      or (to_jsonb(new) - array['status', 'reviewer_note', 'reviewed_by', 'reviewed_at', 'version', 'updated_at'])
        is distinct from
        (to_jsonb(old) - array['status', 'reviewer_note', 'reviewed_by', 'reviewed_at', 'version', 'updated_at']) then
      raise exception 'Operator/PIC hanya dapat memverifikasi ajuan RPD yang menunggu.';
    end if;
    new.reviewer_note := nullif(btrim(new.reviewer_note), '');
    if new.status = 'REJECTED' and new.reviewer_note is null then
      raise exception 'Catatan penolakan wajib diisi.';
    end if;
    new.reviewed_by := actor;
    new.reviewed_at := statement_timestamp();
  elsif staff or pic then
    if new.created_by is distinct from old.created_by
      or new.researcher_id is distinct from old.researcher_id
      or new.proposal_id is distinct from old.proposal_id
      or new.status not in ('DRAFT', 'PENDING')
      or (old.status = 'DRAFT' and new.status not in ('DRAFT', 'PENDING'))
      or (old.status <> 'DRAFT' and new.status <> 'PENDING') then
      raise exception 'Operator/PIC hanya dapat mengubah isi ajuan dan mengirimkannya untuk verifikasi.';
    end if;
    new.reviewer_note := null;
    new.reviewed_by := null;
    new.reviewed_at := null;
  elsif dfri_private.has_role(array['researcher']) then
    if new.created_by is distinct from old.created_by
      or new.researcher_id is distinct from old.researcher_id
      or new.proposal_id is distinct from old.proposal_id
      or not exists (
        select 1 from public.researchers r
        where r.id = old.researcher_id and r.profile_id = actor
      )
      or (old.status = 'DRAFT' and new.status not in ('DRAFT', 'PENDING'))
      or (old.status <> 'DRAFT' and new.status <> 'PENDING') then
      raise exception 'Periset hanya dapat mengubah ajuan RPD untuk datanya.';
    end if;
    new.reviewer_note := null;
    new.reviewed_by := null;
    new.reviewed_at := null;
  else
    raise exception 'Peran tidak memiliki akses ke ajuan RPD.';
  end if;
  new.version := old.version + 1;
  new.updated_at := statement_timestamp();
  return new;
end
$$;

-- Gambar barang RPD: PIC mengunggah ke foldernya sendiri dan melihat gambar di ajuan pusat risetnya.
create policy rpd_images_pic_insert on storage.objects for insert to authenticated
with check (
  bucket_id = 'rpd-images'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and dfri_private.pic_center() is not null
);
create policy rpd_images_pic_read on storage.objects for select to authenticated
using (
  bucket_id = 'rpd-images'
  and dfri_private.pic_center() is not null
  and exists (
    select 1 from public.rpd_requests request
    where dfri_private.pic_researcher(request.researcher_id)
      and request.items @> jsonb_build_array(jsonb_build_object('image_path', objects.name))
  )
);

-- Rekap Pembelian periset pusat riset PIC.
create policy purchase_items_pic_read on public.purchase_items for select to authenticated
using (dfri_private.pic_researcher(researcher_id));
create policy purchase_items_pic_insert on public.purchase_items for insert to authenticated
with check (
  created_by = (select auth.uid())
  and dfri_private.pic_researcher(researcher_id)
  and exists (
    select 1 from public.rpd_requests request
    where request.id = purchase_items.rpd_request_id
      and request.researcher_id = purchase_items.researcher_id
      and request.proposal_id = purchase_items.proposal_id
      and request.status = 'APPROVED'
  )
);
create policy purchase_items_pic_update on public.purchase_items for update to authenticated
using (dfri_private.pic_researcher(researcher_id))
with check (dfri_private.pic_researcher(researcher_id));

create or replace function dfri_private.guard_purchase_item() returns trigger
language plpgsql set search_path = '' as $$
declare
  actor uuid := auth.uid();
  manager boolean := dfri_private.has_role(array['operator', 'admin'])
    or (dfri_private.has_role(array['pic']) and dfri_private.pic_researcher(new.researcher_id));
begin
  if tg_op = 'INSERT' then
    if not manager
      or new.created_by is distinct from actor
      or new.status <> 'BELUM_DIBELI' then
      raise exception 'Hanya operator/admin/PIC yang dapat membuat rekap pembelian.';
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
  if not manager
    or (to_jsonb(new) - array['status', 'purchased_at', 'purchased_by', 'version', 'updated_at'])
      is distinct from
      (to_jsonb(old) - array['status', 'purchased_at', 'purchased_by', 'version', 'updated_at']) then
    raise exception 'Hanya operator/admin/PIC yang dapat mengubah status pembelian.';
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

create policy purchase_documents_pic_read on public.purchase_documents for select to authenticated
using (exists (
  select 1 from public.purchase_items item
  where item.id = purchase_documents.purchase_item_id and dfri_private.pic_researcher(item.researcher_id)
));
create policy purchase_documents_pic_insert on public.purchase_documents for insert to authenticated
with check (
  created_by = (select auth.uid())
  and split_part(storage_path, '/', 1) = (select auth.uid())::text
  and exists (
    select 1 from public.purchase_items item
    where item.id = purchase_documents.purchase_item_id and dfri_private.pic_researcher(item.researcher_id)
  )
);
create policy purchase_documents_pic_delete on public.purchase_documents for delete to authenticated
using (
  created_by = (select auth.uid())
  and exists (
    select 1 from public.purchase_items item
    where item.id = purchase_documents.purchase_item_id and dfri_private.pic_researcher(item.researcher_id)
  )
);

create or replace function dfri_private.guard_purchase_document() returns trigger
language plpgsql set search_path = '' as $$
declare
  actor uuid := auth.uid();
begin
  if not (dfri_private.has_role(array['operator', 'admin'])
      or (dfri_private.has_role(array['pic']) and exists (
        select 1 from public.purchase_items item
        where item.id = new.purchase_item_id and dfri_private.pic_researcher(item.researcher_id)
      )))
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

create policy purchase_documents_storage_pic_insert on storage.objects for insert to authenticated
with check (
  bucket_id = 'purchase-documents'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and dfri_private.pic_center() is not null
);
create policy purchase_documents_storage_pic_read on storage.objects for select to authenticated
using (
  bucket_id = 'purchase-documents'
  and dfri_private.pic_center() is not null
  and (
    exists (
      select 1 from public.purchase_documents document
      join public.purchase_items item on item.id = document.purchase_item_id
      where document.storage_path = objects.name and dfri_private.pic_researcher(item.researcher_id)
    )
    or ((storage.foldername(name))[1] = (select auth.uid())::text
      and not exists (select 1 from public.purchase_documents document where document.storage_path = objects.name))
  )
);
create policy purchase_documents_storage_pic_delete on storage.objects for delete to authenticated
using (
  bucket_id = 'purchase-documents'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and dfri_private.pic_center() is not null
  and not exists (select 1 from public.purchase_documents document where document.storage_path = objects.name)
);

-- Ambil RPD disetujui ke Rekap Pembelian (satu ajuan; sinkron per periset dan global sudah dipensiunkan).
-- RLS membatasi PIC pada ajuan dan periset pusat risetnya.
create or replace function public.sync_purchase_items_for_request(p_request_id bigint) returns integer
language plpgsql set search_path = '' as $$
declare
  inserted_count integer;
begin
  if not dfri_private.has_role(array['operator', 'admin', 'pic']) then
    raise exception 'Hanya operator/admin/PIC yang dapat mengambil RPD ke rekap pembelian.';
  end if;
  if p_request_id is null or p_request_id <= 0 or not exists (
    select 1 from public.rpd_requests where id = p_request_id and status = 'APPROVED'
  ) then
    raise exception 'Pilih ajuan RPD yang sudah disetujui.';
  end if;
  with new_rows as (
    insert into public.purchase_items
      (rpd_request_id, researcher_id, proposal_id, rpd_item_id, item_snapshot)
    select request.id, request.researcher_id, request.proposal_id,
           item.value ->> 'item_id', item.value
    from public.rpd_requests request
    cross join lateral jsonb_array_elements(request.items) as item(value)
    where request.id = p_request_id and request.status = 'APPROVED'
    on conflict (rpd_request_id, rpd_item_id) do nothing
    returning 1
  )
  select count(*) into inserted_count from new_rows;
  return inserted_count;
end
$$;

-- Ajuan SPPD periset pusat riset PIC: dibaca (tanpa draf) dan diverifikasi.
create policy sppd_requests_pic_read on public.sppd_requests for select to authenticated
using (status <> 'DRAFT' and dfri_private.pic_researcher(researcher_id));
create policy sppd_requests_pic_review on public.sppd_requests for update to authenticated
using (status = 'PENDING' and dfri_private.pic_researcher(researcher_id))
with check (status in ('APPROVED', 'REJECTED') and dfri_private.pic_researcher(researcher_id));

-- guard_sppd_request (202612230007): PIC memverifikasi ajuan periset pusat risetnya seperti operator,
-- tetapi tidak membuat atau mengubah isi ajuan SPPD.
create or replace function dfri_private.guard_sppd_request() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare
  actor uuid := auth.uid();
  reviewer boolean := dfri_private.has_role(array['operator', 'admin'])
    or (tg_op = 'UPDATE' and dfri_private.has_role(array['pic']) and dfri_private.pic_researcher(old.researcher_id));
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

  if reviewer and new.status in ('APPROVED', 'REJECTED') then
    if old.status <> 'PENDING'
      or (to_jsonb(new) - array['status', 'reviewer_note', 'reviewed_by', 'reviewed_at', 'version', 'updated_at'])
        is distinct from
        (to_jsonb(old) - array['status', 'reviewer_note', 'reviewed_by', 'reviewed_at', 'version', 'updated_at']) then
      raise exception 'Operator/PIC hanya dapat memverifikasi ajuan SPPD yang menunggu, tanpa mengubah isinya.';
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

-- Kelola Akun: role PIC dan pusat risetnya.
drop function public.list_accounts();
create function public.list_accounts()
returns table (id uuid, email text, display_name text, role text, created_at timestamptz,
  last_sign_in_at timestamptz, disabled boolean, researcher_id bigint, pic_pusat_riset_id bigint)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  if not dfri_private.has_role(array['admin', 'operator']) then
    raise exception 'Hanya akun berakses penuh yang dapat melihat daftar akun.' using errcode = '42501';
  end if;
  return query
  select u.id, u.email::text, p.display_name, p.role, u.created_at, u.last_sign_in_at,
    (u.deleted_at is not null or coalesce(u.banned_until > now(), false)),
    (select min(r.id) from public.researchers r where r.profile_id = u.id),
    p.pic_pusat_riset_id
  from auth.users u
  left join public.profiles p on p.id = u.id
  where not coalesce(u.is_anonymous, false)
  order by p.role is not null, lower(coalesce(p.display_name, u.email::text)), u.id;
end
$$;
revoke all on function public.list_accounts() from public, anon, authenticated;
grant execute on function public.list_accounts() to authenticated;

drop function public.set_account_role(uuid, text, text, bigint);
create function public.set_account_role(p_user uuid, p_role text, p_display_name text,
  p_researcher_id bigint default null, p_pusat_riset_id bigint default null)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  v_name text := nullif(btrim(p_display_name, E' \t\n\r'), '');
  linked uuid;
begin
  if actor is null or not dfri_private.has_role(array['admin', 'operator']) then
    raise exception 'Hanya akun berakses penuh yang dapat mengatur akun.' using errcode = '42501';
  end if;
  if p_user = actor then
    raise exception 'Role akun Anda sendiri tidak dapat diubah. Minta akun berakses penuh lain untuk mengubahnya.';
  end if;
  if p_role is null or p_role not in ('admin', 'operator', 'ketua_divisi', 'finance', 'program', 'researcher', 'pic') then
    raise exception 'Pilih role yang valid.';
  end if;
  if v_name is null then raise exception 'Isi nama tampilan akun.'; end if;
  if length(v_name) > 120 then raise exception 'Nama tampilan maksimal 120 karakter.'; end if;
  perform 1 from auth.users u
  where u.id = p_user and u.deleted_at is null and not coalesce(u.banned_until > now(), false)
    and not coalesce(u.is_anonymous, false);
  if not found then raise exception 'Akun tidak ditemukan atau sudah dinonaktifkan.'; end if;
  if p_role = 'pic' then
    if p_pusat_riset_id is null then raise exception 'Pilih pusat riset yang dipegang PIC.'; end if;
    perform 1 from public.pusat_riset c where c.id = p_pusat_riset_id;
    if not found then raise exception 'Pusat riset tidak ditemukan.'; end if;
  elsif p_pusat_riset_id is not null then
    raise exception 'Hanya akun PIC yang memegang pusat riset.';
  end if;
  if p_researcher_id is not null then
    if p_role <> 'researcher' then
      raise exception 'Hanya akun periset yang dapat ditautkan ke data periset.';
    end if;
    select r.profile_id into linked from public.researchers r where r.id = p_researcher_id for update;
    if not found then raise exception 'Data periset tidak ditemukan.'; end if;
    if linked is not null and linked <> p_user then
      raise exception 'Data periset ini sudah ditautkan ke akun lain. Lepas dulu tautannya dari akun tersebut.';
    end if;
  end if;

  insert into public.profiles (id, role, display_name, pic_pusat_riset_id) values (p_user, p_role, v_name, p_pusat_riset_id)
  on conflict (id) do update set role = excluded.role, display_name = excluded.display_name,
    pic_pusat_riset_id = excluded.pic_pusat_riset_id;
  update public.researchers set profile_id = null
  where profile_id = p_user and id is distinct from p_researcher_id;
  if p_researcher_id is not null then
    update public.researchers set profile_id = p_user where id = p_researcher_id and profile_id is distinct from p_user;
  end if;
end
$$;
revoke all on function public.set_account_role(uuid, text, text, bigint, bigint) from public, anon, authenticated;
grant execute on function public.set_account_role(uuid, text, text, bigint, bigint) to authenticated;

commit;

begin;

-- Role Kepala Pusat Riset (keputusan 30 Des 2026): Kapus hanya melihat keuangan pusat risetnya sendiri,
-- bukan seluruh pusat riset. Pusat risetnya adalah pusat_riset.head_profile_id (satu akun satu pusat riset,
-- 202612300004_kapus_profile.sql), diatur dari Kelola Akun. Untuk periset di pusat risetnya, Kapus dapat:
--   * melihat dashboard, proposal, periset, transaksi, ajuan RPD, status TTD RPD, Rekap Pembelian, dan SPPD;
--   * memverifikasi transaksi (setujui/tolak), ajuan RPD (termasuk tanda dapat dibeli dan modal/bahan),
--     dan ajuan SPPD, seperti PIC;
--   * mengisi data penanda tangan pusat risetnya (nama, NIP, jabatan, pangkat, kota) dan kontaknya.
-- Kapus tidak mengubah data periset, tidak membuat ajuan RPD atau SPPD, dan tidak mengelola pembelian.
-- Ketua Divisi tetap berakses penuh. Akun Ketua Divisi yang sudah ditautkan sebagai Kepala Pusat Riset
-- (202612300004) diubah menjadi Kapus.

alter table public.profiles drop constraint profiles_role_check;
alter table public.profiles
  add constraint profiles_role_check
  check (role in ('operator', 'ketua_divisi', 'researcher', 'program', 'finance', 'admin', 'pic', 'kapus'));

update public.profiles p set role = 'kapus'
where p.role = 'ketua_divisi'
  and exists (select 1 from public.pusat_riset c where c.head_profile_id = p.id);

create function dfri_private.kapus_center() returns bigint
language sql stable security definer set search_path = '' as $$
  select c.id from public.pusat_riset c
  join public.profiles p on p.id = c.head_profile_id
  where p.id = (select auth.uid()) and p.role = 'kapus'
$$;
create function dfri_private.kapus_researcher(p_researcher_id bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.researchers r
    where r.id = p_researcher_id and r.pusat_riset_id = dfri_private.kapus_center()
  )
$$;
-- Proposal pusat riset Kapus: pusat riset tercantum di proposal atau ada periset pusat riset itu di dalamnya.
create function dfri_private.kapus_proposal(p_periset_id bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select dfri_private.kapus_center() is not null and (
    exists (select 1 from public.periset s where s.id = p_periset_id and dfri_private.kapus_center() = any (s.pusat_riset_ids))
    or exists (
      select 1 from public.researchers r
      where r.proposal_id = p_periset_id and r.pusat_riset_id = dfri_private.kapus_center()
    )
  )
$$;
-- Nama akun yang terlihat oleh Kapus: akun pengelola (pengaju dan pemeriksa) dan periset pusat risetnya.
create function dfri_private.kapus_profile(p_profile_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select dfri_private.kapus_center() is not null and (
    exists (select 1 from public.profiles p where p.id = p_profile_id and p.role <> 'researcher')
    or exists (
      select 1 from public.researchers r
      where r.profile_id = p_profile_id and r.pusat_riset_id = dfri_private.kapus_center()
    )
  )
$$;
revoke all on function dfri_private.kapus_center(), dfri_private.kapus_researcher(bigint),
  dfri_private.kapus_proposal(bigint), dfri_private.kapus_profile(uuid) from public, anon, authenticated;
grant execute on function dfri_private.kapus_center(), dfri_private.kapus_researcher(bigint),
  dfri_private.kapus_proposal(bigint), dfri_private.kapus_profile(uuid) to authenticated;

-- Baca: hanya data pusat riset Kapus.
create policy periset_kapus_read on public.periset for select to authenticated
using (dfri_private.kapus_proposal(id));
create policy researchers_kapus_read on public.researchers for select to authenticated
using (pusat_riset_id = dfri_private.kapus_center());
create policy transactions_kapus_read on public.transactions for select to authenticated
using (status <> 'DRAFT' and (
  dfri_private.kapus_researcher(researcher_id)
  or (researcher_id is null and dfri_private.kapus_proposal(periset_id))
));
create policy profiles_kapus_read on public.profiles for select to authenticated
using (dfri_private.kapus_profile(id));

-- Verifikasi transaksi periset pusat riset Kapus (menunggu -> disetujui/ditolak, disetujui -> ditolak).
create policy transactions_kapus_review on public.transactions for update to authenticated
using (status in ('PENDING', 'APPROVED') and researcher_id is not null and dfri_private.kapus_researcher(researcher_id))
with check (status in ('APPROVED', 'REJECTED') and researcher_id is not null and dfri_private.kapus_researcher(researcher_id));

-- check_transaction (202612290002) dengan pemeriksa Kapus.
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
    -- PIC dan Kepala Pusat Riset memverifikasi transaksi periset di pusat risetnya dengan aturan yang sama.
    pic_reviewer := coalesce(actor_role in ('pic', 'kapus') and tg_op = 'UPDATE' and old.researcher_id is not null
      and new.researcher_id is not distinct from old.researcher_id
      and (dfri_private.pic_researcher(old.researcher_id) or dfri_private.kapus_researcher(old.researcher_id)), false);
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

-- Ajuan RPD: Kapus membaca ajuan yang sudah diajukan, menyimpan tanda barang, dan memverifikasinya.
create policy rpd_requests_kapus_read on public.rpd_requests for select to authenticated
using (status <> 'DRAFT' and dfri_private.kapus_researcher(researcher_id));
create policy rpd_requests_kapus_review on public.rpd_requests for update to authenticated
using (status = 'PENDING' and dfri_private.kapus_researcher(researcher_id))
with check (status in ('PENDING', 'APPROVED', 'REJECTED') and dfri_private.kapus_researcher(researcher_id));

-- guard_rpd_request (202612300003) dengan Kapus: tanda barang dan keputusan verifikasi saja.
create or replace function dfri_private.guard_rpd_request() returns trigger
language plpgsql set search_path = '' as $$
declare
  actor uuid := auth.uid();
  staff boolean := dfri_private.has_role(array['operator', 'admin']);
  pic boolean := dfri_private.has_role(array['pic']) and dfri_private.pic_researcher(new.researcher_id)
    and (tg_op = 'INSERT' or dfri_private.pic_researcher(old.researcher_id));
  -- Kepala Pusat Riset hanya menandai barang dan memverifikasi ajuan periset pusat risetnya.
  kapus boolean := tg_op = 'UPDATE' and dfri_private.has_role(array['kapus'])
    and dfri_private.kapus_researcher(old.researcher_id) and dfri_private.kapus_researcher(new.researcher_id);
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
        or ((pic or kapus) and previous_items @> jsonb_build_array(jsonb_build_object('image_path', item.image_path))))
    ))
    and (item.output_description is null or length(item.output_description) <= 2000)
    and (item.output_image_path is null or item.output_image_path = '' or (
      item.output_image_path ~ '^[0-9a-fA-F-]{36}/[A-Za-z0-9._-]+$'
      and (staff
        or split_part(item.output_image_path, '/', 1) = actor::text
        or ((pic or kapus) and previous_items @> jsonb_build_array(jsonb_build_object('output_image_path', item.output_image_path))))
    ))
  ), false)
  into item_count, valid_items
  from jsonb_to_recordset(new.items) as item(
    item_id text, item_name text, image_path text, technical_specification text,
    brand_type text, justification text, quantity numeric, unit text,
    estimated_unit_price bigint, receiving_location text, reference_url text,
    output_description text, output_image_path text
  );
  if item_count = 0 or not valid_items
    or item_count <> (select count(distinct item.item_id) from jsonb_to_recordset(new.items) as item(item_id text))
    or exists (select 1 from jsonb_to_recordset(new.items) as item(item_id text) where item.item_id is null or item.item_id = '') then
    raise exception 'Periksa kembali nama, spesifikasi, jumlah, satuan, harga, lokasi, tautan, dan keluaran barang RPD.';
  end if;
  if exists (
    select 1 from jsonb_array_elements(new.items) as item(value)
    where coalesce(jsonb_typeof(item.value -> 'purchasable'), 'null') not in ('boolean', 'null')
      or (coalesce(jsonb_typeof(item.value -> 'category'), 'null') <> 'null'
        and item.value ->> 'category' not in ('modal', 'bahan'))
  ) then
    raise exception 'Tanda barang RPD tidak valid: dapat dibeli harus ya/tidak, jenis harus modal atau bahan.';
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
    if not (staff or pic) then
      new.items := dfri_private.rpd_items_keep_marks(new.items, '[]'::jsonb);
    end if;
    new.version := 1;
    new.updated_at := statement_timestamp();
    return new;
  end if;
  if (staff or pic or kapus) and new.status in ('APPROVED', 'REJECTED') then
    if old.status <> 'PENDING'
      or (to_jsonb(new) - array['status', 'reviewer_note', 'reviewed_by', 'reviewed_at', 'version', 'updated_at', 'items'])
        is distinct from
        (to_jsonb(old) - array['status', 'reviewer_note', 'reviewed_by', 'reviewed_at', 'version', 'updated_at', 'items'])
      or dfri_private.rpd_items_core(new.items) is distinct from dfri_private.rpd_items_core(old.items) then
      raise exception 'Operator/PIC/Kepala Pusat Riset hanya dapat memverifikasi ajuan RPD yang menunggu.';
    end if;
    if new.status = 'APPROVED' and not exists (
      select 1 from jsonb_array_elements(new.items) as item(value)
      where item.value -> 'purchasable' is distinct from 'false'::jsonb
    ) then
      raise exception 'Tandai minimal satu barang dapat dibeli sebelum menyetujui ajuan RPD.';
    end if;
    new.reviewer_note := nullif(btrim(new.reviewer_note), '');
    if new.status = 'REJECTED' and new.reviewer_note is null then
      raise exception 'Catatan penolakan wajib diisi.';
    end if;
    new.reviewed_by := actor;
    new.reviewed_at := statement_timestamp();
  elsif kapus and not (staff or pic) then
    -- Menyimpan tanda barang tanpa keputusan: hanya tanda (dapat dibeli, modal/bahan) yang boleh berubah.
    if old.status <> 'PENDING' or new.status <> 'PENDING'
      or (to_jsonb(new) - array['version', 'updated_at', 'items']) is distinct from (to_jsonb(old) - array['version', 'updated_at', 'items'])
      or dfri_private.rpd_items_core(new.items) is distinct from dfri_private.rpd_items_core(old.items) then
      raise exception 'Kepala Pusat Riset hanya dapat menandai barang dan memverifikasi ajuan RPD yang menunggu.';
    end if;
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
    new.items := dfri_private.rpd_items_keep_marks(new.items, old.items);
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

create policy rpd_images_kapus_read on storage.objects for select to authenticated
using (
  bucket_id = 'rpd-images'
  and dfri_private.kapus_center() is not null
  and exists (
    select 1 from public.rpd_requests request
    where request.status <> 'DRAFT'
      and dfri_private.kapus_researcher(request.researcher_id)
      and dfri_private.rpd_items_use_image(request.items, objects.name)
  )
);

-- Status tanda tangan dan dokumen RPD bertanda tangan pusat riset Kapus (hanya baca).
create policy rpd_signature_status_kapus_read on public.rpd_signature_status for select to authenticated
using (exists (
  select 1 from public.rpd_requests request
  where request.id = rpd_signature_status.rpd_request_id and dfri_private.kapus_researcher(request.researcher_id)
));
create policy rpd_signed_documents_kapus_read on public.rpd_signed_documents for select to authenticated
using (exists (
  select 1 from public.rpd_requests request
  where request.id = rpd_signed_documents.rpd_request_id and dfri_private.kapus_researcher(request.researcher_id)
));
create policy rpd_signed_documents_storage_kapus_read on storage.objects for select to authenticated
using (
  bucket_id = 'rpd-signed-documents'
  and dfri_private.kapus_center() is not null
  and exists (
    select 1 from public.rpd_signed_documents document
    join public.rpd_requests request on request.id = document.rpd_request_id
    where document.storage_path = objects.name and dfri_private.kapus_researcher(request.researcher_id)
  )
);

-- Rekap Pembelian pusat riset Kapus (hanya baca).
create policy purchase_items_kapus_read on public.purchase_items for select to authenticated
using (dfri_private.kapus_researcher(researcher_id));
create policy purchase_documents_kapus_read on public.purchase_documents for select to authenticated
using (exists (
  select 1 from public.purchase_items item
  where item.id = purchase_documents.purchase_item_id and dfri_private.kapus_researcher(item.researcher_id)
));
create policy purchase_documents_storage_kapus_read on storage.objects for select to authenticated
using (
  bucket_id = 'purchase-documents'
  and dfri_private.kapus_center() is not null
  and exists (
    select 1 from public.purchase_documents document
    join public.purchase_items item on item.id = document.purchase_item_id
    where document.storage_path = objects.name and dfri_private.kapus_researcher(item.researcher_id)
  )
);

-- SPPD: Kapus membaca dan memverifikasi ajuan periset pusat risetnya.
create policy sppd_requests_kapus_read on public.sppd_requests for select to authenticated
using (status <> 'DRAFT' and dfri_private.kapus_researcher(researcher_id));
create policy sppd_requests_kapus_review on public.sppd_requests for update to authenticated
using (status = 'PENDING' and dfri_private.kapus_researcher(researcher_id))
with check (status in ('APPROVED', 'REJECTED') and dfri_private.kapus_researcher(researcher_id));

-- guard_sppd_request (202612290002) dengan pemeriksa Kapus.
create or replace function dfri_private.guard_sppd_request() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare
  actor uuid := auth.uid();
  reviewer boolean := dfri_private.has_role(array['operator', 'admin'])
    or (tg_op = 'UPDATE' and dfri_private.has_role(array['pic']) and dfri_private.pic_researcher(old.researcher_id))
    or (tg_op = 'UPDATE' and dfri_private.has_role(array['kapus']) and dfri_private.kapus_researcher(old.researcher_id));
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
      raise exception 'Operator/PIC/Kepala Pusat Riset hanya dapat memverifikasi ajuan SPPD yang menunggu, tanpa mengubah isinya.';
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

-- Kapus mengisi data penanda tangan pusat risetnya, tetapi tidak mengganti nama, kode, atau akun kepalanya.
create policy pusat_riset_kapus_update on public.pusat_riset for update to authenticated
using (id = dfri_private.kapus_center())
with check (id = dfri_private.kapus_center());

create function dfri_private.guard_pusat_riset_kapus() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  allowed text[] := array['head_name', 'head_nip', 'head_title', 'head_rank', 'signature_city'];
begin
  if exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'kapus')
    and (to_jsonb(new) - allowed) is distinct from (to_jsonb(old) - allowed) then
    raise exception 'Kepala Pusat Riset hanya dapat mengubah data penanda tangan pusat risetnya.';
  end if;
  return new;
end
$$;
revoke all on function dfri_private.guard_pusat_riset_kapus() from public, anon, authenticated;
create trigger guard_pusat_riset_kapus before update on public.pusat_riset
for each row execute function dfri_private.guard_pusat_riset_kapus();

-- Akun kepala pusat riset harus berperan Kapus (202612300004 memakai Ketua Divisi).
create or replace function dfri_private.check_pusat_riset_head() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.head_profile_id is not distinct from (case when tg_op = 'UPDATE' then old.head_profile_id end) then
    return new;
  end if;
  if new.head_profile_id is not null and not exists (
    select 1 from public.profiles p where p.id = new.head_profile_id and p.role = 'kapus'
  ) then
    raise exception 'Akun kepala pusat riset harus berperan Kepala Pusat Riset.';
  end if;
  return new;
end
$$;

-- Kelola Akun: role Kapus dengan pusat riset yang dipimpinnya.
create or replace function public.set_account_role(p_user uuid, p_role text, p_display_name text,
  p_researcher_id bigint default null, p_pusat_riset_id bigint default null)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  v_name text := nullif(btrim(p_display_name, E' \t\n\r'), '');
  linked uuid;
  current_head uuid;
begin
  if actor is null or not dfri_private.has_role(array['admin', 'operator']) then
    raise exception 'Hanya akun berakses penuh yang dapat mengatur akun.' using errcode = '42501';
  end if;
  if p_user = actor then
    raise exception 'Role akun Anda sendiri tidak dapat diubah. Minta akun berakses penuh lain untuk mengubahnya.';
  end if;
  if p_role is null or p_role not in ('admin', 'operator', 'ketua_divisi', 'finance', 'program', 'researcher', 'pic', 'kapus') then
    raise exception 'Pilih role yang valid.';
  end if;
  if v_name is null then raise exception 'Isi nama tampilan akun.'; end if;
  if length(v_name) > 120 then raise exception 'Nama tampilan maksimal 120 karakter.'; end if;
  perform 1 from auth.users u
  where u.id = p_user and u.deleted_at is null and not coalesce(u.banned_until > now(), false)
    and not coalesce(u.is_anonymous, false);
  if not found then raise exception 'Akun tidak ditemukan atau sudah dinonaktifkan.'; end if;
  if p_role in ('pic', 'kapus') then
    if p_pusat_riset_id is null then
      raise exception '%', case when p_role = 'pic' then 'Pilih pusat riset yang dipegang PIC.'
        else 'Pilih pusat riset yang dipimpin Kepala Pusat Riset.' end;
    end if;
    select c.head_profile_id into current_head from public.pusat_riset c where c.id = p_pusat_riset_id for update;
    if not found then raise exception 'Pusat riset tidak ditemukan.'; end if;
    if p_role = 'kapus' and current_head is not null and current_head <> p_user then
      raise exception 'Pusat riset ini sudah memiliki akun Kepala Pusat Riset. Ubah dulu role akun tersebut.';
    end if;
  elsif p_pusat_riset_id is not null then
    raise exception 'Hanya akun PIC dan Kepala Pusat Riset yang memegang pusat riset.';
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

  insert into public.profiles (id, role, display_name, pic_pusat_riset_id)
  values (p_user, p_role, v_name, case when p_role = 'pic' then p_pusat_riset_id end)
  on conflict (id) do update set role = excluded.role, display_name = excluded.display_name,
    pic_pusat_riset_id = excluded.pic_pusat_riset_id;
  -- Kepala Pusat Riset ditautkan lewat pusat_riset.head_profile_id; role lain melepas tautannya.
  update public.pusat_riset set head_profile_id = null
  where head_profile_id = p_user and (p_role <> 'kapus' or id <> p_pusat_riset_id);
  if p_role = 'kapus' then
    update public.pusat_riset set head_profile_id = p_user
    where id = p_pusat_riset_id and head_profile_id is distinct from p_user;
  end if;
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

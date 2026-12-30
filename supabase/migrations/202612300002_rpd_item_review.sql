-- Penandaan barang RPD saat verifikasi (operator/admin/PIC):
--   purchasable: true/false, apakah barang dapat dibeli (kosong = belum ditandai, dianggap dapat dibeli);
--   category: 'modal' atau 'bahan' (kosong = belum ditandai).
-- Tanda disimpan di setiap barang pada rpd_requests.items. Periset tidak dapat mengubahnya:
-- saat periset menyimpan ajuan, tanda dari versi sebelumnya dipertahankan per item_id.

create or replace function dfri_private.rpd_items_core(items jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select coalesce(jsonb_agg((item.value - 'purchasable' - 'category') order by item.ordinality), '[]'::jsonb)
  from jsonb_array_elements(items) with ordinality as item(value, ordinality)
$$;

create or replace function dfri_private.rpd_items_keep_marks(new_items jsonb, old_items jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select coalesce(jsonb_agg(
    (item.value - 'purchasable' - 'category') || coalesce((
      select jsonb_strip_nulls(jsonb_build_object(
        'purchasable', previous.value -> 'purchasable', 'category', previous.value -> 'category'))
      from jsonb_array_elements(old_items) as previous(value)
      where previous.value ->> 'item_id' = item.value ->> 'item_id'
      limit 1
    ), '{}'::jsonb)
    order by item.ordinality), '[]'::jsonb)
  from jsonb_array_elements(new_items) with ordinality as item(value, ordinality)
$$;

-- guard_rpd_request (202612290002): ditambah validasi dan perlindungan tanda barang.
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
  if (staff or pic) and new.status in ('APPROVED', 'REJECTED') then
    if old.status <> 'PENDING'
      or (to_jsonb(new) - array['status', 'reviewer_note', 'reviewed_by', 'reviewed_at', 'version', 'updated_at', 'items'])
        is distinct from
        (to_jsonb(old) - array['status', 'reviewer_note', 'reviewed_by', 'reviewed_at', 'version', 'updated_at', 'items'])
      or dfri_private.rpd_items_core(new.items) is distinct from dfri_private.rpd_items_core(old.items) then
      raise exception 'Operator/PIC hanya dapat memverifikasi ajuan RPD yang menunggu.';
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

-- Rekap Pembelian (202612290002): barang yang ditandai tidak dapat dibeli tidak diambil.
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
      and item.value -> 'purchasable' is distinct from 'false'::jsonb
    on conflict (rpd_request_id, rpd_item_id) do nothing
    returning 1
  )
  select count(*) into inserted_count from new_rows;
  return inserted_count;
end
$$;

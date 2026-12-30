-- Keluaran / peruntukan barang RPD (opsional, per barang):
--   output_description: untuk apa barang dipakai dalam hasil akhir penelitian (maks. 2000 karakter);
--   output_image_path: foto sketsa peruntukan, disimpan di bucket rpd-images seperti gambar barang.
-- Guard memvalidasi keduanya; policy gambar RPD kini juga mengenali output_image_path.

-- Benar bila path dipakai sebagai gambar barang atau sketsa keluaran di daftar barang.
create or replace function dfri_private.rpd_items_use_image(items jsonb, path text) returns boolean
language sql immutable set search_path = '' as $$
  select items @> jsonb_build_array(jsonb_build_object('image_path', path))
    or items @> jsonb_build_array(jsonb_build_object('output_image_path', path))
$$;

-- guard_rpd_request (202612300002): ditambah validasi keluaran barang.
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
    and (item.output_description is null or length(item.output_description) <= 2000)
    and (item.output_image_path is null or item.output_image_path = '' or (
      item.output_image_path ~ '^[0-9a-fA-F-]{36}/[A-Za-z0-9._-]+$'
      and (staff
        or split_part(item.output_image_path, '/', 1) = actor::text
        or (pic and previous_items @> jsonb_build_array(jsonb_build_object('output_image_path', item.output_image_path))))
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

-- Policy gambar RPD (202612170001, 202612170002, 202612230004, 202612290002, 202612220005):
-- sama seperti sebelumnya, tetapi sketsa keluaran diperlakukan seperti gambar barang.
drop policy if exists rpd_images_read on storage.objects;
create policy rpd_images_read on storage.objects for select to authenticated
using (
  bucket_id = 'rpd-images'
  and (
    (storage.foldername(name))[1] = (select auth.uid())::text
    or dfri_private.has_role(array['operator', 'admin'])
    or exists (
      select 1
      from public.rpd_requests request
      join public.researchers r on r.id = request.researcher_id
      where r.profile_id = (select auth.uid())
        and dfri_private.rpd_items_use_image(request.items, storage.objects.name)
    )
  )
);

drop policy if exists rpd_images_delete on storage.objects;
create policy rpd_images_delete on storage.objects for delete to authenticated
using (
  bucket_id = 'rpd-images'
  and (
    (
      (storage.foldername(name))[1] = (select auth.uid())::text
      and not exists (
        select 1 from public.rpd_requests request
        where request.status = 'APPROVED'
          and dfri_private.rpd_items_use_image(request.items, storage.objects.name)
      )
    )
    or dfri_private.has_role(array['operator', 'admin'])
  )
);

drop policy if exists rpd_images_finance_read on storage.objects;
create policy rpd_images_finance_read on storage.objects for select to authenticated
using (
  bucket_id = 'rpd-images'
  and dfri_private.has_role(array['finance'])
  and exists (
    select 1 from public.rpd_requests request
    where request.status <> 'DRAFT'
      and dfri_private.rpd_items_use_image(request.items, storage.objects.name)
  )
);

drop policy if exists rpd_images_pic_read on storage.objects;
create policy rpd_images_pic_read on storage.objects for select to authenticated
using (
  bucket_id = 'rpd-images'
  and dfri_private.pic_center() is not null
  and exists (
    select 1 from public.rpd_requests request
    where dfri_private.pic_researcher(request.researcher_id)
      and dfri_private.rpd_items_use_image(request.items, objects.name)
  )
);

drop policy if exists purchase_rpd_images_finance_read on storage.objects;
create policy purchase_rpd_images_finance_read on storage.objects for select to authenticated
using (
  bucket_id = 'rpd-images'
  and dfri_private.has_role(array['finance'])
  and exists (
    select 1 from public.purchase_items item
    where item.item_snapshot ->> 'image_path' = storage.objects.name
      or item.item_snapshot ->> 'output_image_path' = storage.objects.name
  )
);

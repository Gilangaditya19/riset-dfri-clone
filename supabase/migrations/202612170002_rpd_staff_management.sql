begin;

grant update (researcher_id, proposal_id, items, status, reviewer_note)
on public.rpd_requests to authenticated;

drop policy rpd_requests_create on public.rpd_requests;
create policy rpd_requests_create on public.rpd_requests for insert to authenticated
with check (
  created_by = (select auth.uid())
  and status in ('DRAFT', 'PENDING')
  and (
    dfri_private.has_role(array['operator', 'admin'])
    or (
      dfri_private.has_role(array['researcher'])
      and exists (
        select 1 from public.researchers r
        where r.id = rpd_requests.researcher_id
          and r.proposal_id = rpd_requests.proposal_id
          and r.profile_id = (select auth.uid())
      )
    )
  )
  and exists (
    select 1 from public.researchers r
    where r.id = rpd_requests.researcher_id
      and r.proposal_id = rpd_requests.proposal_id
  )
);

drop policy rpd_requests_researcher_update on public.rpd_requests;
create policy rpd_requests_researcher_update on public.rpd_requests for update to authenticated
using (
  dfri_private.has_role(array['researcher'])
  and exists (
    select 1 from public.researchers r
    where r.id = rpd_requests.researcher_id
      and r.profile_id = (select auth.uid())
  )
)
with check (
  status in ('DRAFT', 'PENDING')
  and dfri_private.has_role(array['researcher'])
  and exists (
    select 1 from public.researchers r
    where r.id = rpd_requests.researcher_id
      and r.profile_id = (select auth.uid())
  )
);

create policy rpd_requests_staff_manage on public.rpd_requests for update to authenticated
using (dfri_private.has_role(array['operator', 'admin']))
with check (
  dfri_private.has_role(array['operator', 'admin'])
  and status in ('DRAFT', 'PENDING')
);

drop policy rpd_requests_staff_review on public.rpd_requests;
create policy rpd_requests_staff_review on public.rpd_requests for update to authenticated
using (
  status = 'PENDING'
  and dfri_private.has_role(array['operator', 'admin'])
)
with check (
  status in ('APPROVED', 'REJECTED')
  and dfri_private.has_role(array['operator', 'admin'])
);

create or replace function dfri_private.guard_rpd_request() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare
  actor uuid := auth.uid();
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
      and (dfri_private.has_role(array['operator', 'admin'])
        or split_part(item.image_path, '/', 1) = actor::text)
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
    if not (dfri_private.has_role(array['researcher', 'operator', 'admin']))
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

  if dfri_private.has_role(array['operator', 'admin'])
    and new.status in ('APPROVED', 'REJECTED') then
    if old.status <> 'PENDING'
      or (to_jsonb(new) - array['status', 'reviewer_note', 'reviewed_by', 'reviewed_at', 'version', 'updated_at'])
        is distinct from
        (to_jsonb(old) - array['status', 'reviewer_note', 'reviewed_by', 'reviewed_at', 'version', 'updated_at']) then
      raise exception 'Operator hanya dapat memverifikasi ajuan RPD yang menunggu.';
    end if;
    new.reviewer_note := nullif(btrim(new.reviewer_note), '');
    if new.status = 'REJECTED' and new.reviewer_note is null then
      raise exception 'Catatan penolakan wajib diisi.';
    end if;
    new.reviewed_by := actor;
    new.reviewed_at := statement_timestamp();
  elsif dfri_private.has_role(array['operator', 'admin']) then
    if new.created_by is distinct from old.created_by
      or new.researcher_id is distinct from old.researcher_id
      or new.proposal_id is distinct from old.proposal_id
      or new.status not in ('DRAFT', 'PENDING')
      or (old.status = 'DRAFT' and new.status not in ('DRAFT', 'PENDING'))
      or (old.status <> 'DRAFT' and new.status <> 'PENDING') then
      raise exception 'Operator hanya dapat mengubah isi ajuan dan mengirimkannya untuk verifikasi.';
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

drop policy rpd_images_read on storage.objects;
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
        and request.items @> jsonb_build_array(jsonb_build_object('image_path', storage.objects.name))
    )
  )
);

drop policy rpd_images_insert on storage.objects;
create policy rpd_images_insert on storage.objects for insert to authenticated
with check (
  bucket_id = 'rpd-images'
  and (
    (
      (storage.foldername(name))[1] = (select auth.uid())::text
      and dfri_private.has_role(array['researcher'])
      and exists (select 1 from public.researchers r where r.profile_id = (select auth.uid()))
    )
    or dfri_private.has_role(array['operator', 'admin'])
  )
);

commit;

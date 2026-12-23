begin;

-- Finance can read only RPD images referenced by a purchase snapshot visible
-- through purchase_items RLS; the existing RPD image policies remain unchanged.
create policy purchase_rpd_images_finance_read on storage.objects for select to authenticated
using (
  bucket_id = 'rpd-images'
  and dfri_private.has_role(array['finance'])
  and exists (
    select 1 from public.purchase_items item
    where item.item_snapshot ->> 'image_path' = storage.objects.name
  )
);

commit;

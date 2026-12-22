begin;

alter table public.purchase_items drop constraint purchase_items_status_check;
alter table public.purchase_items add constraint purchase_items_status_check
  check (status in ('BELUM_DIBELI', 'SUDAH_DIBELI', 'DIBATALKAN', 'DIBATALKAN_PENJUAL'));
alter table public.purchase_items drop constraint purchase_item_purchase_metadata;
alter table public.purchase_items add constraint purchase_item_purchase_metadata check (
  (status = 'SUDAH_DIBELI' and purchased_at is not null and purchased_by is not null)
  or (status in ('BELUM_DIBELI', 'DIBATALKAN', 'DIBATALKAN_PENJUAL') and purchased_at is null and purchased_by is null)
);

commit;

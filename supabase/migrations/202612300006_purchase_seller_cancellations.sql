begin;

-- Pembatalan oleh penjual dicatat sebagai riwayat. Barangnya kembali ke Akan Dibeli
-- (status BELUM_DIBELI) dengan tanda pernah dibatalkan, sedangkan invoice pesanan
-- yang batal pindah ke catatan pembatalan sehingga barang mulai bersih untuk dibeli ulang.
create table public.purchase_cancellations (
  id bigint generated always as identity primary key,
  purchase_item_id bigint not null references public.purchase_items (id) on delete cascade,
  note text check (note is null or length(btrim(note)) between 1 and 500),
  -- Kosong hanya untuk pembatalan lama yang dipindahkan migrasi ini (pelakunya tidak tercatat).
  cancelled_by uuid references public.profiles (id),
  cancelled_at timestamptz not null default statement_timestamp(),
  unique (id, purchase_item_id)
);
create index purchase_cancellations_item_idx on public.purchase_cancellations (purchase_item_id, id desc);

alter table public.purchase_cancellations enable row level security;
revoke all on public.purchase_cancellations from public, anon, authenticated;
grant select on public.purchase_cancellations to authenticated;
-- Penulisan hanya lewat cancel_purchase_by_seller.

-- Terlihat oleh siapa pun yang dapat melihat barangnya (RLS purchase_items: operator/admin/finance, PIC, Kapus).
create policy purchase_cancellations_read on public.purchase_cancellations for select to authenticated
using (exists (
  select 1 from public.purchase_items item
  where item.id = purchase_cancellations.purchase_item_id
));

-- Dokumen pembelian dapat menempel pada satu pembatalan barang yang sama (invoice pesanan yang batal).
alter table public.purchase_documents add column cancellation_id bigint;
alter table public.purchase_documents add constraint purchase_documents_cancellation_fkey
  foreign key (cancellation_id, purchase_item_id)
  references public.purchase_cancellations (id, purchase_item_id) on delete cascade;
create index purchase_documents_cancellation_idx on public.purchase_documents (cancellation_id) where cancellation_id is not null;
grant insert (cancellation_id) on public.purchase_documents to authenticated;

create function public.cancel_purchase_by_seller(p_purchase_item_id bigint, p_version bigint, p_note text default null)
returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  item public.purchase_items;
  clean_note text := nullif(btrim(coalesce(p_note, '')), '');
  new_cancellation_id bigint;
begin
  select * into item from public.purchase_items where id = p_purchase_item_id for update;
  if not found or not (
    dfri_private.has_role(array['operator', 'admin'])
    or (dfri_private.has_role(array['pic']) and dfri_private.pic_researcher(item.researcher_id))
  ) then
    raise exception 'Barang pembelian tidak ditemukan atau tidak dapat dikelola akun ini.';
  end if;
  if item.status <> 'SUDAH_DIBELI' then
    raise exception 'Hanya barang yang sudah dibeli yang dapat ditandai dibatalkan penjual.';
  end if;
  if item.version is distinct from p_version then
    raise exception 'Data barang sudah berubah. Muat ulang halaman lalu coba lagi.';
  end if;
  if length(clean_note) > 500 then
    raise exception 'Catatan pembatalan maksimal 500 karakter.';
  end if;

  insert into public.purchase_cancellations (purchase_item_id, note, cancelled_by)
  values (item.id, clean_note, auth.uid())
  returning id into new_cancellation_id;
  update public.purchase_documents set cancellation_id = new_cancellation_id
  where purchase_item_id = item.id and cancellation_id is null;
  -- guard_purchase_item tetap berjalan: memeriksa peran pemanggil dan menaikkan versi.
  update public.purchase_items set status = 'BELUM_DIBELI' where id = item.id;
  return new_cancellation_id;
end
$$;
revoke all on function public.cancel_purchase_by_seller(bigint, bigint, text) from public, anon, authenticated;
grant execute on function public.cancel_purchase_by_seller(bigint, bigint, text) to authenticated;

-- Barang yang sebelumnya berstatus Dibatalkan Penjual dipindahkan ke alur baru:
-- riwayat pembatalan dibuat, dokumennya ikut pindah, dan barangnya kembali ke Akan Dibeli.
create temporary table seller_cancelled on commit drop as
select id, updated_at from public.purchase_items where status = 'DIBATALKAN_PENJUAL';
insert into public.purchase_cancellations (purchase_item_id, note, cancelled_by, cancelled_at)
select id, null, null, updated_at from seller_cancelled;
update public.purchase_documents document
set cancellation_id = cancellation.id
from public.purchase_cancellations cancellation
where cancellation.purchase_item_id = document.purchase_item_id
  and document.cancellation_id is null
  and document.purchase_item_id in (select id from seller_cancelled);
alter table public.purchase_items disable trigger guard_purchase_item;
update public.purchase_items
set status = 'BELUM_DIBELI', version = version + 1, updated_at = statement_timestamp()
where id in (select id from seller_cancelled);
alter table public.purchase_items enable trigger guard_purchase_item;

-- Status Dibatalkan Penjual tidak lagi dipakai pada barang.
alter table public.purchase_items drop constraint purchase_items_status_check;
alter table public.purchase_items add constraint purchase_items_status_check
  check (status in ('BELUM_DIBELI', 'SUDAH_DIBELI', 'DIBATALKAN'));
alter table public.purchase_items drop constraint purchase_item_purchase_metadata;
alter table public.purchase_items add constraint purchase_item_purchase_metadata check (
  (status = 'SUDAH_DIBELI' and purchased_at is not null and purchased_by is not null)
  or (status in ('BELUM_DIBELI', 'DIBATALKAN') and purchased_at is null and purchased_by is null)
);

do $$
begin
  if not exists (
    select 1 from pg_catalog.pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'purchase_cancellations'
  ) then
    alter publication supabase_realtime add table public.purchase_cancellations;
  end if;
end
$$;

commit;

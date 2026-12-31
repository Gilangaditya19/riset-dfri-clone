begin;

-- Pembayaran (checkout) pembelian satu ajuan RPD: barang yang dibayar bersamaan, tanggal bayar,
-- biaya admin, dan nominal yang benar-benar dibayar per barang. Satu pembayaran menjadi satu
-- pasang Kwitansi Pembelian N + Rekap Pembelian N. Barang yang kemudian dibatalkan penjual tetap
-- tercatat pada pembayarannya sebagai pengembalian saldo (purchase_cancellations.payment_id).
create table public.purchase_payments (
  id bigint generated always as identity primary key,
  rpd_request_id bigint not null references public.rpd_requests (id) on delete cascade,
  paid_on date not null check (paid_on >= date '2000-01-01'),
  admin_fee bigint not null default 0 check (admin_fee >= 0 and admin_fee <= 1000000000000),
  admin_fee_label text check (admin_fee_label is null or length(btrim(admin_fee_label)) between 1 and 120),
  created_by uuid not null default auth.uid() references public.profiles (id),
  updated_by uuid references public.profiles (id),
  version bigint not null default 1,
  created_at timestamptz not null default statement_timestamp(),
  updated_at timestamptz not null default statement_timestamp()
);
create index purchase_payments_request_idx on public.purchase_payments (rpd_request_id, paid_on, id);

-- Barang yang dibayar pada satu pembayaran. Satu barang hanya ada di satu pembayaran pada satu waktu.
create table public.purchase_payment_items (
  purchase_item_id bigint primary key references public.purchase_items (id) on delete cascade,
  payment_id bigint not null references public.purchase_payments (id) on delete cascade,
  amount bigint not null check (amount >= 0 and amount <= 1000000000000)
);
create index purchase_payment_items_payment_idx on public.purchase_payment_items (payment_id);

alter table public.purchase_payments enable row level security;
alter table public.purchase_payment_items enable row level security;
revoke all on public.purchase_payments from public, anon, authenticated;
revoke all on public.purchase_payment_items from public, anon, authenticated;
grant select on public.purchase_payments to authenticated;
grant select on public.purchase_payment_items to authenticated;
-- Penulisan hanya lewat save_purchase_payment, delete_purchase_payment, dan cancel_purchase_by_seller.

-- Pembayaran terlihat oleh siapa pun yang dapat melihat ajuan RPD-nya, karena jumlah biaya admin
-- pembayaran ikut tercetak di PDF dan Excel RPD (termasuk milik periset).
create policy purchase_payments_read on public.purchase_payments for select to authenticated
using (exists (
  select 1 from public.rpd_requests request
  where request.id = purchase_payments.rpd_request_id
));
-- Rincian barang mengikuti RLS purchase_items (pengelola, PIC, Kapus).
create policy purchase_payment_items_read on public.purchase_payment_items for select to authenticated
using (exists (
  select 1 from public.purchase_items item
  where item.id = purchase_payment_items.purchase_item_id
));

-- Pembatalan penjual menyimpan pembayaran asal dan dana yang kembali ke bendahara.
alter table public.purchase_cancellations add column payment_id bigint references public.purchase_payments (id);
alter table public.purchase_cancellations add column refund_amount bigint
  check (refund_amount is null or (refund_amount >= 0 and refund_amount <= 1000000000000));
alter table public.purchase_cancellations add constraint purchase_cancellations_refund_payment
  check (refund_amount is null or payment_id is not null);
create index purchase_cancellations_payment_idx on public.purchase_cancellations (payment_id) where payment_id is not null;

-- Barang yang keluar dari status Sudah Dibeli (dikembalikan, tidak jadi dibeli, dibatalkan penjual)
-- otomatis dilepas dari pembayarannya.
create function dfri_private.release_purchase_payment_item() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.status <> 'SUDAH_DIBELI' then
    delete from public.purchase_payment_items where purchase_item_id = new.id;
  end if;
  return null;
end
$$;
revoke all on function dfri_private.release_purchase_payment_item() from public, anon, authenticated;
create trigger release_purchase_payment_item after update of status on public.purchase_items
for each row when (old.status is distinct from new.status)
execute function dfri_private.release_purchase_payment_item();

create function public.save_purchase_payment(
  p_payment_id bigint, p_request_id bigint, p_version bigint, p_paid_on date,
  p_admin_fee bigint, p_admin_fee_label text, p_items jsonb
)
returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  request public.rpd_requests;
  payment public.purchase_payments;
  item public.purchase_items;
  entry jsonb;
  v_payment_id bigint;
  v_amount numeric;
  v_ids bigint[] := '{}';
  v_fee bigint := coalesce(p_admin_fee, 0);
  v_label text := nullif(btrim(coalesce(p_admin_fee_label, '')), '');
begin
  select * into request from public.rpd_requests where id = p_request_id;
  if not found or not (
    dfri_private.has_role(array['operator', 'admin'])
    or (dfri_private.has_role(array['pic']) and dfri_private.pic_researcher(request.researcher_id))
  ) then
    raise exception 'Ajuan RPD tidak ditemukan atau tidak dapat dikelola akun ini.';
  end if;
  if request.status <> 'APPROVED' then
    raise exception 'Pembayaran hanya dapat dicatat untuk ajuan RPD yang disetujui.';
  end if;
  if p_paid_on is null or p_paid_on < date '2000-01-01' then
    raise exception 'Isi tanggal pembayaran.';
  end if;
  if v_fee < 0 or v_fee > 1000000000000 then
    raise exception 'Biaya admin harus antara Rp0 dan Rp1.000.000.000.000.';
  end if;
  if length(v_label) > 120 then
    raise exception 'Keterangan biaya admin maksimal 120 karakter.';
  end if;
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Pilih minimal satu barang yang dibayar.';
  end if;
  if jsonb_array_length(p_items) > 500 then
    raise exception 'Satu pembayaran maksimal 500 barang.';
  end if;

  if p_payment_id is null then
    insert into public.purchase_payments (rpd_request_id, paid_on, admin_fee, admin_fee_label, created_by, updated_by)
    values (request.id, p_paid_on, v_fee, v_label, auth.uid(), auth.uid())
    returning id into v_payment_id;
  else
    select * into payment from public.purchase_payments where id = p_payment_id for update;
    if not found or payment.rpd_request_id <> request.id then
      raise exception 'Pembayaran tidak ditemukan pada ajuan RPD ini.';
    end if;
    if payment.version is distinct from p_version then
      raise exception 'Data pembayaran sudah berubah. Muat ulang halaman lalu coba lagi.';
    end if;
    update public.purchase_payments
    set paid_on = p_paid_on, admin_fee = v_fee, admin_fee_label = v_label, updated_by = auth.uid(),
      version = version + 1, updated_at = statement_timestamp()
    where id = payment.id;
    v_payment_id := payment.id;
  end if;

  for entry in select value from jsonb_array_elements(p_items) loop
    if jsonb_typeof(entry) is distinct from 'object'
      or jsonb_typeof(entry -> 'id') is distinct from 'number'
      or jsonb_typeof(entry -> 'amount') is distinct from 'number' then
      raise exception 'Data barang pembayaran tidak valid.';
    end if;
    v_amount := (entry ->> 'amount')::numeric;
    if v_amount <> trunc(v_amount) or v_amount < 0 or v_amount > 1000000000000 then
      raise exception 'Nominal barang harus rupiah bulat antara Rp0 dan Rp1.000.000.000.000.';
    end if;
    select * into item from public.purchase_items
    where id = (entry ->> 'id')::numeric and rpd_request_id = request.id
    for update;
    if not found then
      raise exception 'Barang pembayaran harus berasal dari ajuan RPD ini.';
    end if;
    if item.id = any(v_ids) then
      raise exception 'Barang "%" dipilih lebih dari sekali.', item.item_snapshot ->> 'item_name';
    end if;
    if item.status = 'DIBATALKAN' then
      raise exception 'Barang "%" berstatus Tidak Jadi Dibeli. Pulihkan dulu sebelum dicatat di pembayaran.', item.item_snapshot ->> 'item_name';
    end if;
    if exists (
      select 1 from public.purchase_payment_items link
      where link.purchase_item_id = item.id and link.payment_id <> v_payment_id
    ) then
      raise exception 'Barang "%" sudah tercatat di pembayaran lain.', item.item_snapshot ->> 'item_name';
    end if;
    v_ids := v_ids || item.id;
    if item.status = 'BELUM_DIBELI' then
      -- guard_purchase_item tetap berjalan: memeriksa peran pemanggil, mengisi purchased_at/by, menaikkan versi.
      update public.purchase_items set status = 'SUDAH_DIBELI' where id = item.id;
    end if;
    insert into public.purchase_payment_items (purchase_item_id, payment_id, amount)
    values (item.id, v_payment_id, v_amount::bigint)
    on conflict (purchase_item_id) do update set amount = excluded.amount;
  end loop;

  -- Barang yang dikeluarkan dari pembayaran kembali ke Akan Dibeli (pemicu melepas tautannya).
  update public.purchase_items set status = 'BELUM_DIBELI'
  where id in (
    select link.purchase_item_id from public.purchase_payment_items link
    where link.payment_id = v_payment_id and not (link.purchase_item_id = any(v_ids))
  );
  return v_payment_id;
end
$$;
revoke all on function public.save_purchase_payment(bigint, bigint, bigint, date, bigint, text, jsonb) from public, anon, authenticated;
grant execute on function public.save_purchase_payment(bigint, bigint, bigint, date, bigint, text, jsonb) to authenticated;

create function public.delete_purchase_payment(p_payment_id bigint, p_version bigint)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  payment public.purchase_payments;
  request public.rpd_requests;
begin
  select * into payment from public.purchase_payments where id = p_payment_id for update;
  if found then
    select * into request from public.rpd_requests where id = payment.rpd_request_id;
  end if;
  if not found or not (
    dfri_private.has_role(array['operator', 'admin'])
    or (dfri_private.has_role(array['pic']) and dfri_private.pic_researcher(request.researcher_id))
  ) then
    raise exception 'Pembayaran tidak ditemukan atau tidak dapat dikelola akun ini.';
  end if;
  if payment.version is distinct from p_version then
    raise exception 'Data pembayaran sudah berubah. Muat ulang halaman lalu coba lagi.';
  end if;
  if exists (select 1 from public.purchase_cancellations where payment_id = payment.id) then
    raise exception 'Pembayaran ini memiliki riwayat dibatalkan penjual (pengembalian saldo) sehingga tidak dapat dihapus.';
  end if;
  update public.purchase_items set status = 'BELUM_DIBELI'
  where id in (select purchase_item_id from public.purchase_payment_items where payment_id = payment.id);
  delete from public.purchase_payments where id = payment.id;
end
$$;
revoke all on function public.delete_purchase_payment(bigint, bigint) from public, anon, authenticated;
grant execute on function public.delete_purchase_payment(bigint, bigint) to authenticated;

-- Pembatalan penjual sekarang juga mencatat pembayaran asal dan nominal yang dikembalikan.
create or replace function public.cancel_purchase_by_seller(p_purchase_item_id bigint, p_version bigint, p_note text default null)
returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  item public.purchase_items;
  link public.purchase_payment_items;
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

  select * into link from public.purchase_payment_items where purchase_item_id = item.id;
  insert into public.purchase_cancellations (purchase_item_id, note, cancelled_by, payment_id, refund_amount)
  values (item.id, clean_note, auth.uid(), link.payment_id, link.amount)
  returning id into new_cancellation_id;
  update public.purchase_documents set cancellation_id = new_cancellation_id
  where purchase_item_id = item.id and cancellation_id is null;
  -- guard_purchase_item memeriksa peran dan menaikkan versi; release_purchase_payment_item melepas tautan pembayaran.
  update public.purchase_items set status = 'BELUM_DIBELI' where id = item.id;
  return new_cancellation_id;
end
$$;

-- Data tetap Kwitansi & Rekap Pembelian (penanda tangan, kota, kode output/akun, format nomor bukti),
-- diisi sekali oleh pengelola di Pengaturan Kwitansi. Satu baris; isinya objek JSON yang divalidasi aplikasi.
create table public.kwitansi_settings (
  id boolean primary key default true check (id),
  value jsonb not null check (jsonb_typeof(value) = 'object' and pg_column_size(value) <= 16384),
  version bigint not null default 1,
  updated_by uuid references public.profiles (id),
  updated_at timestamptz not null default statement_timestamp()
);
alter table public.kwitansi_settings enable row level security;
revoke all on public.kwitansi_settings from public, anon, authenticated;
grant select on public.kwitansi_settings to authenticated;
-- Dibaca oleh semua akun yang masuk (PIC mengunduh kwitansi); diubah hanya lewat save_kwitansi_settings.
create policy kwitansi_settings_read on public.kwitansi_settings for select to authenticated using (true);

create function public.save_kwitansi_settings(p_value jsonb, p_version bigint)
returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  saved bigint;
begin
  if not dfri_private.has_role(array['operator', 'admin']) then
    raise exception 'Hanya pengelola yang dapat mengubah Pengaturan Kwitansi.';
  end if;
  if jsonb_typeof(p_value) is distinct from 'object' or pg_column_size(p_value) > 16384 then
    raise exception 'Pengaturan Kwitansi tidak valid.';
  end if;
  insert into public.kwitansi_settings (id, value, version, updated_by, updated_at)
  select true, p_value, 1, auth.uid(), statement_timestamp()
  where coalesce(p_version, 0) = 0
  on conflict (id) do nothing
  returning version into saved;
  if saved is null then
    update public.kwitansi_settings
    set value = p_value, version = version + 1, updated_by = auth.uid(), updated_at = statement_timestamp()
    where id and version = p_version
    returning version into saved;
  end if;
  if saved is null then
    raise exception 'Pengaturan Kwitansi sudah diubah akun lain. Muat ulang halaman lalu coba lagi.';
  end if;
  return saved;
end
$$;
revoke all on function public.save_kwitansi_settings(jsonb, bigint) from public, anon, authenticated;
grant execute on function public.save_kwitansi_settings(jsonb, bigint) to authenticated;

do $$
declare
  table_name text;
begin
  foreach table_name in array array['purchase_payments', 'purchase_payment_items'] loop
    if not exists (
      select 1 from pg_catalog.pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = table_name
    ) then
      execute format('alter publication supabase_realtime add table public.%I', table_name);
    end if;
  end loop;
end
$$;

commit;

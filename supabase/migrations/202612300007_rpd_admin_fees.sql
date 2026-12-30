begin;

-- Biaya admin yang dikeluarkan saat pembelian barang satu ajuan RPD (mis. biaya layanan marketplace,
-- ongkos transfer). Satu angka per ajuan; tidak ada baris berarti tidak ada biaya admin.
-- Pengurangan pagu/rekap anggaran dari biaya ini belum diterapkan.
create table public.rpd_admin_fees (
  rpd_request_id bigint primary key references public.rpd_requests (id) on delete cascade,
  amount bigint not null check (amount > 0 and amount <= 1000000000000),
  updated_by uuid references public.profiles (id),
  updated_at timestamptz not null default statement_timestamp()
);

alter table public.rpd_admin_fees enable row level security;
revoke all on public.rpd_admin_fees from public, anon, authenticated;
grant select on public.rpd_admin_fees to authenticated;
-- Penulisan hanya lewat set_rpd_admin_fee.

-- Terlihat oleh siapa pun yang dapat melihat ajuan RPD-nya (periset pemilik, PIC, Kapus, staf),
-- karena biaya admin ikut tercetak di PDF dan Excel RPD.
create policy rpd_admin_fees_read on public.rpd_admin_fees for select to authenticated
using (exists (
  select 1 from public.rpd_requests request
  where request.id = rpd_admin_fees.rpd_request_id
));

create function public.set_rpd_admin_fee(p_request_id bigint, p_amount bigint)
returns bigint
language plpgsql security definer set search_path = '' as $$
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
  if request.status <> 'APPROVED' then
    raise exception 'Biaya admin hanya dapat diisi untuk ajuan RPD yang disetujui.';
  end if;
  if p_amount is null or p_amount = 0 then
    delete from public.rpd_admin_fees where rpd_request_id = request.id;
    return null;
  end if;
  if p_amount < 0 or p_amount > 1000000000000 then
    raise exception 'Biaya admin harus antara Rp1 dan Rp1.000.000.000.000.';
  end if;
  insert into public.rpd_admin_fees (rpd_request_id, amount, updated_by, updated_at)
  values (request.id, p_amount, auth.uid(), statement_timestamp())
  on conflict (rpd_request_id) do update
    set amount = excluded.amount, updated_by = excluded.updated_by, updated_at = excluded.updated_at;
  return p_amount;
end
$$;
revoke all on function public.set_rpd_admin_fee(bigint, bigint) from public, anon, authenticated;
grant execute on function public.set_rpd_admin_fee(bigint, bigint) to authenticated;

commit;

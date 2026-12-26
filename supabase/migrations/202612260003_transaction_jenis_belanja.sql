begin;

-- Jenis belanja of a Kredit transaction, one of the four standard pos names. It is chosen in the form
-- independently of the proposal's RAB: when the RAB has a pos with that name the transaction is booked
-- there, otherwise on the proposal's general pos. The money always comes from the researcher's pagu.

alter table public.transactions
  add column jenis_belanja text
    constraint transactions_jenis_belanja_check check (jenis_belanja is null or jenis_belanja in
      ('Belanja Bahan Riset', 'Belanja Jasa Lainnya', 'Jasa Profesi', 'Perjalanan Dinas Biasa/ Dalam Kota'));
grant insert (jenis_belanja), update (jenis_belanja) on public.transactions to authenticated;

create function dfri_private.standard_jenis_belanja(name text) returns text
language sql immutable set search_path = '' as $$
  select standard from unnest(array['Belanja Bahan Riset', 'Belanja Jasa Lainnya', 'Jasa Profesi', 'Perjalanan Dinas Biasa/ Dalam Kota']) as standard
  where lower(standard) = lower(btrim(name))
$$;
revoke all on function dfri_private.standard_jenis_belanja(text) from public, anon, authenticated;

-- Fills the jenis when the form did not send one (older clients, SPPD realisasi): from the pos name, and
-- for SPPD realisasi Perjalanan Dinas. Debet has no jenis.
create function dfri_private.set_jenis_belanja() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.transaction_kind = 'DEBET' then
    new.jenis_belanja := null;
  elsif new.jenis_belanja is null then
    new.jenis_belanja := coalesce(
      dfri_private.standard_jenis_belanja(dfri_private.budget_item_name(new.periset_id, new.budget_item_id)),
      case when new.sppd_request_id is not null then 'Perjalanan Dinas Biasa/ Dalam Kota' end);
  end if;
  return new;
end;
$$;
revoke all on function dfri_private.set_jenis_belanja() from public, anon, authenticated;
create trigger set_jenis_belanja before insert or update of budget_item_id, jenis_belanja, transaction_kind on public.transactions
for each row execute function dfri_private.set_jenis_belanja();

-- Existing transactions. Guard triggers (verifier-only changes, SPPD links) would refuse this data fix.
alter table public.transactions disable trigger user;
update public.transactions
set jenis_belanja = coalesce(
  dfri_private.standard_jenis_belanja(dfri_private.budget_item_name(periset_id, budget_item_id)),
  case when sppd_request_id is not null then 'Perjalanan Dinas Biasa/ Dalam Kota' end)
where transaction_kind = 'KREDIT' and jenis_belanja is null;
alter table public.transactions enable trigger user;

commit;

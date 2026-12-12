begin;

alter table public.transactions
  alter column periset_id drop not null,
  add constraint transactions_cash_links check (
    (periset_id is not null or transaction_kind = 'DEBET')
    and (researcher_id is null or periset_id is not null)
  );
grant update (periset_id) on public.transactions to authenticated;

drop trigger prevent_transaction_researcher_clear on public.transactions;
create trigger prevent_transaction_researcher_clear before update of researcher_id on public.transactions
for each row when (old.researcher_id is not null and new.researcher_id is null
  and (new.transaction_kind <> 'DEBET' or new.periset_id is not null))
execute function dfri_private.prevent_transaction_researcher_clear();

create or replace function dfri_private.check_transaction() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  actor_role text;
  ceiling bigint;
  lines jsonb;
  line_ceiling bigint;
  committed numeric;
  line_committed numeric;
begin
  if tg_op = 'UPDATE' and new.periset_id is distinct from old.periset_id
    and not (new.transaction_kind = 'DEBET' and new.periset_id is null
      or old.transaction_kind = 'DEBET' and old.periset_id is null and new.transaction_kind = 'KREDIT') then
    raise check_violation using message = 'Proposal transaksi tidak dapat diganti.';
  end if;

  if actor is not null then
    select role into actor_role from public.profiles where id = actor;
    if actor_role = 'ketua_divisi' and tg_op = 'UPDATE' then
      if old.status <> 'PENDING' or new.status not in ('APPROVED', 'REJECTED')
        or (to_jsonb(new) - array['status', 'reviewer_note']) is distinct from (to_jsonb(old) - array['status', 'reviewer_note']) then
        raise exception 'Ketua Divisi hanya dapat memverifikasi pengajuan yang menunggu.';
      end if;
      new.reviewer_note := nullif(btrim(new.reviewer_note, E' \t\n\r'), '');
      if new.status = 'REJECTED' and new.reviewer_note is null then raise exception 'Catatan penolakan wajib diisi.'; end if;
      new.verified_by := actor;
      new.verified_at := statement_timestamp();
    elsif actor_role = 'operator' then
      if new.created_by <> actor or new.status not in ('DRAFT', 'PENDING')
        or new.reviewer_note is distinct from (case when tg_op = 'UPDATE' then old.reviewer_note else null end) then
        raise exception 'Operator hanya dapat menyimpan draf atau mengajukan transaksi.';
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
    and (tg_op = 'INSERT' or actor_role = 'operator') then
    raise exception 'Pilih metode pengadaan.';
  end if;

  if new.transaction_kind = 'DEBET' then
    return new;
  end if;

  if new.researcher_id is null and (tg_op = 'INSERT' or old.transaction_kind = 'DEBET') then
    raise check_violation using message = 'Pilih periset untuk transaksi kredit.';
  end if;

  select total_fund, budget_items into ceiling, lines from public.periset where id = new.periset_id for update;
  if not found then raise exception 'Data periset tidak ditemukan.'; end if;

  select x.amount into line_ceiling from jsonb_to_recordset(lines) as x(id bigint, amount bigint) where x.id = new.budget_item_id;
  if not found then raise exception 'Pilih pos anggaran yang valid.'; end if;
  if new.status <> 'REJECTED' and (actor_role is distinct from 'ketua_divisi' or new.status = 'APPROVED') then
    select coalesce(sum(t.amount), 0), coalesce(sum(t.amount) filter (where t.budget_item_id = new.budget_item_id), 0)
    into committed, line_committed from public.transactions t
    where t.periset_id = new.periset_id and t.id <> new.id and t.transaction_kind = 'KREDIT' and t.status in ('APPROVED', 'PENDING');
    if new.amount > least(ceiling - committed, line_ceiling - line_committed) then
      raise exception 'Nominal melebihi sisa anggaran yang tersedia.';
    end if;
  end if;
  return new;
end
$$;

commit;

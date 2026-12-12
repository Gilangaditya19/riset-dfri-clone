begin;

alter table public.transactions
  alter column budget_item_id drop not null,
  add column transaction_number text,
  add column transaction_kind text not null default 'KREDIT',
  add column procurement_method text,
  add column proposed_by text,
  add column bku_number text;

create table dfri_private.bku_counters (
  month_start date primary key,
  last_number bigint not null check (last_number > 0)
);
revoke all on dfri_private.bku_counters from public, anon, authenticated;

create function dfri_private.format_bku(sequence_number bigint, transaction_month date) returns text
language sql immutable set search_path = '' as $$
  select lpad(sequence_number::text, greatest(3, length(sequence_number::text)), '0')
    || '/KAS-BKU/' || to_char(transaction_month, 'MM/YYYY')
$$;
revoke all on function dfri_private.format_bku(bigint, date) from public, anon, authenticated;

alter table public.transactions disable trigger check_transaction;
with numbered as (
  select id, date_trunc('month', transaction_date::timestamp)::date as month_start,
    row_number() over (
      partition by date_trunc('month', transaction_date::timestamp)
      order by transaction_date, id
    ) as sequence_number
  from public.transactions
), updated as (
  update public.transactions t
  set bku_number = dfri_private.format_bku(n.sequence_number, n.month_start),
    transaction_number = 'LEGACY-' || t.id,
    proposed_by = p.researcher_name
  from numbered n, public.periset p
  where n.id = t.id and p.id = t.periset_id
  returning n.month_start, n.sequence_number
)
insert into dfri_private.bku_counters (month_start, last_number)
select month_start, max(sequence_number) from updated group by month_start;
alter table public.transactions enable trigger check_transaction;

alter table public.transactions
  alter column transaction_number set not null,
  alter column proposed_by set not null,
  alter column bku_number set not null,
  add unique (bku_number),
  add check (length(btrim(transaction_number)) > 0 and length(btrim(proposed_by)) > 0),
  add check (procurement_method is null or procurement_method in ('E-COM', 'PENYEDIA', 'SWAKELOLA')),
  add check (
    (transaction_kind = 'KREDIT' and budget_item_id is not null) or
    (transaction_kind = 'DEBET' and budget_item_id is null)
  );

grant insert (transaction_number, transaction_kind, procurement_method, proposed_by),
      update (transaction_number, transaction_kind, procurement_method, proposed_by)
on public.transactions to authenticated;

create or replace function dfri_private.check_periset() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  budget record;
begin
  select count(*) as n, count(distinct x.id) as ids, sum(x.amount) as total,
    bool_and(x.id is not null and x.id > 0 and x.amount is not null and x.amount >= 0
      and x.name is not null and length(trim(x.name)) > 0) as valid
  into budget
  from jsonb_to_recordset(new.budget_items) as x(id bigint, name text, amount bigint);
  if budget.n = 0 or budget.n <> budget.ids or not budget.valid or budget.total <> new.total_fund then
    raise exception 'Jumlah pos anggaran harus sama dengan pagu; setiap pos harus valid.';
  end if;
  if exists (
    select 1 from public.transactions t
    left join jsonb_to_recordset(new.budget_items) as x(id bigint, amount bigint) on x.id = t.budget_item_id
    where t.periset_id = new.id and t.transaction_kind = 'KREDIT'
    group by t.budget_item_id, x.id, x.amount
    having x.id is null or coalesce(sum(t.amount) filter (where t.status in ('APPROVED', 'PENDING')), 0) > x.amount
  ) then
    raise exception 'Pagu pos tidak boleh kurang dari realisasi dan pengajuan yang menunggu verifikasi.';
  end if;
  return new;
end
$$;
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
  select total_fund, budget_items into ceiling, lines from public.periset where id = new.periset_id for update;
  if not found then raise exception 'Data periset tidak ditemukan.'; end if;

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

create function dfri_private.generate_transaction_bku() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  bku_month date := date_trunc('month', new.transaction_date::timestamp)::date;
  sequence_number bigint;
begin
  if tg_op = 'UPDATE' and bku_month = date_trunc('month', old.transaction_date::timestamp)::date then
    new.bku_number := old.bku_number;
    return new;
  end if;

  insert into dfri_private.bku_counters as counter (month_start, last_number)
  values (bku_month, 1)
  on conflict (month_start) do update set last_number = counter.last_number + 1
  returning last_number into sequence_number;

  new.bku_number := dfri_private.format_bku(sequence_number, bku_month);
  return new;
end
$$;
revoke all on function dfri_private.generate_transaction_bku() from public, anon, authenticated;
create trigger generate_transaction_bku before insert or update of transaction_date on public.transactions
for each row execute function dfri_private.generate_transaction_bku();

commit;

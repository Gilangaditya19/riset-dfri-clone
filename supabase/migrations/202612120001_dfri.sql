begin;

create schema dfri_private;
revoke all on schema dfri_private from public;

create table public.profiles (
  id uuid primary key references auth.users (id),
  role text not null check (role in ('operator', 'ketua_divisi')),
  display_name text not null check (length(trim(display_name)) > 0)
);

create table public.periset (
  id bigint generated always as identity primary key,
  researcher_name text not null check (length(trim(researcher_name)) > 0),
  title text not null check (length(trim(title)) > 0),
  total_fund bigint not null check (total_fund between 1 and 9007199254740991),
  type text not null default 'UNCLASSIFIED' check (type in ('PURWARUPA', 'MODEL', 'UNCLASSIFIED')),
  contract_number text,
  budget_items jsonb not null
);

create table public.transactions (
  id bigint generated always as identity primary key,
  periset_id bigint not null references public.periset (id),
  budget_item_id bigint not null,
  amount bigint not null check (amount between 1 and 9007199254740991),
  description text not null check (length(trim(description)) > 0),
  transaction_date date not null,
  recipient_name text not null,
  spj_link text not null default '' check (spj_link = '' or spj_link ~* '^https?://'),
  status text not null check (status in ('DRAFT', 'PENDING', 'APPROVED', 'REJECTED')),
  reviewer_note text,
  verified_by uuid references public.profiles (id),
  verified_at timestamptz,
  created_by uuid not null default auth.uid() references public.profiles (id),
  receipt_number text,
  spby_number text,
  audit_status text
);
create index transactions_periset_idx on public.transactions (periset_id);

alter table public.profiles enable row level security;
alter table public.periset enable row level security;
alter table public.transactions enable row level security;
revoke all on public.profiles, public.periset, public.transactions from public, anon, authenticated;
grant select on public.profiles, public.periset, public.transactions to authenticated;
grant insert (researcher_name, title, total_fund, budget_items), update (researcher_name, title, total_fund, budget_items), delete on public.periset to authenticated;
grant insert (periset_id, budget_item_id, amount, description, transaction_date, recipient_name, spj_link, status),
      update (budget_item_id, amount, description, transaction_date, recipient_name, spj_link, status, reviewer_note),
      delete on public.transactions to authenticated;

create policy profiles_read on public.profiles for select to authenticated
using (id = (select auth.uid()) or role = 'ketua_divisi');

create policy periset_read on public.periset for select to authenticated
using (exists (select 1 from public.profiles p where p.id = (select auth.uid())));
create policy periset_write on public.periset for all to authenticated
using (exists (select 1 from public.profiles p where p.id = (select auth.uid()) and role = 'operator'))
with check (exists (select 1 from public.profiles p where p.id = (select auth.uid()) and role = 'operator'));

create policy transactions_read on public.transactions for select to authenticated
using (created_by = (select auth.uid()) or exists (select 1 from public.profiles p where p.id = (select auth.uid()) and role = 'ketua_divisi'));
create policy transactions_insert on public.transactions for insert to authenticated
with check (created_by = (select auth.uid()) and status in ('DRAFT', 'PENDING') and exists (
  select 1 from public.profiles p where p.id = (select auth.uid()) and role = 'operator'
));
create policy transactions_update on public.transactions for update to authenticated
using ((created_by = (select auth.uid()) and status in ('DRAFT', 'PENDING', 'REJECTED')) or
  (status = 'PENDING' and exists (select 1 from public.profiles p where p.id = (select auth.uid()) and role = 'ketua_divisi')))
with check ((created_by = (select auth.uid()) and status in ('DRAFT', 'PENDING')) or
  (status in ('APPROVED', 'REJECTED') and exists (select 1 from public.profiles p where p.id = (select auth.uid()) and role = 'ketua_divisi')));
create policy transactions_delete on public.transactions for delete to authenticated
using (created_by = (select auth.uid()) and status <> 'APPROVED' and exists (
  select 1 from public.profiles p where p.id = (select auth.uid()) and role = 'operator'
));

create function dfri_private.check_periset() returns trigger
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
    where t.periset_id = new.id
    group by t.budget_item_id, x.id, x.amount
    having x.id is null or coalesce(sum(t.amount) filter (where t.status in ('APPROVED', 'PENDING')), 0) > x.amount
  ) then
    raise exception 'Pagu pos tidak boleh kurang dari realisasi dan pengajuan yang menunggu verifikasi.';
  end if;
  return new;
end
$$;
revoke all on function dfri_private.check_periset() from public, anon, authenticated;
create trigger check_periset before insert or update on public.periset for each row execute function dfri_private.check_periset();

create function dfri_private.check_transaction() returns trigger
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

  select x.amount into line_ceiling from jsonb_to_recordset(lines) as x(id bigint, amount bigint) where x.id = new.budget_item_id;
  if not found then raise exception 'Pilih pos anggaran yang valid.'; end if;
  if new.status <> 'REJECTED' and (actor_role is distinct from 'ketua_divisi' or new.status = 'APPROVED') then
    select coalesce(sum(t.amount), 0), coalesce(sum(t.amount) filter (where t.budget_item_id = new.budget_item_id), 0)
    into committed, line_committed from public.transactions t
    where t.periset_id = new.periset_id and t.id <> new.id and t.status in ('APPROVED', 'PENDING');
    if new.amount > least(ceiling - committed, line_ceiling - line_committed) then
      raise exception 'Nominal melebihi sisa anggaran yang tersedia.';
    end if;
  end if;
  return new;
end
$$;
revoke all on function dfri_private.check_transaction() from public, anon, authenticated;
create trigger check_transaction before insert or update on public.transactions for each row execute function dfri_private.check_transaction();

commit;

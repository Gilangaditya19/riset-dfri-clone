begin;

alter table public.profiles drop constraint profiles_role_check;
alter table public.profiles
  add constraint profiles_role_check
  check (role in ('operator', 'ketua_divisi', 'researcher', 'program', 'finance', 'admin'));

alter table public.researchers
  add column profile_id uuid references auth.users (id) on delete set null;
create index researchers_profile_id_idx on public.researchers (profile_id);

create function dfri_private.has_role(allowed_roles text[]) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = (select auth.uid()) and p.role = any (allowed_roles)
  )
$$;
revoke all on function dfri_private.has_role(text[]) from public, anon, authenticated;
grant execute on function dfri_private.has_role(text[]) to authenticated;

drop policy profiles_read on public.profiles;
create policy profiles_read on public.profiles for select to authenticated
using (id = (select auth.uid()) or dfri_private.has_role(array['ketua_divisi', 'finance', 'admin']));

drop policy periset_read on public.periset;
create policy periset_read on public.periset for select to authenticated
using (
  dfri_private.has_role(array['operator', 'ketua_divisi', 'program', 'finance', 'admin'])
  or exists (
    select 1 from public.researchers r
    where r.proposal_id = periset.id and r.profile_id = (select auth.uid())
  )
);
drop policy periset_write on public.periset;
create policy periset_write on public.periset for all to authenticated
using (dfri_private.has_role(array['operator', 'admin']))
with check (dfri_private.has_role(array['operator', 'admin']));

drop policy researchers_read on public.researchers;
create policy researchers_read on public.researchers for select to authenticated
using (
  dfri_private.has_role(array['operator', 'ketua_divisi', 'program', 'finance', 'admin'])
  or profile_id = (select auth.uid())
);
drop policy researchers_manage on public.researchers;
create policy researchers_manage on public.researchers for all to authenticated
using (dfri_private.has_role(array['operator', 'admin']))
with check (dfri_private.has_role(array['operator', 'admin']));

drop policy transactions_read on public.transactions;
create policy transactions_read on public.transactions for select to authenticated
using (
  created_by = (select auth.uid())
  or dfri_private.has_role(array['ketua_divisi', 'finance', 'admin'])
  or exists (
    select 1 from public.researchers r
    where r.profile_id = (select auth.uid())
      and r.proposal_id = transactions.periset_id
      and (transactions.researcher_id is null or transactions.researcher_id = r.id)
  )
);
drop policy transactions_insert on public.transactions;
create policy transactions_insert on public.transactions for insert to authenticated
with check (
  created_by = (select auth.uid())
  and status in ('DRAFT', 'PENDING')
  and dfri_private.has_role(array['operator', 'finance', 'admin'])
);
drop policy transactions_update on public.transactions;
create policy transactions_update on public.transactions for update to authenticated
using (
  (created_by = (select auth.uid()) and status in ('DRAFT', 'PENDING', 'REJECTED')
    and dfri_private.has_role(array['operator', 'finance', 'admin']))
  or (status in ('PENDING', 'APPROVED') and dfri_private.has_role(array['ketua_divisi', 'finance', 'admin']))
)
with check (
  (created_by = (select auth.uid()) and status in ('DRAFT', 'PENDING')
    and dfri_private.has_role(array['operator', 'finance', 'admin']))
  or (status in ('APPROVED', 'REJECTED') and dfri_private.has_role(array['ketua_divisi', 'finance', 'admin']))
);
drop policy transactions_delete on public.transactions;
create policy transactions_delete on public.transactions for delete to authenticated
using (
  created_by = (select auth.uid())
  and status <> 'APPROVED'
  and dfri_private.has_role(array['operator', 'finance', 'admin'])
);

drop policy pusat_riset_manage on public.pusat_riset;
create policy pusat_riset_manage on public.pusat_riset for all to authenticated
using (dfri_private.has_role(array['operator', 'admin']))
with check (dfri_private.has_role(array['operator', 'admin']));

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
  researcher_pagu bigint;
  researcher_committed numeric;
begin
  if tg_op = 'UPDATE' and new.periset_id is distinct from old.periset_id
    and not (new.transaction_kind = 'DEBET' and new.periset_id is null
      or old.transaction_kind = 'DEBET' and old.periset_id is null and new.transaction_kind = 'KREDIT') then
    raise check_violation using message = 'Proposal transaksi tidak dapat diganti.';
  end if;

  if actor is not null then
    select role into actor_role from public.profiles where id = actor;
    if tg_op = 'UPDATE'
      and actor_role in ('ketua_divisi', 'finance', 'admin')
      and ((old.status = 'PENDING' and new.status in ('APPROVED', 'REJECTED'))
        or (old.status = 'APPROVED' and new.status = 'REJECTED')) then
      if old.created_by = actor then
        raise exception 'Pengguna tidak dapat memverifikasi transaksi yang diajukannya sendiri.';
      end if;
      if (to_jsonb(new) - array['status', 'reviewer_note']) is distinct from (to_jsonb(old) - array['status', 'reviewer_note']) then
        raise exception 'Pemeriksa hanya dapat mengubah status dan catatan verifikasi.';
      end if;
      new.reviewer_note := nullif(btrim(new.reviewer_note, E' \t\n\r'), '');
      if new.status = 'REJECTED' and new.reviewer_note is null then raise exception 'Catatan penolakan wajib diisi.'; end if;
      new.verified_by := actor;
      new.verified_at := statement_timestamp();
    elsif actor_role in ('operator', 'finance', 'admin') then
      if new.created_by <> actor or new.status not in ('DRAFT', 'PENDING')
        or new.reviewer_note is distinct from (case when tg_op = 'UPDATE' then old.reviewer_note else null end) then
        raise exception 'Pengguna hanya dapat menyimpan draf atau mengajukan transaksi.' ;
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
    and (tg_op = 'INSERT' or actor_role in ('operator', 'finance', 'admin')) then
    raise exception 'Pilih metode pengadaan.';
  end if;

  if new.transaction_kind = 'DEBET' then
    return new;
  end if;

  if new.researcher_id is null and (tg_op = 'INSERT' or old.transaction_kind = 'DEBET') then
    raise check_violation using message = 'Pilih periset untuk transaksi kredit.';
  end if;

  if new.researcher_id is not null then
    select r.pagu into researcher_pagu from public.researchers r where r.id = new.researcher_id for update;
    if not found then raise exception 'Data periset tidak ditemukan.'; end if;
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
    if new.researcher_id is not null then
      select coalesce(sum(t.amount), 0) into researcher_committed from public.transactions t
      where t.researcher_id = new.researcher_id and t.id <> new.id and t.transaction_kind = 'KREDIT' and t.status in ('APPROVED', 'PENDING');
      if new.amount > researcher_pagu - researcher_committed then
        raise check_violation using message = 'Nominal melebihi sisa pagu periset.';
      end if;
    end if;
  end if;
  return new;
end
$$;

commit;

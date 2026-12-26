begin;

-- Pagu periset dibagi per pos RAB (jenis belanja) proposalnya: [{"budget_item_id": 1, "amount": 300000000}, ...].
-- An empty array means the researcher's pagu is not divided yet; then only the researcher pagu and the
-- proposal RAB limit a transaction, as before. When divided, the allocations add up to the pagu and a
-- Kredit (pending + approved) may not exceed the researcher's allocation for its pos RAB.

alter table public.researchers
  add column budget_allocations jsonb not null default '[]'::jsonb
    constraint researchers_budget_allocations_array check (jsonb_typeof(budget_allocations) = 'array');
grant insert (budget_allocations), update (budget_allocations) on public.researchers to authenticated;

create function dfri_private.rupiah_text(amount numeric) returns text
language sql immutable set search_path = '' as $$
  select 'Rp ' || replace(to_char(amount, 'FM999,999,999,999,999,990'), ',', '.')
$$;
revoke all on function dfri_private.rupiah_text(numeric) from public, anon, authenticated;

create function dfri_private.budget_item_name(proposal_id bigint, item_id bigint) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce(max(item.name), 'pos RAB #' || item_id)
  from public.periset p, jsonb_to_recordset(p.budget_items) as item(id bigint, name text)
  where p.id = proposal_id and item.id = item_id
$$;
revoke all on function dfri_private.budget_item_name(bigint, bigint) from public, anon, authenticated;

-- Normalizes and validates one researcher's allocations (before insert/update).
create function dfri_private.normalize_researcher_allocations() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  entry jsonb;
  normalized jsonb := '[]'::jsonb;
  item_id bigint;
  amount numeric;
  total numeric := 0;
  used record;
begin
  if jsonb_array_length(new.budget_allocations) = 0 then return new; end if;

  for entry in select value from jsonb_array_elements(new.budget_allocations) loop
    if jsonb_typeof(entry) <> 'object'
      or jsonb_typeof(entry -> 'budget_item_id') is distinct from 'number'
      or jsonb_typeof(entry -> 'amount') is distinct from 'number' then
      raise check_violation using message = 'Alokasi pos RAB tidak valid.';
    end if;
    item_id := (entry ->> 'budget_item_id')::numeric;
    amount := (entry ->> 'amount')::numeric;
    if amount < 0 or amount <> trunc(amount) or amount > 9007199254740991 then
      raise check_violation using message = 'Alokasi pos RAB harus berupa rupiah bulat, tidak negatif.';
    end if;
    if not exists (select 1 from public.periset p, jsonb_to_recordset(p.budget_items) as item(id bigint)
      where p.id = new.proposal_id and item.id = item_id) then
      raise check_violation using message = 'Pos RAB alokasi tidak ada di proposal periset ini.';
    end if;
    if normalized @> jsonb_build_array(jsonb_build_object('budget_item_id', item_id)) then
      raise check_violation using message = 'Setiap pos RAB hanya boleh dialokasikan sekali.';
    end if;
    total := total + amount;
    if amount > 0 then
      normalized := normalized || jsonb_build_array(jsonb_build_object('budget_item_id', item_id, 'amount', amount::bigint));
    end if;
  end loop;

  if total <> new.pagu then
    raise check_violation using message = 'Jumlah alokasi pos RAB (' || dfri_private.rupiah_text(total)
      || ') harus sama dengan pagu periset (' || dfri_private.rupiah_text(new.pagu) || ').';
  end if;

  -- An allocation may not drop below what the researcher already uses on that pos (pending + approved).
  if tg_op = 'UPDATE' then
    for used in
      select t.budget_item_id, sum(t.amount) as committed
      from public.transactions t
      where t.researcher_id = new.id and t.transaction_kind = 'KREDIT' and t.status in ('APPROVED', 'PENDING')
      group by t.budget_item_id
    loop
      if used.committed > coalesce((select (a ->> 'amount')::numeric from jsonb_array_elements(normalized) a
        where (a ->> 'budget_item_id')::bigint = used.budget_item_id), 0) then
        raise check_violation using message = 'Alokasi ' || dfri_private.budget_item_name(new.proposal_id, used.budget_item_id)
          || ' tidak boleh lebih kecil dari yang sudah dipakai periset ini (' || dfri_private.rupiah_text(used.committed) || ').';
      end if;
    end loop;
  end if;

  new.budget_allocations := (select coalesce(jsonb_agg(a order by (a ->> 'budget_item_id')::bigint), '[]'::jsonb)
    from jsonb_array_elements(normalized) a);
  return new;
end;
$$;
revoke all on function dfri_private.normalize_researcher_allocations() from public, anon, authenticated;
create trigger normalize_researcher_allocations before insert or update of budget_allocations, pagu, proposal_id on public.researchers
for each row execute function dfri_private.normalize_researcher_allocations();

-- The allocations of all researchers of a proposal may not exceed each pos RAB of that proposal.
create function dfri_private.check_allocation_ceiling() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  proposal_key bigint;
  over record;
begin
  if tg_table_name = 'researchers' then proposal_key := new.proposal_id; else proposal_key := new.id; end if;
  select item.id, item.name, item.amount, allocated.total into over
  from (select (a ->> 'budget_item_id')::bigint as item_id, sum((a ->> 'amount')::numeric) as total
        from public.researchers r, jsonb_array_elements(r.budget_allocations) a
        where r.proposal_id = proposal_key
        group by 1) allocated
  left join public.periset p on p.id = proposal_key
  left join lateral jsonb_to_recordset(p.budget_items) as item(id bigint, name text, amount bigint) on item.id = allocated.item_id
  where item.id is null or allocated.total > item.amount
  limit 1;
  if found then
    if over.id is null then
      raise check_violation using message = 'Pos RAB yang sudah dialokasikan ke periset tidak dapat dihapus dari proposal.';
    end if;
    raise check_violation using message = 'Total alokasi periset untuk ' || over.name || ' (' || dfri_private.rupiah_text(over.total)
      || ') melebihi pagu pos tersebut di proposal (' || dfri_private.rupiah_text(over.amount) || ').';
  end if;
  return null;
end;
$$;
revoke all on function dfri_private.check_allocation_ceiling() from public, anon, authenticated;
create constraint trigger check_allocation_ceiling after insert or update of budget_allocations, proposal_id on public.researchers
for each row execute function dfri_private.check_allocation_ceiling();
create constraint trigger check_proposal_allocation_ceiling after update of budget_items on public.periset
for each row when (old.budget_items is distinct from new.budget_items)
execute function dfri_private.check_allocation_ceiling();

-- A Kredit may not exceed the researcher's remaining allocation for its pos RAB.
create function dfri_private.check_researcher_allocation() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  allocations jsonb;
  allowed numeric;
  committed numeric;
begin
  if new.transaction_kind <> 'KREDIT' or new.status not in ('PENDING', 'APPROVED') or new.researcher_id is null then
    return new;
  end if;
  -- Verifier decisions and lower amounts on the same pos never use more of the allocation.
  if tg_op = 'UPDATE' and old.status in ('PENDING', 'APPROVED') and old.transaction_kind = 'KREDIT'
    and old.researcher_id is not distinct from new.researcher_id
    and old.budget_item_id is not distinct from new.budget_item_id and new.amount <= old.amount then
    return new;
  end if;

  select r.budget_allocations into allocations from public.researchers r where r.id = new.researcher_id for update;
  if allocations is null or jsonb_array_length(allocations) = 0 then return new; end if;

  allowed := coalesce((select (a ->> 'amount')::numeric from jsonb_array_elements(allocations) a
    where (a ->> 'budget_item_id')::bigint = new.budget_item_id), 0);
  select coalesce(sum(t.amount), 0) into committed from public.transactions t
  where t.researcher_id = new.researcher_id and t.budget_item_id = new.budget_item_id and t.id <> new.id
    and t.transaction_kind = 'KREDIT' and t.status in ('APPROVED', 'PENDING');
  if committed + new.amount > allowed then
    raise check_violation using message = 'Nominal melebihi sisa alokasi ' || dfri_private.budget_item_name(new.periset_id, new.budget_item_id)
      || ' periset ini: ' || dfri_private.rupiah_text(greatest(allowed - committed, 0)) || '.';
  end if;
  return new;
end;
$$;
revoke all on function dfri_private.check_researcher_allocation() from public, anon, authenticated;
create trigger check_researcher_allocation before insert or update on public.transactions
for each row execute function dfri_private.check_researcher_allocation();

commit;

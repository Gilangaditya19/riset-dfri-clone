begin;

-- Purchases are prepared per RPD request (one shopping group), never by merging every approved RPD of a researcher.
create function public.sync_purchase_items_for_request(p_request_id bigint) returns integer
language plpgsql security invoker set search_path = '' as $$
declare
  inserted_count integer;
begin
  if not dfri_private.has_role(array['operator', 'admin']) then
    raise exception 'Hanya operator/admin yang dapat mengambil RPD ke rekap pembelian.';
  end if;
  if p_request_id is null or p_request_id <= 0 or not exists (
    select 1 from public.rpd_requests where id = p_request_id and status = 'APPROVED'
  ) then
    raise exception 'Pilih ajuan RPD yang sudah disetujui.';
  end if;

  with new_rows as (
    insert into public.purchase_items
      (rpd_request_id, researcher_id, proposal_id, rpd_item_id, item_snapshot)
    select request.id, request.researcher_id, request.proposal_id,
           item.value ->> 'item_id', item.value
    from public.rpd_requests request
    cross join lateral jsonb_array_elements(request.items) as item(value)
    where request.id = p_request_id and request.status = 'APPROVED'
    on conflict (rpd_request_id, rpd_item_id) do nothing
    returning 1
  )
  select count(*) into inserted_count from new_rows;
  return inserted_count;
end
$$;
revoke all on function public.sync_purchase_items_for_request(bigint) from public, anon, authenticated;
grant execute on function public.sync_purchase_items_for_request(bigint) to authenticated;

-- The researcher-wide sync merged every RPD into one list; retire it like the global sync before it.
-- Some projects never applied 202612220002, so only revoke what exists. That migration also retired the
-- global sync of every researcher's RPD; repeat it here so skipping 202612220002 leaves it retired too.
do $$
begin
  if to_regprocedure('public.sync_purchase_items_for_researcher(bigint)') is not null then
    revoke execute on function public.sync_purchase_items_for_researcher(bigint) from authenticated;
  end if;
  if to_regprocedure('public.sync_purchase_items_from_rpd()') is not null then
    revoke execute on function public.sync_purchase_items_from_rpd() from public, anon, authenticated;
  end if;
end
$$;

commit;

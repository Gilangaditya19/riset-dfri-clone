begin;

-- Retire the global sync so a caller must explicitly select one researcher.
revoke execute on function public.sync_purchase_items_from_rpd() from public, anon, authenticated;

create function public.sync_purchase_items_for_researcher(p_researcher_id bigint) returns integer
language plpgsql security invoker set search_path = '' as $$
declare
  inserted_count integer;
begin
  if not dfri_private.has_role(array['operator', 'admin']) then
    raise exception 'Hanya operator/admin yang dapat mengambil RPD ke rekap pembelian.';
  end if;
  if p_researcher_id is null or p_researcher_id <= 0 or not exists (
    select 1 from public.researchers where id = p_researcher_id
  ) then
    raise exception 'Pilih periset yang valid.';
  end if;

  with new_rows as (
    insert into public.purchase_items
      (rpd_request_id, researcher_id, proposal_id, rpd_item_id, item_snapshot)
    select request.id, request.researcher_id, request.proposal_id,
           item.value ->> 'item_id', item.value
    from public.rpd_requests request
    cross join lateral jsonb_array_elements(request.items) as item(value)
    where request.status = 'APPROVED' and request.researcher_id = p_researcher_id
    on conflict (rpd_request_id, rpd_item_id) do nothing
    returning 1
  )
  select count(*) into inserted_count from new_rows;
  return inserted_count;
end
$$;
revoke all on function public.sync_purchase_items_for_researcher(bigint) from public, anon, authenticated;
grant execute on function public.sync_purchase_items_for_researcher(bigint) to authenticated;

commit;

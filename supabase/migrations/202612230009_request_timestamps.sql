begin;

-- Cards show when a request was submitted and when / by whom it was approved or returned, instead of
-- "last updated". Operators and researchers may not read other people's profiles, so the reviewer's
-- name is copied onto the request when it is reviewed.

-- 1. SPPD gets the same submission timestamp as RPD (stamped when a request becomes PENDING).
alter table public.sppd_requests add column submitted_at timestamptz;
alter table public.sppd_requests disable trigger guard_sppd_request;
-- Only pending rows have a reliable submission time (their last update was the submission);
-- for already reviewed rows the submission time was not recorded and stays empty.
update public.sppd_requests set submitted_at = updated_at where status = 'PENDING';
alter table public.sppd_requests enable trigger guard_sppd_request;
-- dfri_private.stamp_rpd_submission (202612230001) only uses status and submitted_at, so it fits SPPD too.
-- Trigger names sort after guard_sppd_request, so the guard never sees these column changes.
create trigger stamp_sppd_submission before insert or update on public.sppd_requests
for each row execute function dfri_private.stamp_rpd_submission();

-- 2. Reviewer name snapshot on RPD and SPPD.
alter table public.rpd_requests add column reviewer_name text;
alter table public.sppd_requests add column reviewer_name text;

create function dfri_private.stamp_reviewer_name() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.status in ('APPROVED', 'REJECTED') and new.reviewed_by is not null then
    if tg_op = 'UPDATE' and old.reviewed_by is not distinct from new.reviewed_by
      and old.reviewed_at is not distinct from new.reviewed_at then
      new.reviewer_name := old.reviewer_name;
    else
      new.reviewer_name := (select nullif(btrim(p.display_name), '') from public.profiles p where p.id = new.reviewed_by);
    end if;
  else
    new.reviewer_name := null;
  end if;
  return new;
end
$$;
revoke all on function dfri_private.stamp_reviewer_name() from public, anon, authenticated;

create trigger stamp_rpd_reviewer_name before insert or update on public.rpd_requests
for each row execute function dfri_private.stamp_reviewer_name();
create trigger stamp_sppd_reviewer_name before insert or update on public.sppd_requests
for each row execute function dfri_private.stamp_reviewer_name();

-- Existing reviewed requests: copy the reviewer's current display name.
alter table public.rpd_requests disable trigger user;
update public.rpd_requests request set reviewer_name = nullif(btrim(p.display_name), '')
from public.profiles p where p.id = request.reviewed_by and request.status in ('APPROVED', 'REJECTED');
alter table public.rpd_requests enable trigger user;
alter table public.sppd_requests disable trigger user;
update public.sppd_requests request set reviewer_name = nullif(btrim(p.display_name), '')
from public.profiles p where p.id = request.reviewed_by and request.status in ('APPROVED', 'REJECTED');
alter table public.sppd_requests enable trigger user;

commit;

begin;

-- The rpd_requests_delete_draft policy (researchers delete their own drafts) never had the table
-- privilege it needs: DELETE was not granted, so "Hapus Draf" failed with "permission denied".
-- The policy still limits deletes to DRAFT requests created by the signed-in researcher.
grant delete on public.rpd_requests to authenticated;

commit;

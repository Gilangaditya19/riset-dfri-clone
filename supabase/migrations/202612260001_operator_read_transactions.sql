begin;

-- Operators read every transaction and every profile, the same as Tim Keuangan, so reports such as
-- Rekap Realisasi and the dashboard show complete figures for them. Verifying transactions stays with
-- Ketua Divisi, Tim Keuangan and admin (transactions_update and check_transaction are unchanged).

drop policy if exists transactions_read on public.transactions;
create policy transactions_read on public.transactions for select to authenticated
using (
  created_by = (select auth.uid())
  or dfri_private.has_role(array['operator', 'ketua_divisi', 'finance', 'admin'])
  or exists (
    select 1 from public.researchers r
    where r.profile_id = (select auth.uid())
      and r.proposal_id = transactions.periset_id
      and (transactions.researcher_id is null or transactions.researcher_id = r.id)
  )
);

drop policy if exists profiles_read on public.profiles;
create policy profiles_read on public.profiles for select to authenticated
using (id = (select auth.uid()) or dfri_private.has_role(array['operator', 'ketua_divisi', 'finance', 'admin']));

commit;

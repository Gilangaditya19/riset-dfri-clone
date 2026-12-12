begin;
insert into auth.users(id) values ('00000000-0000-4000-8000-000000000001'), ('00000000-0000-4000-8000-000000000002');
insert into public.profiles values ('00000000-0000-4000-8000-000000000001', 'operator', 'QA'), ('00000000-0000-4000-8000-000000000002', 'ketua_divisi', 'QA Ketua');
insert into public.periset(researcher_name,title,total_fund,budget_items) values ('QA','QA BKU',200,'[{"id":1,"name":"QA","amount":200}]');
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000001';
insert into public.transactions (periset_id,budget_item_id,amount,description,transaction_date,recipient_name,status,transaction_number,transaction_kind,procurement_method,proposed_by)
select id,1,100,'QA credit','2026-02-05','QA','PENDING','QA-1','KREDIT','E-COM','QA' from public.periset where title='QA BKU';
insert into public.transactions (periset_id,amount,description,transaction_date,recipient_name,status,transaction_number,transaction_kind,proposed_by)
select id,500,'QA debit','2026-02-06','QA','PENDING','QA-2','DEBET','QA' from public.periset where title='QA BKU'
union all
select id,500,'QA next month','2026-03-01'::date,'QA','PENDING','QA-3','DEBET','QA' from public.periset where title='QA BKU';
update public.transactions set transaction_date='2026-02-10' where transaction_number='QA-1';
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000002';
update public.transactions set status='APPROVED' where transaction_number in ('QA-1','QA-2');
do $$
begin
  if (select array_agg(bku_number order by transaction_number) from public.transactions where transaction_number in ('QA-1','QA-2','QA-3'))
     is distinct from array['001/KAS-BKU/02/2026','002/KAS-BKU/02/2026','001/KAS-BKU/03/2026'] then
    raise exception 'BKU numbering or reset mismatch';
  end if;
  if (select count(*) from public.transactions where transaction_number in ('QA-1','QA-2') and status='APPROVED') <> 2 then
    raise exception 'Expected approval for both transaction types';
  end if;
end
$$;
reset role;
select transaction_number, bku_number, status from public.transactions order by transaction_number;
rollback;

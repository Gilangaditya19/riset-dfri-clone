begin;
insert into auth.users(id) values ('00000000-0000-4000-8000-000000000001'), ('00000000-0000-4000-8000-000000000002');
insert into public.profiles values ('00000000-0000-4000-8000-000000000001', 'operator', 'QA'), ('00000000-0000-4000-8000-000000000002', 'ketua_divisi', 'QA Ketua');
insert into public.periset(researcher_name,title,total_fund,budget_items) values ('QA','QA BKU',200,'[{"id":1,"name":"QA","amount":200}]');
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000001';
insert into public.pusat_riset(name) values ('QA BKU');
insert into public.researchers(name,pusat_riset_id,proposal_id,pagu)
select 'QA',c.id,p.id,200 from public.periset p cross join public.pusat_riset c where p.title='QA BKU' and c.name='QA BKU';
insert into public.transactions (periset_id,budget_item_id,amount,description,transaction_date,recipient_name,status,transaction_number,transaction_kind,procurement_method,proposed_by,researcher_id)
select id,1,100,'QA credit','2026-02-05','QA','PENDING','QA-1','KREDIT','E-COM','QA',
  (select r.id from public.researchers r where r.proposal_id=periset.id) from public.periset where title='QA BKU';
insert into public.transactions (periset_id,amount,description,transaction_date,recipient_name,status,transaction_number,transaction_kind,proposed_by)
select id,500,'QA debit','2026-02-06','QA','PENDING','QA-2','DEBET','QA' from public.periset where title='QA BKU'
union all
select null,500,'QA next month','2026-03-01'::date,'QA','PENDING','QA-3','DEBET','QA';
update public.transactions set transaction_date='2026-02-10' where transaction_number='QA-1';
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000002';
update public.transactions set status='APPROVED' where transaction_number in ('QA-1','QA-2','QA-3');
do $$
begin
  if (select array_agg(bku_number order by transaction_number) from public.transactions where transaction_number in ('QA-1','QA-2','QA-3'))
     is distinct from array['001/KAS-BKU/02/2026','002/KAS-BKU/02/2026','001/KAS-BKU/03/2026'] then
    raise exception 'BKU numbering or reset mismatch';
  end if;
  if (select count(*) from public.transactions where transaction_number in ('QA-1','QA-2') and status='APPROVED') <> 2 then
    raise exception 'Expected approval for both transaction types';
  end if;
  if not exists (select 1 from public.transactions where transaction_number='QA-3' and periset_id is null
    and researcher_id is null and status='APPROVED') then
    raise exception 'Global Debet could not be approved';
  end if;
end
$$;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000001';
do $$
begin
  update public.transactions set status='REJECTED', reviewer_note='Not allowed' where transaction_number='QA-1';
  if found then raise exception 'Operator must not reject an approved transaction'; end if;
end
$$;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000002';
do $$
begin
  begin
    update public.transactions set status='APPROVED' where transaction_number='QA-1';
    raise exception 'Expected repeated approval to be blocked';
  exception when raise_exception then
    if sqlerrm not like 'Ketua Divisi hanya dapat%' then raise; end if;
  end;
  begin
    update public.transactions set status='REJECTED', reviewer_note='  ' where transaction_number='QA-1';
    raise exception 'Expected blank rejection note to be blocked';
  exception when raise_exception then
    if sqlerrm <> 'Catatan penolakan wajib diisi.' then raise; end if;
  end;
  begin
    update public.transactions set status='REJECTED', reviewer_note='Periksa bukti', amount=1 where transaction_number='QA-1';
    raise exception 'Expected amount change to be blocked';
  exception when raise_exception then
    if sqlerrm not like 'Ketua Divisi hanya dapat%' then raise; end if;
  end;
  update public.transactions set status='REJECTED', reviewer_note=' Periksa bukti ' where transaction_number in ('QA-1','QA-3');
  if (select count(*) from public.transactions where transaction_number in ('QA-1','QA-3')
    and status='REJECTED' and reviewer_note='Periksa bukti' and verified_by=auth.uid()
    and verified_at=statement_timestamp()) <> 2 then
    raise exception 'Expected rejection of approved Kredit and Debet with updated review metadata';
  end if;
end
$$;
reset role;
select transaction_number, bku_number, status from public.transactions order by transaction_number;
rollback;

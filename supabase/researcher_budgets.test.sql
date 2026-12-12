begin;
insert into auth.users(id) values ('00000000-0000-4000-8000-000000000001'), ('00000000-0000-4000-8000-000000000002');
insert into public.profiles values ('00000000-0000-4000-8000-000000000001', 'operator', 'QA'),
  ('00000000-0000-4000-8000-000000000002', 'ketua_divisi', 'QA Ketua');
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000001';
insert into public.periset(researcher_name,title,total_fund,budget_items)
values ('QA','Pagu 1',200,'[{"id":1,"name":"QA","amount":200}]'),
       ('QA','Pagu 2',200,'[{"id":1,"name":"QA","amount":200}]');
insert into public.pusat_riset(name) values ('QA Pagu');
do $$
declare
  proposal bigint := (select id from public.periset where title='Pagu 1');
  wrong_proposal bigint := (select id from public.periset where title='Pagu 2');
  center bigint := (select id from public.pusat_riset where name='QA Pagu');
  researcher bigint;
begin
  insert into public.researchers(name,pusat_riset_id,proposal_id,pagu)
  values ('QA A',center,proposal,150) returning id into researcher;
  begin
    insert into public.researchers(name,pusat_riset_id,proposal_id,pagu) values ('QA B',center,proposal,51);
    raise exception 'Allocation above proposal pagu was accepted';
  exception when check_violation then null;
  end;
  insert into public.researchers(name,pusat_riset_id,proposal_id,pagu) values ('QA B',center,proposal,50);
  begin
    update public.periset set total_fund=199,budget_items='[{"id":1,"name":"QA","amount":199}]' where id=proposal;
    raise exception 'Proposal pagu was lowered below allocated pagu';
  exception when check_violation then null;
  end;
  begin
    insert into public.transactions(periset_id,researcher_id,amount,description,transaction_date,recipient_name,status,transaction_number,transaction_kind,proposed_by)
    values (wrong_proposal,researcher,1,'QA','2099-10-01','QA','DRAFT','QA-WRONG','DEBET','QA');
    raise exception 'A researcher from a different proposal was accepted';
  exception when foreign_key_violation then null;
  end;
  insert into public.transactions(periset_id,researcher_id,amount,description,transaction_date,recipient_name,status,transaction_number,transaction_kind,proposed_by)
  values (proposal,researcher,1,'QA','2099-10-01','QA','DRAFT','QA-LINKED','DEBET','QA');
  update public.transactions set status='PENDING' where transaction_number='QA-LINKED';
  insert into public.transactions(periset_id,amount,description,transaction_date,recipient_name,status,transaction_number,transaction_kind,proposed_by)
  values (proposal,1,'QA','2099-10-01','QA','DRAFT','QA-LEGACY','DEBET','QA');
  update public.transactions set description='Updated legacy transaction',researcher_id=null where transaction_number='QA-LEGACY';
  if not found then raise exception 'Legacy transaction could not be edited'; end if;
end
$$;
do $$
declare
  proposal bigint := (select id from public.periset where title='Pagu 1');
  limited bigint := (select id from public.researchers where name='QA B');
  other bigint := (select id from public.researchers where name='QA A');
begin
  begin
    insert into public.transactions(periset_id,researcher_id,budget_item_id,amount,description,transaction_date,recipient_name,status,transaction_number,transaction_kind,procurement_method,proposed_by)
    values (proposal,limited,1,51,'QA','2099-10-02','QA','PENDING','QA-OVER','KREDIT','E-COM','QA');
    raise exception 'Transaction above researcher pagu was accepted';
  exception when check_violation then null;
  end;
  insert into public.transactions(periset_id,researcher_id,budget_item_id,amount,description,transaction_date,recipient_name,status,transaction_number,transaction_kind,procurement_method,proposed_by)
  values (proposal,limited,1,40,'QA','2099-10-02','QA','PENDING','QA-PAGU-1','KREDIT','E-COM','QA');
  begin
    insert into public.transactions(periset_id,researcher_id,budget_item_id,amount,description,transaction_date,recipient_name,status,transaction_number,transaction_kind,procurement_method,proposed_by)
    values (proposal,limited,1,11,'QA','2099-10-02','QA','PENDING','QA-PAGU-2','KREDIT','E-COM','QA');
    raise exception 'Pending spending was not counted against researcher pagu';
  exception when check_violation then null;
  end;
  begin
    update public.transactions set amount=51 where transaction_number='QA-PAGU-1';
    raise exception 'Amount increase above researcher pagu was accepted';
  exception when check_violation then null;
  end;
  insert into public.transactions(periset_id,researcher_id,budget_item_id,amount,description,transaction_date,recipient_name,status,transaction_number,transaction_kind,procurement_method,proposed_by)
  values (proposal,other,1,20,'QA','2099-10-02','QA','DRAFT','QA-PAGU-3','KREDIT','E-COM','QA');
  begin
    update public.transactions set researcher_id=limited,status='PENDING' where transaction_number='QA-PAGU-3';
    raise exception 'Reassignment above researcher pagu was accepted';
  exception when check_violation then null;
  end;
  begin
    update public.researchers set pagu=39 where id=limited;
    raise exception 'Researcher pagu was lowered below committed spending';
  exception when check_violation then null;
  end;
  update public.researchers set pagu=40 where id=limited;
  if not found then raise exception 'Researcher pagu could not be lowered to committed spending'; end if;
end
$$;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000002';
update public.transactions set status='REJECTED',reviewer_note='QA' where transaction_number='QA-LINKED';
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000001';
do $$
declare
  alternative bigint := (select id from public.researchers where name='QA B');
  wrong_researcher bigint;
  saved public.transactions%rowtype;
begin
  insert into public.researchers(name,pusat_riset_id,proposal_id,pagu)
  select 'QA C',c.id,p.id,100 from public.pusat_riset c cross join public.periset p
  where c.name='QA Pagu' and p.title='Pagu 2' returning id into wrong_researcher;
  begin
    update public.transactions set status='PENDING',researcher_id=null where transaction_number='QA-LINKED';
    raise exception 'Assigned researcher was cleared';
  exception when check_violation then null;
  end;
  begin
    update public.transactions set status='PENDING',researcher_id=wrong_researcher where transaction_number='QA-LINKED';
    raise exception 'Cross-proposal reassignment was accepted';
  exception when foreign_key_violation then null;
  end;
  update public.transactions set status='PENDING',researcher_id=alternative where transaction_number='QA-LINKED'
  returning * into strict saved;
  if saved.researcher_id is distinct from alternative or saved.status <> 'PENDING'
    or saved.periset_id is distinct from (select id from public.periset where title='Pagu 1') then
    raise exception 'Rejected transaction was not reassigned and resubmitted';
  end if;
  update public.transactions set periset_id=null,researcher_id=null where transaction_number='QA-LINKED'
  returning * into strict saved;
  if saved.periset_id is not null or saved.researcher_id is not null then
    raise exception 'Global Debet retained proposal or researcher';
  end if;
end
$$;
select 'Researcher allocations, proposal reductions, and transaction links verified' as result;
select 'Researcher pagu enforced on insert, amount change, reassignment, and pagu reduction' as result;
select 'Operator reassignment on resubmission verified' as result;
select 'Assigned researcher cannot be cleared; legacy transactions remain writable' as result;
rollback;

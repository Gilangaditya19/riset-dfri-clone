begin;

create table public.pusat_riset (
  id bigint generated always as identity primary key,
  name text not null check (length(btrim(name)) between 1 and 120 and name = btrim(name))
);
create unique index pusat_riset_name_unique on public.pusat_riset (lower(name));
insert into public.pusat_riset (name) values
  ('Pusat Riset Nusantara (Demo)'),
  ('Pusat Riset Sensor dan Instrumentasi (Demo)'),
  ('Pusat Riset Energi dan Pemantauan (Demo)');

alter table public.pusat_riset enable row level security;
revoke all on public.pusat_riset from public, anon, authenticated;
grant select, insert (name), update (name), delete on public.pusat_riset to authenticated;

create policy pusat_riset_read on public.pusat_riset for select to authenticated
using (exists (select 1 from public.profiles where id = (select auth.uid())));
create policy pusat_riset_manage on public.pusat_riset for all to authenticated
using (exists (select 1 from public.profiles where id = (select auth.uid()) and role = 'operator'))
with check (exists (select 1 from public.profiles where id = (select auth.uid()) and role = 'operator'));

alter table public.periset
  add column pusat_riset_id bigint references public.pusat_riset (id) on delete restrict,
  add column scheme text check (length(btrim(scheme)) between 1 and 120),
  add column period text check (length(btrim(period)) between 1 and 80),
  add column proposal_status text not null default 'ACTIVE' check (proposal_status in ('DRAFT', 'ACTIVE', 'COMPLETED')),
  add constraint periset_contract_number_nonempty check (contract_number is null or length(btrim(contract_number)) between 1 and 120);
create index periset_pusat_riset_idx on public.periset (pusat_riset_id);

update public.periset p
set pusat_riset_id = c.id
from public.pusat_riset c
where c.name = case p.contract_number
  when 'DEMO/001/2026' then 'Pusat Riset Sensor dan Instrumentasi (Demo)'
  when 'DEMO/002/2026' then 'Pusat Riset Energi dan Pemantauan (Demo)'
  else 'Pusat Riset Nusantara (Demo)'
end;

grant insert (pusat_riset_id, contract_number, type, scheme, period, proposal_status),
      update (pusat_riset_id, contract_number, type, scheme, period, proposal_status)
on public.periset to authenticated;

commit;

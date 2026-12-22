begin;

alter table public.periset add column funding_source text not null default 'BKU'
  check (funding_source in ('BKU', 'RIIM'));
grant insert (funding_source), update (funding_source) on public.periset to authenticated;
create index periset_funding_source_year_idx on public.periset (funding_source, fiscal_year);

commit;

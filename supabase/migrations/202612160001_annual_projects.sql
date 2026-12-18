begin;

alter table public.periset
  add column fiscal_year integer,
  add column program_project_id text;

update public.periset
set fiscal_year = coalesce(
  case
    when right(contract_number, 4) ~ '^(19|20|21)[0-9]{2}$' then right(contract_number, 4)::integer
    when period ~ '^(19|20|21)[0-9]{2}$' then period::integer
  end,
  extract(year from current_date)::integer
);

alter table public.periset
  alter column fiscal_year set default (extract(year from current_date)::integer),
  alter column fiscal_year set not null,
  add constraint periset_fiscal_year_valid check (fiscal_year between 2000 and 2100),
  add constraint periset_program_project_id_valid check (
    program_project_id is null or
    (length(btrim(program_project_id)) between 1 and 120 and program_project_id = btrim(program_project_id))
  );

create index periset_fiscal_year_idx on public.periset (fiscal_year);
create unique index periset_program_project_id_year_unique
  on public.periset (program_project_id, fiscal_year)
  where program_project_id is not null;

grant insert (fiscal_year, program_project_id),
      update (fiscal_year, program_project_id)
on public.periset to authenticated;

commit;

-- Keep each provider's model catalog separate. Without this, switching the
-- admin-selected provider would leave the previous provider's models visible.

alter table public.grading_models
  add column if not exists catalog_source text not null default 'kilo';

create index if not exists grading_models_source_idx
  on public.grading_models (catalog_source, available);

notify pgrst, 'reload schema';

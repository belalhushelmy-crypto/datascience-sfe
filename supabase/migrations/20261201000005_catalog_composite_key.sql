-- The same model id can exist in more than one provider (for example
-- google/gemma-3-12b-it on both Kilo and NVIDIA). Keep one row per provider.
alter table public.grading_models
  drop constraint if exists grading_models_pkey;

alter table public.grading_models
  add constraint grading_models_pkey primary key (id, catalog_source);

notify pgrst, 'reload schema';

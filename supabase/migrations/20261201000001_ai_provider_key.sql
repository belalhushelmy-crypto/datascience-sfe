-- Admin-managed AI API key. No policies: reachable only through the service
-- role from server actions / the grading provider. Value is encrypted at rest.

create table if not exists public.ai_provider_settings (
  key text primary key,
  value text not null,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id) on delete set null
);

alter table public.ai_provider_settings enable row level security;

revoke all on public.ai_provider_settings from anon, authenticated;
grant all on public.ai_provider_settings to service_role;

insert into public.ai_provider_settings (key, value)
values ('api_key', '')
on conflict (key) do nothing;

notify pgrst, 'reload schema';

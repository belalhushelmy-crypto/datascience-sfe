-- Provider selection for the admin-managed AI key. Values are not secret.
insert into public.ai_provider_settings (key, value)
values ('provider', 'kilo'), ('base_url', '')
on conflict (key) do nothing;

notify pgrst, 'reload schema';

-- Per-provider API keys so switching between Kilo and NVIDIA keeps both.
insert into public.ai_provider_settings (key, value)
values ('api_key:kilo', ''), ('api_key:nvidia', '')
on conflict (key) do nothing;

notify pgrst, 'reload schema';

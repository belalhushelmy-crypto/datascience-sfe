-- Trigger-only helper; no direct PUBLIC execute needed.
revoke all on function public.set_updated_at() from public;

notify pgrst, 'reload schema';

-- Final DB hardening: remove unsafe search_path and PUBLIC function execute.

create or replace function public.get_email_by_username(p_username text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select email
  from public.profiles
  where lower(username) = lower(trim(p_username))
  limit 1;
$$;

revoke all on function public.get_email_by_username(text) from public, anon, authenticated, service_role;
grant execute on function public.get_email_by_username(text) to anon, authenticated, service_role;

-- Trigger-only functions do not need PUBLIC execute.
revoke all on function public.audit_attendance_change() from public;
revoke all on function public.enqueue_grading_job_after_insert() from public;
revoke all on function public.guard_grading_settings() from public;

notify pgrst, 'reload schema';

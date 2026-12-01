-- Allow teacher-scoped queue processing without claiming other students' jobs.

create or replace function public.claim_grading_jobs(
  p_limit integer default 1,
  p_worker text default null,
  p_student_ids uuid[] default null
)
returns setof public.grading_jobs
language plpgsql
security definer
set search_path = ''
as $claim_jobs$
declare
  v_ids uuid[];
  v_subs uuid[];
begin
  if coalesce((select auth.role()), '') <> 'service_role' then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  with picked as (
    select j.id
      from public.grading_jobs j
     where j.status in ('queued', 'pending_retry')
       and j.scheduled_at <= now()
       and (p_student_ids is null or j.student_id = any (p_student_ids))
     order by j.priority desc, j.scheduled_at asc, j.created_at asc
     for update skip locked
     limit greatest(1, least(10, coalesce(p_limit, 1)))
  ),
  claimed as (
    update public.grading_jobs j
       set status = 'running',
           attempts = j.attempts + 1,
           started_at = coalesce(j.started_at, now()),
           locked_at = now(),
           locked_by = coalesce(p_worker, 'worker'),
           last_error = null,
           last_error_code = null,
           updated_at = now()
      from picked p
     where j.id = p.id
     returning j.id, j.submission_id
  )
  select array_agg(id), array_agg(submission_id)
    into v_ids, v_subs
    from claimed;

  if v_ids is null then
    return;
  end if;

  update public.submissions s
     set status = 'grading'::public.submission_status
   where s.id = any (v_subs)
     and s.status in (
       'pending'::public.submission_status,
       'queued'::public.submission_status,
       'pending_retry'::public.submission_status,
       'failed'::public.submission_status
     );

  return query
    select *
      from public.grading_jobs
     where id = any (v_ids)
     order by priority desc, scheduled_at asc, created_at asc;
end;
$claim_jobs$;

revoke all on function public.claim_grading_jobs(integer, text, uuid[]) from public, anon, authenticated;
grant execute on function public.claim_grading_jobs(integer, text, uuid[]) to service_role;

notify pgrst, 'reload schema';

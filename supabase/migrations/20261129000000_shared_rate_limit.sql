-- Shared rate-limit counter for serverless deployments.
-- The app's in-memory limiter is per instance; auth code requests need a
-- counter shared by every Vercel instance. Uses the existing rate_limits table.

create or replace function public.consume_rate_limit(
  p_identifier text,
  p_action text,
  p_limit integer,
  p_window_ms integer
)
returns table (allowed boolean, retry_after_seconds integer)
language plpgsql
security definer
set search_path = ''
as $consume_rate_limit$
declare
  v_now timestamptz := now();
  v_window interval := make_interval(msecs => p_window_ms::double precision);
  v_row public.rate_limits%rowtype;
begin
  -- Find or create the counter, tolerating a concurrent insert.
  loop
    select * into v_row
      from public.rate_limits
     where identifier = p_identifier
       and action = p_action
       for update;

    if found then
      exit;
    end if;

    begin
      insert into public.rate_limits (identifier, action, attempts, window_start)
      values (p_identifier, p_action, 1, v_now)
      returning * into v_row;

      return query select true, 0;
      return;
    exception when unique_violation then
      -- Another transaction created it first; retry the locked select.
      null;
    end;
  end loop;

  -- Fixed window expired: start a fresh one.
  if v_row.window_start + v_window <= v_now then
    update public.rate_limits
       set attempts = 1,
           window_start = v_now
     where id = v_row.id;
    return query select true, 0;
    return;
  end if;

  if v_row.attempts >= p_limit then
    return query select false, greatest(1, ceil(extract(epoch from
      (v_row.window_start + v_window - v_now))))::integer;
    return;
  end if;

  update public.rate_limits
     set attempts = v_row.attempts + 1
   where id = v_row.id;
  return query select true, 0;
end;
$consume_rate_limit$;

revoke all on function public.consume_rate_limit(text, text, integer, integer) from public, anon, authenticated;
grant execute on function public.consume_rate_limit(text, text, integer, integer) to service_role;

notify pgrst, 'reload schema';

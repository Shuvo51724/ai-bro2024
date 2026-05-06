-- 1. Dedicated purge function for notifications older than 24h
create or replace function public.purge_old_notifications()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare deleted_count int;
begin
  with d as (
    delete from public.notifications
    where created_at < now() - interval '24 hours'
    returning 1
  )
  select count(*) into deleted_count from d;
  return deleted_count;
end;
$$;

revoke all on function public.purge_old_notifications() from public, anon, authenticated;

-- 2. Schedule it hourly (idempotent)
do $$
begin
  if exists (select 1 from cron.job where jobname = 'purge-old-notifications-hourly') then
    perform cron.unschedule('purge-old-notifications-hourly');
  end if;
  perform cron.schedule(
    'purge-old-notifications-hourly',
    '0 * * * *',
    $cron$ select public.purge_old_notifications(); $cron$
  );
end $$;

-- 3. Align admin cleanup with the 24h notifications policy
create or replace function public.cleanup_old_rows()
returns jsonb
language plpgsql
security definer
set search_path = public
as $function$
declare
  v_page_visits int := 0;
  v_user_sessions int := 0;
  v_notifications int := 0;
  v_cleanup_runs int := 0;
  v_story_views int := 0;
  uid uuid := auth.uid();
begin
  if uid is not null and not public.has_role(uid, 'admin'::app_role) then
    raise exception 'admin only';
  end if;

  with d as (
    delete from public.page_visits where visited_at < now() - interval '30 days' returning 1
  ) select count(*) into v_page_visits from d;

  with d as (
    delete from public.user_sessions where last_active < now() - interval '90 days' returning 1
  ) select count(*) into v_user_sessions from d;

  with d as (
    delete from public.notifications
    where created_at < now() - interval '24 hours'
    returning 1
  ) select count(*) into v_notifications from d;

  with ranked as (
    select id, row_number() over (order by started_at desc) as rn from public.cleanup_runs
  ),
  d as (
    delete from public.cleanup_runs where id in (select id from ranked where rn > 100) returning 1
  ) select count(*) into v_cleanup_runs from d;

  with d as (
    delete from public.story_views sv
    where not exists (select 1 from public.stories s where s.id = sv.story_id)
    returning 1
  ) select count(*) into v_story_views from d;

  return jsonb_build_object(
    'page_visits', v_page_visits,
    'user_sessions', v_user_sessions,
    'notifications', v_notifications,
    'cleanup_runs', v_cleanup_runs,
    'orphan_story_views', v_story_views
  );
end;
$function$;
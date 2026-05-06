# Auto-delete notifications after 24 hours

## Goal

Every notification row in `public.notifications` is removed from the database 24 hours after it was created — read or unread, no exceptions.

## Current state

- `cleanup_old_rows()` already deletes notifications, but only **`read = true` and older than 30 days**. That's far too lax for what's wanted here.
- `pg_cron` + `pg_net` are already enabled. Three daily/weekly cleanup jobs exist; none target notifications on a 24h window.

## Plan

### 1. Migration — schedule a dedicated hourly purge

Add a small `SECURITY DEFINER` function that deletes anything older than 24 hours, plus a `pg_cron` job that runs it every hour. Hourly (not daily) keeps the visible window tight to ~24h instead of up to 48h.

```sql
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

select cron.schedule(
  'purge-old-notifications-hourly',
  '0 * * * *',
  $$ select public.purge_old_notifications(); $$
);
```

### 2. Loosen the existing 30-day rule

Update `cleanup_old_rows()` so its notifications branch matches the new 24h policy (drops the `read = true` requirement). This keeps the admin-triggered cleanup consistent with the cron job.

## Out of scope

- Client UI is unchanged — `useNotifications` already filters out missing rows naturally.
- No change to message/post/story data, only `notifications`.

## Files touched

- One new migration: function + cron job + updated `cleanup_old_rows()`.

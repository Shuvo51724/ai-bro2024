# Plan: Session telemetry + admin analytics (Phase 1)

Add per-login device/session tracking with a consent banner, and surface the data in the existing `/admin` dashboard with tables, charts, and realtime updates. No Next.js — built on the existing React + Vite + Supabase Cloud stack.

## What you'll see when done

- First visit shows a cookie banner. Accept → telemetry begins; Decline → only an anonymous session id is kept (no IP, no geo).
- After login, a row appears in `user_sessions` with IP, country/region, browser, OS, device type, login time, last-active.
- A heartbeat updates `last_active` every ~30s while the tab is visible.
- Every route change writes a row to `page_visits`.
- `/admin` gains a new **Analytics** tab: total users, active sessions (last 5 min), sessions over time chart, top countries chart, top pages chart, and a filterable session table (date range + user search). Updates in realtime.

## Privacy model

- IP + geo are only collected after the user clicks **Accept** in the banner.
- A `telemetry_consent` flag is stored in `localStorage` and mirrored on `profiles.telemetry_consent`.
- Banner has Accept / Decline / "Learn more" (links to a short privacy note in the dialog).
- Users can revoke later from a new toggle in their profile sheet.

## Database changes (migration)

```text
profiles
  + telemetry_consent boolean default false
  + telemetry_consent_at timestamptz

user_sessions (new)
  id uuid pk
  user_id uuid (nullable for pre-login)
  session_id text          -- client-generated, cookie/localStorage
  ip inet
  country text, region text, city text
  browser text, browser_version text
  os text, device_type text  -- desktop|mobile|tablet
  user_agent text
  login_time timestamptz default now()
  last_active timestamptz default now()
  ended_at timestamptz

page_visits (new)
  id uuid pk
  session_id text
  user_id uuid
  path text
  visited_at timestamptz default now()
```

RLS:
- `user_sessions`, `page_visits`: users can SELECT/INSERT/UPDATE only their own rows; admins (`has_role(auth.uid(),'admin')`) can SELECT all.
- Enable realtime on both tables (`ALTER PUBLICATION supabase_realtime ADD TABLE …`).

Indexes: `user_sessions(user_id)`, `user_sessions(last_active desc)`, `page_visits(session_id, visited_at)`.

## Edge function: `log-session`

`supabase/functions/log-session/index.ts` — verifies JWT, reads the caller IP from `x-forwarded-for`, calls `ipinfo.io/{ip}?token=$IPINFO_TOKEN`, then upserts a `user_sessions` row keyed by `session_id`. Returns the resolved row. Skips the ipinfo call if consent is false (caller passes `consent: boolean`).

Secret needed: **`IPINFO_TOKEN`** — I'll request it via `add_secret` before deploying the function.

## Frontend pieces

- `src/lib/device-info.ts` — parse user agent → `{ browser, browser_version, os, device_type }` (lightweight, no extra dep).
- `src/lib/session-id.ts` — get/create a stable `session_id` in `localStorage`.
- `src/contexts/TelemetryContext.tsx` — exposes `consent`, `setConsent(value)`; on login + consent=true calls `log-session`; starts a 30s `last_active` heartbeat (visibility-aware, mirrors existing presence pattern).
- `src/components/telemetry/ConsentBanner.tsx` — bottom-of-screen banner shown when consent is `null`.
- `src/hooks/usePageTracking.ts` — listens to `react-router` location, inserts into `page_visits` when consent=true.
- Wire `TelemetryProvider` + `usePageTracking` inside `App.tsx` under `BrowserRouter`.

## Admin dashboard additions

In `src/pages/Admin.tsx`, add an **Analytics** tab alongside existing tabs:

- KPI cards: Total users, Sessions today, Active now (last_active > now-5min), Avg session minutes.
- `recharts` line chart: sessions per day (last 30d).
- `recharts` bar charts: top 10 countries, top 10 pages.
- Filterable table (shadcn `Table` + existing pattern): date range picker, username search, columns = user, IP, country, browser, OS, device, login, last active. Pagination 25/page.
- Subscribes to `user_sessions` realtime UPDATE/INSERT to refresh KPIs live.

`recharts` is already in the project (`src/components/ui/chart.tsx`).

## Files to create

- `supabase/migrations/<ts>_session_telemetry.sql`
- `supabase/functions/log-session/index.ts`
- `src/lib/device-info.ts`, `src/lib/session-id.ts`
- `src/contexts/TelemetryContext.tsx`
- `src/components/telemetry/ConsentBanner.tsx`
- `src/hooks/usePageTracking.ts`
- `src/components/admin/AnalyticsPanel.tsx` (KPIs + charts + table)

## Files to edit

- `src/App.tsx` — mount `TelemetryProvider`, `ConsentBanner`, `usePageTracking`.
- `src/pages/Admin.tsx` — add **Analytics** tab rendering `AnalyticsPanel`.
- `mem://index.md` + new `mem://features/telemetry` memory entry.

## Out of scope (for this phase)

Video calls, screen share, web-push, geolocation, clipboard, network info, file system access, sensors. We can pick any of those up next once Phase 1 is stable.

## Approval needed

Approve to switch to build mode. I'll request the `IPINFO_TOKEN` secret first, then run the migration and ship the code.
## Goal

Add an admin-controlled feature toggle for the **Feed** section. When admin disables Feed, the entire feed feature is hidden everywhere (nav tabs, routes, preloader) so the web app loads less code and stays lightweight. Nothing else changes.

## Database

New table `public.app_settings` (singleton row, key/value-style flags):

```
key text PRIMARY KEY
value boolean NOT NULL
updated_at timestamptz default now()
updated_by uuid
```

Seed row: `('feed_enabled', true)`.

RLS:
- SELECT: any authenticated user (so the client can read the flag).
- UPDATE: admin only (`has_role(auth.uid(), 'admin')`).
- No INSERT/DELETE policies (singleton, seeded by migration).

## Frontend

### 1. New hook `src/hooks/useFeatureFlags.ts`
- Fetches `app_settings` once on app load.
- Subscribes to realtime changes so toggling in admin propagates instantly without reload.
- Exposes `{ feedEnabled, isLoading }`.

### 2. App-level integration (`src/App.tsx`)
- Wrap with a small `FeatureFlagsProvider` (context) so the value is shared.
- When `feedEnabled === false`:
  - Do **not** render the `<Route path="/feed">` (or render a redirect to `/`).
  - Do **not** mount `<FeedPreloader />` — this avoids the background `import("./pages/Feed")` chunk fetch, achieving "kom load".
- The Feed page is already `lazy()`-imported, so when the flag is off the chunk is never requested.

### 3. Bottom nav (`src/components/layout/AppShell.tsx`)
- Filter out the Feed tab when `feedEnabled === false`.

### 4. Admin dashboard (`src/pages/Admin.tsx`)
- Add a new tab **"Features"** with a toggle card:
  - Label: "Feed (Posts & Stories Wall)"
  - Description: "Disable to hide the Feed tab and unload its code from the app."
  - `Switch` bound to `feed_enabled`.
  - On change → update `app_settings` row; show toast.
- No other admin tabs change.

## What stays untouched
- Stories bar, chat, notifications, auth — none of these are touched.
- All existing feed code/files remain in place; they are simply not loaded when the flag is off.

## Verification
- Toggle off in admin → Feed tab disappears from bottom nav, `/feed` redirects, no `Feed-*.js` chunk in network tab on next reload.
- Toggle on → Feed tab returns instantly via realtime.

### Out of scope
- No removal of feed data or files.
- No per-user feature toggles.

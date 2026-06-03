## What's actually slow

I dug through the network log, DB health snapshot, and the heartbeat code. The DB itself is fine (17 MB, 45% memory, 30/60 connections). The slowness is caused by two things stacking on top of each other:

1. **Lovable Cloud compute is occasionally throttled** — the GoTrue token-refresh call returned **504 "upstream request timeout"** at 09:25:44 and only succeeded on retry 16 seconds later. That single 504 is enough to freeze every API call (RLS needs the JWT) until the retry succeeds, which is exactly the "login / dashboard takes forever" pattern you're describing.
2. **The client fires a cascade of repeated requests every 25–30 seconds**, plus extra ones on every tab focus/visibility change. Each of those reqs travels through the same overloaded compute, so they all queue and feel laggy.

The two compound: a sluggish instance + a chatty client = the whole site feels slow.

## Plan — frontend changes (safe, no schema change)

### 1. Stop the presence/heartbeat PATCH storm
`AuthContext.tsx` writes `profiles.is_online` + `last_seen` every 25 s, on every focus, and on every visibility change. `TelemetryContext.tsx` adds a second PATCH to `user_sessions` every 30 s. We already have a shared Realtime Presence channel in `src/lib/online-presence.ts` that conveys online state without touching the DB.
- Remove the 25 s `profiles` heartbeat from `AuthContext`. Keep one PATCH on login and one on `pagehide` for "last_seen".
- Throttle `user_sessions.last_active` updates to once every 2 minutes (was 30 s).
- Result: ~7 PATCHes/minute → ~1 PATCH every couple of minutes per user.

### 2. Kill wasted queries
- `StoriesBar.tsx` always fires `GET profiles?user_id=in.()` even when `userIds` is empty (visible in your network log). Guard with `if (!userIds.length) { setGroupedStories([]); return; }`.
- `useInAppNotifications.ts` has `prefs` and `showNotification` in its effect deps, so the whole realtime channel + initial fetch + enrich re-runs whenever a notification pref toggles or the wrapping component re-renders. Memoize `showNotification` and split the `prefs`-dependent branch out of the subscription effect so the channel is created **once per user**.

### 3. Cut `get_conversation_summaries` re-fetches
`ConversationList` re-runs `get_conversation_summaries` on focus and on every realtime patch attempt. Keep the realtime patch path (already in place), but extend the dedupe window from 1.5 s to 15 s and skip the refetch entirely when the tab regains focus within 60 s.

### 4. Replace the `HEAD /notifications` poll with realtime only
The notification badge currently issues `HEAD notifications?read=eq.false` on every focus/poll. The realtime subscription already keeps `unreadCountServer` in sync — drop the polling fallback unless `hasLoadedList` is false on first mount.

### 5. Lazy-load the StoriesBar list query
`StoriesBar` runs on every Index mount even when there are 0 stories. Defer the query 800 ms after first paint with `requestIdleCallback` so first paint isn't blocked.

## Plan — Lovable Cloud (user action, recommended)

The 504 on `/auth/v1/token` is the smoking gun: the current Cloud instance is occasionally over budget for the workload. After we ship the frontend cleanup, **upgrading the Cloud instance** will eliminate the residual auth/PostgREST slowness:
- Project → **Backend** (Lovable Cloud) → **Advanced settings** → **Upgrade instance**.
- Resizing takes a few minutes and may affect Cloud usage/billing.

We'll do the code fixes first (they're free and have permanent value); the upgrade is the second lever if anything still feels sluggish under load.

## Technical details

Files to edit (frontend only):
- `src/contexts/AuthContext.tsx` — remove 25 s `setInterval` heartbeat; keep `setOnline()` on login + `setOffline()` on `pagehide/beforeunload`; leave the `online-presence.ts` channel as the source of truth for "who is online now".
- `src/contexts/TelemetryContext.tsx` — change heartbeat from 30 s to 120 s; skip if `last_active` was written within 2 min.
- `src/components/stories/StoriesBar.tsx` — early-return on empty `userIds`; defer initial fetch via `requestIdleCallback` (fallback `setTimeout(800)`).
- `src/components/chat/ConversationList.tsx` — bump `lastFetchRef` dedupe to 15 s; remove focus-triggered refetch within 60 s.
- `src/hooks/useInAppNotifications.ts` — split effect into (a) one-time channel subscription per `user.id`, (b) separate effect that reacts to `prefs`/`showNotification` for sound+desktop side effects; keep `enrich` stable via `useCallback` with `[]` deps.
- `src/components/notifications/NotificationBell.tsx` (and any caller) — stop the `HEAD` poll; rely on realtime + the initial mount count.

No migrations, no RLS changes, no edge-function changes. All edits are additive/defensive and revert cleanly.

## Validation

- Reload preview, watch network panel for 60 s: expect `PATCH /profiles` ≤ 1/login, `PATCH /user_sessions` ≤ 1/2 min, no `profiles?user_id=in.()`, and no `HEAD /notifications` polling.
- Switch tabs away and back: confirm no duplicate `get_conversation_summaries` burst.
- Confirm "online" dot still updates within ~5 s for the other user (via the Realtime Presence channel).
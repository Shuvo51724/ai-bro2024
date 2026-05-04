# Fix: Sessions, Presence & Notification Sounds

Three independent issues, fixed together.

---

## 1. Single active session per user (auto-logout other devices)

**Goal:** When a user signs in on Device B, Device A is signed out automatically.

**Approach:** Track an "active session token" per user in the database. Each login generates a new token, stored both in the `profiles` row and in the local device. A realtime listener watches the user's profile; if the token changes and no longer matches the local one, that device signs out immediately.

**Changes:**
- **DB migration:** add `active_session_id text` column to `profiles`.
- **AuthContext:**
  - On sign-in / on app load with a session: generate a `crypto.randomUUID()`, store in `localStorage` (`active_session_id`), and `UPDATE profiles SET active_session_id = ...` for the current user.
  - Subscribe (realtime `postgres_changes` UPDATE on `profiles` filtered by `user_id=eq.<me>`). If `active_session_id` no longer matches the local one, call `supabase.auth.signOut()` and show a toast: *"Signed out — your account was opened on another device."*
  - On `signOut`, clear the local token (don't clear the DB column — the new device owns it now).
- No edge function needed; this is all client + RLS-safe (users can already update their own profile).

---

## 2. "Online" stuck when user is actually offline

**Root cause:** The current heartbeat (`AuthContext.tsx`) sets `is_online = true` every 25 s but only flips to `false` on `beforeunload` / `pagehide` / 60 s after tab hide. If the browser/tab is killed, the network drops, or the device sleeps, those events never fire — so the row stays `is_online = true` forever.

**Fix (presence based on `last_seen` freshness, not a sticky boolean):**
- Keep the existing 25 s heartbeat (updates `last_seen`), but stop trusting `is_online` directly in the UI.
- Add a small helper `isUserOnline(profile)` = `profile.is_online === true && (now - last_seen) < 60 s`.
- Update every place that renders an online dot / "Online" label to use this helper:
  - `ConversationList.tsx`, `ChatHeader.tsx`, `UserProfileSheet.tsx`, `ViewProfileDialog.tsx`, `StoriesBar.tsx` (anywhere `is_online` is read).
- Add a periodic re-render tick (every 30 s) in `ConversationList` and `ChatHeader` so stale "Online" labels fall off without a manual refresh.
- Optional cleanup: a lightweight scheduled DB function (or a one-line cron on the existing cleanup edge function) that flips `is_online = false WHERE last_seen < now() - interval '90 seconds'`. We'll add it to the existing `cleanup-storage` edge function path so it runs alongside other cleanup. (Not strictly required for correct UI, but keeps the column honest for any server-side reads.)

---

## 3. No notification sound for messages / in-app notifications

**Two distinct gaps:**

**a) Autoplay policy blocks the chime until the user interacts.**
The code already calls `audio.play()` but most browsers reject it before any user gesture, and the failure is silently swallowed.
- Add a one-time "audio unlock" on first user interaction (`pointerdown` / `keydown`): play + immediately pause a muted instance of `/sounds/notify.ogg` to satisfy the autoplay gesture requirement, then mark unlocked.
- Centralize this in a tiny `src/lib/notification-sound.ts` module exporting `playNotifySound()` + `unlockNotifySound()`. Wire `unlockNotifySound()` once in `AppShell.tsx`.

**b) In-app notifications (likes, comments, story reactions, mentions) play no sound at all.**
Only `useGlobalMessageNotifications` plays sound today. `useInAppNotifications` doesn't.
- In `useInAppNotifications`, on each new `INSERT` (the realtime branch), respect `prefs.enabled && prefs.sound` and call the shared `playNotifySound()`.
- Also fire a desktop `Notification` (when `prefs.desktop` and tab hidden) with a friendly title per type ("New like on your post", "New comment", "@mention", etc.) and click → navigate to `/feed` or the relevant conversation.
- Refactor `useGlobalMessageNotifications` to use the same shared `playNotifySound()` so both code paths benefit from the unlock fix.

---

## Technical summary

**Files to add**
- `src/lib/notification-sound.ts` — shared, autoplay-safe chime.
- `supabase/migrations/<timestamp>_active_session_and_presence.sql` — add `profiles.active_session_id`; (optional) cron-able SQL function `mark_stale_users_offline()`.

**Files to edit**
- `src/contexts/AuthContext.tsx` — generate/track session token, realtime watcher, force sign-out on mismatch.
- `src/hooks/useGlobalMessageNotifications.ts` — use shared sound helper.
- `src/hooks/useInAppNotifications.ts` — play sound + desktop notification on new in-app notifications.
- `src/components/layout/AppShell.tsx` — call `unlockNotifySound()` once after first interaction.
- `src/lib/utils.ts` (or a new `src/lib/presence.ts`) — `isUserOnline(profile)` helper.
- Presence consumers: `ConversationList.tsx`, `ChatHeader.tsx`, `UserProfileSheet.tsx`, `ViewProfileDialog.tsx`, `StoriesBar.tsx` — switch to helper + add 30 s re-render tick where the dot is shown.

**No new secrets, no new edge functions required** (the optional stale-presence sweep can piggyback on the existing cleanup function).

Approve to implement.

# Plan to fix self-host/local chat slowness and chat not opening

## Goal
Make ChatVibe behave reliably outside the Lovable preview: fast startup, fast chat opening, fewer backend round-trips, no infinite loading state, and clear hosting instructions for Hostinger/local deployments.

## What I found
- The app is a Vite React SPA, not a Next.js app. Running it as a Next.js app/server can cause slow or broken behavior unless it is served as static built files.
- Startup currently sends duplicated profile/admin/preferences/conversation requests. In the performance profile, the same profile and notification requests ran multiple times, and online/offline profile updates fired repeatedly.
- Opening a chat still requires many separate backend requests: conversation, participants, messages, deleted messages, profiles, contact relationship, seen records, reactions, notification preferences.
- Some “fire and forget” seen-status upserts can conflict with current RLS rules when the row already exists, because upsert may need update permissions. This can create hidden failures and extra work.
- Chat realtime listeners currently receive some global table events and filter in the browser; that can become expensive when hosted outside the preview or with more users/messages.

## Changes to make

### 1. Fix duplicate auth/session loading
Update `src/contexts/AuthContext.tsx` so session/profile/admin loading is deduped and always finishes cleanly.

- Avoid double-loading from both `onAuthStateChange` and `getSession`.
- Cache/dedupe the current profile/admin fetch per user.
- Put `setIsLoading(false)` in a safe `finally` path so the app cannot stay on the loading screen forever if one request fails.
- Reduce repeated online/offline profile writes:
  - set online once per active user session,
  - keep a low-frequency heartbeat,
  - avoid immediate online then offline PATCH storms caused by repeated auth state updates.

### 2. Share notification preferences instead of fetching them multiple times
Add a small notification-preferences context/provider and keep the existing hook API.

- One fetch/subscription per logged-in user.
- `useGlobalMessageNotifications`, `ChatHeader`, and settings components read the same cached preferences.
- This removes duplicated `notification_preferences` requests on initial load and when opening chats.

### 3. Replace multi-request chat opening with a single bootstrap RPC
Add a database migration with safe read-only helper functions:

- `get_chat_bootstrap(conversation_id)` returns:
  - conversation metadata,
  - participants/profiles,
  - latest 50 messages,
  - deleted-for-me message IDs,
  - seen records for visible messages,
  - direct-chat relationship if applicable.
- `get_conversation_summaries()` returns the conversation list with participant summaries and latest message using indexed lateral lookups instead of the current broad view query.

Security rules:
- Only return data for conversations where the logged-in user is a participant.
- Preserve existing RLS behavior and user privacy.
- Do not expose admin-only data.

### 4. Update `ConversationList` to use the optimized summary loader
Modify `src/components/chat/ConversationList.tsx`:

- Load all conversation rows via the new single summary call.
- Keep the existing UI and hidden/locked behavior unchanged.
- Keep realtime refresh, but debounce and ignore irrelevant events as early as possible.
- Add a safe fallback/error toast if the optimized loader fails.

### 5. Update `ChatView` to open immediately and load data progressively
Modify `src/components/chat/ChatView.tsx`:

- Use the new chat bootstrap function for initial open.
- Add an initial loading/error state inside the chat pane instead of leaving the user with an indefinite blank/loading experience.
- Keep optimistic sends so outgoing messages appear instantly.
- Keep “Load older messages” for older history.
- Stop bulk-updating `messages.status` on chat open; derive seen state from `message_seen_by` where possible.
- Use `upsert(..., { ignoreDuplicates: true })` or equivalent insert-do-nothing behavior for seen records so duplicate seen writes do not fail.
- Filter seen/reaction realtime callbacks by currently visible message IDs before touching React state.

### 6. Stabilize per-message props to protect render performance
Small follow-up cleanup in `ChatView` / `MessageBubble`:

- Memoize sender-name/profile maps.
- Avoid recreating `onToggleReaction` closures for every message on every render where practical.
- Keep older messages rendered as plain divs and animate only the newest message.

### 7. Add correct Hostinger/local deployment notes
Update `README.md` with a short deployment section:

- This is a Vite React SPA.
- Build command: `npm install` then `npm run build`.
- Deploy the generated `dist/` folder to Hostinger/static hosting.
- Do not run it as a Next.js SSR app unless it is intentionally wrapped as a static asset.
- Ensure `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` are present at build time when self-hosting.
- Configure SPA fallback to `index.html` for direct refresh/deep links.

## Files expected to change
- `src/contexts/AuthContext.tsx`
- `src/hooks/useNotificationPreferences.ts`
- Possibly a new notification preferences provider/context file
- `src/App.tsx`
- `src/components/chat/ConversationList.tsx`
- `src/components/chat/ChatView.tsx`
- `src/components/chat/ChatHeader.tsx` if needed for shared preferences
- New database migration for optimized read functions
- `README.md`

## What will not change
- No visual redesign.
- No generated backend client/type files will be edited manually.
- Existing auth, chat UI, hidden/locked chats, reactions, replies, stories, and calls should keep working.
- No data deletion or destructive migration.
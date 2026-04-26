## Goal
1. Deliver real-time **push/desktop notifications** for every new message and **@mention** across the whole app (not just the currently open chat) and respect **per-user preferences**.
2. Make uploaded images render like the WhatsApp screenshot: a large, edge-to-edge media card that preserves the original aspect ratio, with an overlaid timestamp/check, tap-to-zoom and download.

---

## 1. Database — `notification_preferences` table

New migration:

```sql
create table public.notification_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  enabled boolean not null default true,            -- master switch
  mentions_only boolean not null default false,     -- only notify on @mentions
  sound boolean not null default true,              -- play a soft chime
  desktop boolean not null default true,            -- show OS notification
  muted_conversations uuid[] not null default '{}', -- per-conversation mute
  updated_at timestamptz not null default now()
);

alter table public.notification_preferences enable row level security;

create policy "own prefs select" on public.notification_preferences
  for select using (auth.uid() = user_id);
create policy "own prefs upsert" on public.notification_preferences
  for insert with check (auth.uid() = user_id);
create policy "own prefs update" on public.notification_preferences
  for update using (auth.uid() = user_id);

-- auto-create a row on signup
create or replace function public.handle_new_user_notification_prefs()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.notification_preferences(user_id) values (new.id)
  on conflict do nothing;
  return new;
end;$$;

create trigger on_auth_user_created_notif_prefs
after insert on auth.users
for each row execute function public.handle_new_user_notification_prefs();
```

Backfill existing users with one `INSERT ... SELECT ... ON CONFLICT DO NOTHING`.

---

## 2. Global notification listener — `src/hooks/useGlobalMessageNotifications.ts` (new)

Mounted once in `src/pages/Index.tsx` (authenticated shell). Responsibilities:

- Load the user's `notification_preferences` row (and subscribe to updates).
- Fetch the list of conversation IDs the user belongs to, then open a single Realtime channel that listens to `INSERT` on `public.messages` filtered to those conversations.
- For each new message **not sent by me**:
  - Skip if `enabled === false`.
  - Skip if conversation is in `muted_conversations`.
  - Detect mention: regex `/@username/i` against my profile username.
  - If `mentions_only === true` and not a mention → skip.
  - Skip if it belongs to the **currently focused** conversation (already visible).
  - Resolve sender name + avatar from `profiles` (cached map).
  - If `desktop` and tab hidden → fire `new Notification(...)` via the upgraded `useNotifications` hook (icon = sender avatar, body = text or "📷 Photo" / "📎 File", `tag = conv-${conversationId}` so repeats collapse, `data.conversationId` for click-routing).
  - If `sound` → play a tiny `<audio>` chime (placed in `public/sounds/notify.mp3`, lazy-created `Audio` instance, volume 0.4). For mentions use a slightly different tone or louder.
  - Click handler focuses window and navigates to `/?c=${conversationId}` (Index reads this param to auto-select).

### Upgrades to `src/hooks/useNotifications.ts`
- Allow showing a notification even when the tab is **visible** (for mentions / other conversations) — current code blocks this. Add a `force` flag.
- Support `icon` URL (sender avatar) and `onClick` callback.
- Don't auto-prompt permission on mount; expose a `requestPermission()` the Settings page calls (better UX than auto-prompt).

---

## 3. Notification preferences UI

New component `src/components/NotificationSettings.tsx` shown inside the existing `UserProfileSheet` (or a new "Settings" section). Controls:
- Toggle: **Enable notifications** (also triggers browser permission request).
- Toggle: **Only notify on @mentions**.
- Toggle: **Play sound**.
- Toggle: **Desktop notifications**.
- Per-conversation mute toggle inside `ChatHeader` ("Mute notifications") writing into `muted_conversations` via `array_append` / `array_remove` (use a small RPC or client-side array merge with optimistic update).

All writes go through a `useNotificationPreferences()` hook that exposes `prefs`, `update(partial)`, `toggleMute(convId)`.

---

## 4. WhatsApp/Messenger-style image bubble

Update `src/components/chat/MessageBubble.tsx` image branch:

- Replace the cropped `aspectRatio={4/3}` + `object-cover` thumbnail with an aspect-preserving image:
  - `LazyImage` with **no fixed aspectRatio** (let it use natural ratio). Add `className="object-contain max-h-[420px] w-auto"` and `wrapperClassName="rounded-2xl bg-black/5 max-w-full"`.
  - Bubble background becomes transparent/padding-less when the message is image-only (no text, no reply): `p-1` with `bg-card` instead of the colored bubble; mirror WhatsApp where the photo is the bubble.
  - When there's a caption, keep the colored bubble and place the image above the text inside it, full bubble width.
- Overlay a small pill at bottom-right of the image with timestamp + `renderStatus()` icon (translucent black background, white text) — exactly like the screenshot.
- Increase responsive max-width: `max-w-[260px] sm:max-w-[340px] md:max-w-[380px]`.
- Keep the existing tap → `ImageLightbox` and the floating Download button.
- For multi-line captions, ensure the existing `[overflow-wrap:anywhere]` rules continue to apply.

Optional polish: store `width`/`height` from the `onLoad` event into local state so the placeholder reserves the correct aspect ratio (prevents layout jump) without forcing a crop.

---

## 5. Cleanup in `ChatView.tsx`

- Remove the local `showNotification(...)` call from the per-conversation Realtime handler (the new global listener owns this), so notifications are not duplicated and so they fire even when the user is on a different conversation.
- Keep `scrollToBottom` and seen-marking behavior unchanged.

---

## Files

**Create**
- `supabase/migrations/<timestamp>_notification_preferences.sql`
- `src/hooks/useGlobalMessageNotifications.ts`
- `src/hooks/useNotificationPreferences.ts`
- `src/components/NotificationSettings.tsx`
- `public/sounds/notify.mp3` (small royalty-free chime — fetched via curl during implementation)

**Edit**
- `src/hooks/useNotifications.ts` — add `force`, avatar icon, click routing, drop auto-prompt.
- `src/pages/Index.tsx` — mount `useGlobalMessageNotifications()`; read `?c=` query param to auto-open a conversation from a notification click.
- `src/components/chat/ChatView.tsx` — remove inline `showNotification` call.
- `src/components/chat/ChatHeader.tsx` — add "Mute notifications" toggle for the active conversation.
- `src/components/chat/UserProfileSheet.tsx` — embed `<NotificationSettings />`.
- `src/components/chat/MessageBubble.tsx` — new WhatsApp-style image rendering with overlaid timestamp pill.

---

## Verification
- `bunx tsc --noEmit`
- Manually: open two browser sessions, send messages from A → B in different conversations and confirm B gets a desktop notification + sound when on a different chat or tab; toggle "mentions only" and verify non-mention messages are suppressed; mute a conversation and verify silence; send an image and confirm it renders large, uncropped, with the timestamp pill overlay.
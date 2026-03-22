

# Plan: Make Admin + Push Notifications

## Step 1: Make "Mohammad Saifuddin" an Admin
Use the database insert tool to update the user_roles table, changing the role for user_id `5072f4a7-cbe5-46c6-ba5c-61f41908b520` from `user` to `admin`.

## Step 2: Push Notifications for New Messages

### Database
- Create a `push_subscriptions` table to store browser push subscription data (endpoint, p256dh key, auth key) per user, with RLS policies.

### Edge Function: `send-push-notification`
- Triggered from the frontend when a new message is received via Realtime
- Uses the Web Push API (VAPID) to send notifications to the recipient's subscribed devices
- Requires generating VAPID keys and storing them as secrets

### Frontend Changes
- **Service Worker**: Register a service worker (`public/sw.js`) to handle push events and display notifications
- **Notification Permission**: Add a prompt/button in the UI (settings or on first load) to request notification permission
- **Subscribe Logic**: On permission grant, subscribe to push via the browser Push API and save the subscription to `push_subscriptions` table
- **Trigger on New Message**: When a Realtime message arrives and the tab is not focused, invoke the edge function to push-notify the recipient

### Required Secrets
- `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY` — generated VAPID key pair for Web Push

### Alternative: Simpler Browser Notifications
Instead of full Web Push (which needs VAPID keys), use the simpler **Notification API** directly in the browser — no edge function or VAPID keys needed. This works when the app tab is open but not focused. Notifications show natively in the OS notification area.

**Recommendation**: Start with the simpler Browser Notification API (no secrets needed), which covers the common case of notifying users when they have the app open but are on another tab. This can be upgraded to full Web Push later.

### Implementation (Browser Notifications approach)
1. **Request permission** on app load or via a settings toggle
2. **Show notification** when a Realtime message arrives and `document.hidden === true`
3. **Click handler** focuses the app and navigates to the conversation
4. Add notification preference to user profile or local storage

### Files to Create/Edit
- `src/hooks/useNotifications.ts` — permission request + notification display logic
- `src/components/chat/ChatView.tsx` — integrate notification on incoming message
- `src/pages/Index.tsx` — request notification permission on mount
- Database: update user_roles row for admin


## Plan to fix slow loading and repeated reload behavior

### What I found
- The hosted backend is healthy, so this looks like app-side/network-load behavior rather than an outage.
- First load is making repeated duplicated requests, especially:
  - `conversation_participants` 4 times
  - notifications 2 times
  - contacts 2 times
  - conversation summaries 2 times
  - profile online/session PATCH requests immediately on load
- The main chat screen also loads several live features at startup even when the user has not opened a chat: stories, notifications, global message listener, audio-call listener, telemetry, online/session updates.

### Changes I will make
1. **Stop duplicate startup fetches**
   - Guard `ConversationList` so it does not run the same chat-list fetch twice during initial mount/dev remounts.
   - Guard global message notification setup so the same `conversation_participants` fetch/subscription is not started repeatedly.
   - Keep all existing chat behavior intact.

2. **Make notifications lazy**
   - Change the top-right bell so initial page load only fetches a lightweight unread count.
   - Load the full 50-notification list and actor profiles only when the user opens the bell.
   - Keep realtime unread badge updates working.

3. **Reduce repeated profile PATCH load**
   - Debounce/throttle online/session profile updates in `AuthContext` so focus/visibility/auth initialization does not send multiple PATCH requests back-to-back.
   - Keep online status and single active session protection working.

4. **Lazy-load heavier non-critical features after the chat list paints**
   - Delay stories bar and call overlay/listeners until after the first screen is visible.
   - This keeps the chat list usable faster and reduces startup requests.

5. **Database performance safety migration**
   - Add safe indexes for the hot reads if missing, especially notification ordering and story expiry ordering.
   - No table removals, no destructive changes, and RLS/security rules stay unchanged.

### Validation
- Re-check browser performance/network after changes.
- Confirm startup requests drop and no repeated reload loop appears.
- Confirm the chat list, notification bell, stories, and calls still open normally.
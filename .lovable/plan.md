
# Real-Time Messaging App — Full Build Plan

## 1. Backend Setup (Supabase)

### Database Tables
- **profiles** — user_id, username, unique_id (#XXXXX), avatar_url, bio, status, is_online, last_seen
- **user_roles** — user_id, role (enum: user, admin) — secure role-based admin
- **contacts** — user_id, contact_id, relationship_type (enum: friend, best_friend, brother, sister, girlfriend, boyfriend, husband, wife), nickname
- **conversations** — id, type (direct), created_at
- **conversation_participants** — conversation_id, user_id
- **messages** — id, conversation_id, sender_id, content, message_type (text/image/file), status (sent/delivered/seen), created_at
- **stories** — id, user_id, media_url, text_overlay, created_at, expires_at (24hr)
- **story_views** — story_id, viewer_id, viewed_at

### Auth & Storage
- Email/password auth with Supabase Auth
- Storage buckets: avatars, message-attachments, stories
- RLS policies on all tables

### Real-Time
- Supabase Realtime subscriptions for messages, typing indicators, and online status

## 2. Pages & Features

### Auth Pages
- **Login** — email/password with dark themed form
- **Register** — generates unique ID (#XXXXX), email/password
- **Forgot/Reset Password** — standard recovery flow

### Main Chat Layout (WhatsApp-style)
- **Left sidebar**: conversation list, search, user profile mini-card
- **Right panel**: active chat view
- Mobile: full-screen switching between list and chat

### Chat Features
- Real-time message sending/receiving via Supabase Realtime
- Emoji picker integration
- Image/file upload with preview
- Message status indicators (sent ✓, delivered ✓✓, seen ✓✓ blue)
- Typing indicator (broadcast via Supabase Realtime)
- Infinite scroll for message history

### 💝 Relationship-Based Chat Customization (Core Feature)
- Assign relationship type per contact
- Dynamic chat themes per relationship:
  - **Friend** — neutral dark theme, blue accents
  - **Best Friend** — vibrant purple/orange theme
  - **Girlfriend/Boyfriend** — pink/red romantic theme with hearts bg
  - **Family (Brother/Sister)** — warm green/teal theme
  - **Husband/Wife** — elegant gold/burgundy theme
- Relationship-specific emoji quick-picks
- Smart reply suggestions based on relationship type

### User Profile
- Edit avatar, bio, status
- Display unique ID for sharing
- Online/offline indicator (green dot)

### Search
- Search users by unique ID or name
- Add to contacts with relationship assignment

### Stories
- Create story: upload image/video + text overlay
- View stories carousel (auto-advance)
- 24-hour expiration (database query filter)
- View count and seen list

### Admin Panel (role-based, secure)
- Dashboard with user count, message stats, activity charts
- User management: view, ban/unban users
- Reports management
- Protected by database role check (not hardcoded credentials)
- First admin assigned via database migration

## 3. UI/UX Design

- **Dark-first theme** with vibrant accent colors
- Smooth page transitions and message animations
- Dark/light mode toggle
- Mobile-first responsive layout
- Glass-morphism cards and subtle gradients
- Custom scrollbars and modern input styling

## 4. Security
- RLS on all tables
- Input validation with Zod
- Secure file upload size limits
- Admin role stored in separate user_roles table (never client-side)

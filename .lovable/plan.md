# Fix: "invalid input value for enum message_type: video"

## Root cause

The Postgres `message_type` enum is missing the `'video'` value. Current values: `text, image, file, audio, view_once_image`. The client correctly tags video uploads as `'video'` (in `ChatView.tsx`), but the insert into `messages` is rejected by Postgres because the enum doesn't accept it. That's why the upload appears to "succeed" (the file lands in storage) but the message bubble fails with the red toast.

## Fix

One-line migration: add `'video'` to the `message_type` enum.

```sql
alter type public.message_type add value if not exists 'video';
```

That's it. No client changes needed — `ChatView.tsx` and `MessageBubble.tsx` already handle the `'video'` type end-to-end (preview, playback, download).

## Out of scope

- The previous storage-bucket fix (200 MB limit + extra mime types) stays.
- No schema changes to the `messages` table itself.

## Goal

Make the preview URL (`preview--ai-bro2024.lovable.app`) accessible to anyone without requiring a Lovable platform login.

## What I'll Do

Update the project's publish visibility setting from `private` to `public` using the `publish_settings--update_visibility` tool.

## Effect

- **Public site** (`https://ai-bro2024.lovable.app`) — already public, no change.
- **Preview site** (`https://preview--ai-bro2024.lovable.app`) — will become accessible to anyone with the link, no Lovable login required.

## Note

This affects visibility only — your app's own ChatVibe sign-in screen still protects user data via Supabase Auth. Visitors will reach the login screen but cannot access protected routes without an account.

Approve to apply.
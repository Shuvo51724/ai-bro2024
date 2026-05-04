## Diagnosis

The white screen happens on the **preview URL** (`https://id-preview--4d40f181-….lovable.app`). This URL is a Lovable editor preview and always sits behind Lovable's auth bridge — it tries to redirect to `lovable.dev/auth-bridge?...` and shows white if the visitor isn't signed into Lovable.

Verified the **published URL** (`https://ai-bro2024.lovable.app`) loads correctly and shows the ChatVibe login page — no fix needed there. Publish visibility is already `public`.

```text
preview URL     → requires Lovable login (always)        → white for guests
published URL   → public, shows ChatVibe login           → works
```

## What to do

There is no code change that can make the `id-preview--…` URL publicly accessible. That URL is reserved for editing inside Lovable.

**Share the published URL instead:**

```text
https://ai-bro2024.lovable.app
```

Anyone can open it without a Lovable account and will see the ChatVibe sign-in screen.

## If a temporary public preview is also needed

For a time-limited public preview link (7 days, no Lovable login required), use **Share → Share preview** in the Lovable editor. That generates a public preview URL distinct from the editor preview URL.

## No code changes required

This plan does not modify the codebase. Approving simply confirms the explanation; I'll then send the working public link and instructions in the next reply.
# ChatVibe

A real-time chat app built with **Vite + React + TypeScript** and Lovable Cloud.

## Sharing your app

There are two URLs — only one is meant to be shared with users:

| URL | Who can open it | Use it for |
|---|---|---|
| `https://ai-bro2024.lovable.app` | Anyone with the link | **Share this with users.** This is the public, published app. |
| `https://id-preview--4d40f181-…lovable.app` | Only people logged into Lovable with editor access | Internal preview while editing. Sharing this with users will show a blank page or login prompt. |

If a visitor lands on the editor preview URL, the app now automatically redirects them to the public site, so no one ever sees a blank screen.

## Self-hosting (Hostinger / any static host)

This project is a **Vite Single Page App** — it is NOT a Next.js app and should
not be deployed as a Node/Next server. Doing so causes the "infinite loading"
and slow chat behavior some users have seen.

### Build

```bash
npm install
npm run build
```

The static site is produced in `dist/`. Upload the contents of `dist/` to your
host's public folder (on Hostinger: `public_html`).

### Required env vars at build time

Make sure these are present in `.env` **before** running `npm run build` (Vite
inlines them into the bundle):

```
VITE_SUPABASE_URL=...
VITE_SUPABASE_PUBLISHABLE_KEY=...
VITE_SUPABASE_PROJECT_ID=...
```

If they are missing, the app will load but every backend call will fail and the
chat will appear stuck.

### SPA fallback (deep links / refresh)

Configure the host to serve `index.html` for any unknown path so React Router
deep links work on refresh. On Apache/Hostinger, drop this `.htaccess` next to
`index.html`:

```
<IfModule mod_rewrite.c>
  RewriteEngine On
  RewriteBase /
  RewriteRule ^index\.html$ - [L]
  RewriteCond %{REQUEST_FILENAME} !-f
  RewriteCond %{REQUEST_FILENAME} !-d
  RewriteRule . /index.html [L]
</IfModule>
```

On Nginx:

```
location / { try_files $uri /index.html; }
```

### Local development

```bash
npm install
npm run dev
```

Open http://localhost:8080.

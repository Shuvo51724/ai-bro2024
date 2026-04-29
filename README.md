# ChatVibe

A real-time chat app built with **Vite + React + TypeScript** and Lovable Cloud.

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

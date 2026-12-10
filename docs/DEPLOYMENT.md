# Deployment

KARVEX is two parts: a **Supabase project** (database, auth) and a **static site on Cloudflare Workers**.
Run two of each: **staging** and **production**. Never point a local dev build at production.

| | Staging | Production |
|---|---|---|
| Supabase project | `karvex-staging` | `karvex-prod` (Pro plan or higher) |
| Cloudflare Worker | `karvex-staging` (`*.workers.dev`) | `karvex` (custom domain) |
| GitHub environment | `staging` | `production` (required reviewers) |

## 1. Supabase (once per environment)

1. **Create the project** in region `ap-south-1` (Mumbai). Production: Pro plan, and turn on PITR if
   you can afford it (see BACKUP_AND_RECOVERY.md).
2. **Apply migrations** with the Supabase CLI (never paste them into the SQL editor piecemeal):
   ```sh
   npx supabase login
   npx supabase link --project-ref <ref>
   npx supabase migration list          # what is already applied remotely
   npx supabase db push --dry-run       # review what will run
   npx supabase db push
   ```
   Migrations are applied in filename order and are forward-only. For an existing production
   database: take a backup first (BACKUP_AND_RECOVERY.md) and run the same push on staging, loaded
   with a copy of production data, before production. `20261210000002_read_api.sql` backfills a
   `paid` column on every bill. It runs inside one transaction, and on a large table it briefly locks `vouchers`.
3. **Authentication → URL Configuration**
   - Site URL: `https://app.<your-domain>` (staging: `https://karvex-staging.<account>.workers.dev`)
   - Redirect URLs: the site URL itself and `<site URL>/reset-password`. Do not add wildcards.
4. **Authentication → Providers → Email:** confirm email ON, secure email change ON,
   minimum password length 10 or more. Turn on leaked-password protection (Pro).
5. **Authentication → Multi-Factor:** TOTP enabled. (Users enrol in *Account*; once a user has
   a verified factor, the database refuses their requests until they finish the second step.)
6. **Authentication → Attack Protection:** enable CAPTCHA, provider *Turnstile*, paste the Turnstile
   **secret** key. Set `VITE_TURNSTILE_SITE_KEY` at the same time, or nobody can sign in.
7. **Authentication → SMTP:** set a real SMTP sender (Resend, Postmark, Amazon SES, …). The built-in
   sender is rate-limited to a few emails an hour and is not meant for production.
8. **Authentication → Rate limits:** review the sign-up, sign-in and OTP limits.
9. **API settings:** keep only the `public` schema exposed. Do not create extra API keys. The
   service_role / `sb_secret_` key is never used by this app. Do not put it in GitHub or Cloudflare.
10. **Database → Backups:** confirm daily backups are listed (Pro).

## 2. Cloudflare

1. Create an API token from the *Edit Cloudflare Workers* template, scoped to this account only.
   Note the account ID.
2. Staging deploys to `karvex-staging.<account>.workers.dev` (`workers_dev: true`).
3. **Custom domain (production):** add the domain to Cloudflare (nameservers moved to Cloudflare), then
   uncomment `routes` under `env.production` in `wrangler.jsonc`:
   ```jsonc
   "routes": [{ "pattern": "app.example.in", "custom_domain": true }]
   ```
   Cloudflare issues the certificate. Then set SSL/TLS mode *Full (strict)*, *Always Use HTTPS* ON,
   minimum TLS 1.2, and HSTS (the app already sends `Strict-Transport-Security`).
4. **Turnstile:** create a widget (Managed mode) for the production hostname (and one for staging),
   copy its site key (GitHub variable) and secret key (Supabase, step 1.6).
5. Optional: Web Analytics is not used. If you add it, the CSP in `vite.config.ts` must allow it.

## 3. GitHub

Repository → Settings → Environments → create `staging` and `production`.

- `production` → **Required reviewers**: you. Deployment branches: `main` only.
- Per environment, **Variables** (public, built into the site): `VITE_SUPABASE_URL`,
  `VITE_SUPABASE_PUBLISHABLE_KEY`, `VITE_TURNSTILE_SITE_KEY`, `VITE_SENTRY_DSN` (optional).
- Per environment, **Secrets**: `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`.
- Branch protection on `main`: require the CI workflow to pass and a pull request.

## 4. Releasing

1. Merge to `main` after CI passes.
2. Database changes first: `supabase db push` to staging, check it, then to production. Migrations
   must stay compatible with the version of the site that is currently live (add before you remove).
3. Actions → **Deploy** → `staging`. Smoke test: sign up, confirm email, sign in with MFA, create a
   bill, record a payment, print, view reports.
4. Actions → **Deploy** → `production` (waits for approval).
5. Check the browser console on production for CSP violations and Sentry for new errors.

## 5. Rollback

- **Site:** Cloudflare dashboard → Workers → `karvex` → Deployments → roll back to the previous version,
  or `npx wrangler rollback --env production`. Takes effect in seconds. Each deploy is labelled with its
  commit SHA.
- **Database:** migrations are not reversed automatically. For a bad *function* change, write a new
  migration restoring the previous definition (copy it from the earlier migration file) and push it.
  For bad *data* or a destructive schema change, restore from backup (BACKUP_AND_RECOVERY.md).
  This is why destructive changes (dropping columns or tables) ship in a separate later release.
- Roll back the site and the database together only if the new site needs the new schema.

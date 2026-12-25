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
   `20261211000001_licensing.sql` gives **every existing owner a 72-hour trial starting when the migration
   runs**. After that they are read-only until an admin activates a plan, so activate paying customers
   (OPERATIONS.md) within those 72 hours. `20261211000002_credit_notes_and_statement_pages.sql` changes
   the `bill_rows`/`party_balance_rows` views and replaces `party_statement` (the old two-argument
   version is dropped). Deploy the site built from the same commit right after it.
3. **Authentication → URL Configuration**
   - Site URL: `https://app.<your-domain>` (staging: `https://karvex-staging.<account>.workers.dev`)
   - Redirect URLs: the site URL itself and `<site URL>/reset-password`. Do not add wildcards.
4. **Authentication → Providers → Email:** confirm email ON, secure email change ON,
   minimum password length 10 or more. Turn on leaked-password protection (Pro).
5. **Authentication → Multi-Factor:** TOTP enabled. (Users enrol in *Account*; once a user has
   a verified factor, the database refuses their requests until they finish the second step.)
6. **Authentication → Attack Protection:** enable CAPTCHA, provider *Turnstile*, paste the Turnstile
   **secret** key. Set `VITE_TURNSTILE_SITE_KEY` at the same time, or nobody can sign in. A staging or
   production build fails if `VITE_TURNSTILE_SITE_KEY` is missing, so the CAPTCHA cannot be dropped
   silently from the site. The Supabase side is still a dashboard setting: check it after every change.
7. **Authentication → SMTP (Resend):** verify the sending domain in Resend (SPF, DKIM and DMARC DNS
   records), create an API key limited to *Sending access*, then in Supabase set host `smtp.resend.com`,
   port `465`, user `resend`, password = that API key, sender `no-reply@<your-domain>`. The built-in
   sender allows a few emails an hour and is not for production. Send yourself a sign-up confirmation
   and a password reset and check both links land on the site URL.
8. **Authentication → Rate limits:** sign-ups/sign-ins per IP (e.g. 30 per 5 min), token
   refreshes (default), email sends per hour (raise once SMTP is set, e.g. 30), OTP/verification
   (default). The database also limits each account: 300 writes and 120 admin calls per 5 minutes,
   30 plan activations per hour (`public.rate_limits`, editable by SQL only).
9. **API settings:** keep only the `public` schema exposed. Do not create extra API keys. The
   service_role / `sb_secret_` key is never used by this app. Do not put it in GitHub or Cloudflare.
10. **Database → Backups:** confirm daily backups are listed (Pro).
11. **First platform admin** (production and staging, once): the admin signs up normally, confirms their
    email, enrols TOTP in *Account*, then the project owner runs in the SQL editor:
    ```sql
    insert into public.platform_admins (user_id, note)
    select id, 'founder, added <date>' from auth.users where email = 'admin@example.in';
    ```
    No function or API can add an admin; only someone with database access can. The admin panel is at
    `/admin` and works only in a session verified with MFA. Remove an admin with
    `delete from public.platform_admins where user_id = '…';`. Keep the list short.
12. **Prices:** set them in the admin panel (*Prices*) or leave them empty ("price to be announced").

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

## 5. Monitoring

- **Sentry** (free tier is enough): create a project (Browser JavaScript), put its DSN in the
  `VITE_SENTRY_DSN` GitHub variable and redeploy. Events are scrubbed in `src/lib/monitoring.ts`
  (no default PII, emails/GSTINs/phone numbers/tokens removed). Turn on an alert for new issues.
- **Uptime:** a free external monitor (UptimeRobot, Better Stack, or Cloudflare Health Checks on a paid
  plan) checking `https://app.<domain>/` every 5 minutes, and Supabase's status page by email.
- **Weekly:** Supabase → Reports (API errors, database CPU and disk), Sentry issues, and in SQL
  `select user_id, bucket, hits from public.rate_counters where hits >= 300;` for accounts hitting the write limit.

## 6. Launch checklist (in order)

1. Staging Supabase project: steps 1.1–1.12. Staging Worker deployed from the release commit.
2. On staging: sign up (CAPTCHA shown, confirmation email arrives via Resend), confirm, create the
   business (trial starts, 7 days shown), create a bill, a payment and a credit note, print, export.
   Reset the password from the email link. Enrol MFA, sign out and back in.
3. On staging as the admin (MFA): find the test account, activate Pro 2 years with a test payment
   reference, check the customer's *Subscription* page, suspend and restore it.
4. Let a staging trial expire (or, for a test account, move both `trial_started_at` and `trial_ends_at` in
   `public.account_licenses` back by 73 hours via SQL): new
   bills must be refused, viewing/printing/export must still work.
5. Production: backup (BACKUP_AND_RECOVERY.md), then `supabase db push --dry-run`, then `db push`.
6. Production steps 1.3–1.12 (auth URLs, email, MFA, Turnstile, Resend, rate limits, first admin, prices).
7. Activate existing paying customers within 72 hours of the migration.
8. Cloudflare custom domain, HTTPS settings (§2.3), Turnstile widget for the production hostname.
9. Deploy production from GitHub Actions (approval required). Repeat step 2 on production with a real account.
10. Sentry DSN and the uptime monitor (§5). Publish the privacy policy and terms (after legal review).

## 7. Rollback

- **Site:** Cloudflare dashboard → Workers → `karvex` → Deployments → roll back to the previous version,
  or `npx wrangler rollback --env production`. Takes effect in seconds. Each deploy is labelled with its
  commit SHA.
- **Database:** migrations are not reversed automatically. For a bad *function* change, write a new
  migration restoring the previous definition (copy it from the earlier migration file) and push it.
  For bad *data* or a destructive schema change, restore from backup (BACKUP_AND_RECOVERY.md).
  This is why destructive changes (dropping columns or tables) ship in a separate later release.
- Roll back the site and the database together only if the new site needs the new schema.

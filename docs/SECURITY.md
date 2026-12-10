# Security

## Model

- The browser holds only the Supabase **publishable** key. The app refuses to start if it is given a
  secret or service_role key (`src/lib/env.ts`). Every request runs as the signed-in user.
- **Row-Level Security** on every table: a user sees only businesses they are a member of. Roles:
  `owner` (everything), `staff` (records, no settings/members), `accountant` (read-only, plus the audit log).
- **Writes go through database functions** (`save_voucher`, `save_payment`, `save_expense`,
  `cancel_*`, `adjust_stock`, …). They check the role, validate every field, compute GST and totals
  themselves (amounts sent by the browser are ignored), update stock and payments in the same
  transaction, and reject replays via request keys. Direct table writes are revoked except simple
  item/party edits, and `stock` cannot be written directly.
- **Integrity in the database:** bills cannot be overpaid, stock cannot go negative, invoice numbers are
  unique per financial year and never reused, cancelled bills cannot be edited. Stock movements and
  the audit log are append-only (no update, delete or truncate).
- **MFA (TOTP)** is available. Once a user has a verified factor, RLS gives them nothing until the session
  is `aal2`, so a stolen password alone is not enough.
- **Turnstile CAPTCHA** on sign-up, sign-in and password reset. Staging and production builds fail
  without a site key; the matching Supabase setting must be checked by hand (DEPLOYMENT.md §1.6).
- **Licensing is enforced in the database.** A `BEFORE` trigger on every financial table (items, parties,
  bills and lines, payments, expenses, stock movements, credit notes) refuses writes with `KX402` when no
  owner of the business has an active trial or plan, or the account is suspended, whatever the client
  (RPC or direct REST call). The state is computed from server timestamps on each request (no scheduled
  job). The result is cached for the rest of the transaction in the setting `karvex.licensed`, which is
  transaction-local, so it cannot carry over to another request. Reads, exports, printing and account
  security stay available. Licence, payment, price and admin tables have RLS on with no policies and no
  grants: customers cannot read or change them except through `subscription_status()` (own data only).
- **Trial:** 72 hours from creating the first business, only after email confirmation, once per user and
  once per normalised email address (`trial_grants` survives account deletion).
- **Platform admins** are rows in `platform_admins`, insertable only with database access. Every admin
  function requires that row *and* an `aal2` (MFA-verified) session, is rate limited, and writes an
  append-only `admin_actions` entry. Admins see account, plan and payment data and business names only:
  the admin functions cannot read invoices, parties or ledgers, and RLS gives admins no extra rows.
- **Rate limits per account** in the database: 300 writes, 120 admin calls per 5 minutes and 30 plan
  activations per hour (`KX429`). Reads are not limited (see risks).
- **Headers** (`dist/_headers`): strict CSP (`script-src 'self'`, no eval, `frame-ancestors 'none'`,
  `connect-src` limited to the Supabase project), HSTS, `X-Content-Type-Options`, `Referrer-Policy`,
  `Permissions-Policy`. No third-party scripts, fonts or images (checked by an e2e test).
- **Error reports** (Sentry, optional) are scrubbed of emails, GSTINs, phone numbers and tokens.
- Git history contains no secrets (checked during hardening).

Verified by 282 pgTAP assertions (access control across businesses and roles, RLS on every table, no
anonymous access, an allowlist of callable `SECURITY DEFINER` functions, licensing and expiry on every
write path, admin rules, arithmetic, numbering, idempotency, credit notes) plus integration tests with
concurrent requests and e2e tests.

## Residual risks

Ordered by priority. **H** = fix before or soon after launch, **M** = plan it, **L** = accept or monitor.

| # | Risk | Level | Mitigation / next step |
|---|---|---|---|
| 1 | **MFA is optional for customers.** An owner with only a password can be phished. (Admins must use MFA.) | H | The Account page recommends it. Consider requiring `aal2` for owners later. |
| 2 | **Supabase CAPTCHA setting is manual.** The site cannot be built without a site key, but if the secret is removed in Supabase, sign-up can be scripted. | M | Check after every environment change (DEPLOYMENT.md §1.6). |
| 3 | **Session tokens in `localStorage`** (Supabase default). Any XSS could read them. | M | Strict CSP with no inline scripts. Keep dependencies updated. |
| 4 | **Reads are not rate limited** per account (writes, admin calls and activations are). A signed-in user can loop report calls. | M | Reports are paged/bounded; watch Supabase API reports. Add a read limit if abused. |
| 5 | **Admin access is powerful for licences.** A compromised admin account can activate or suspend any customer (not read their books). | M | Keep one or two admins, MFA required, every action logged. Review `admin_actions` monthly. |
| 6 | **Plan payments are recorded by hand.** Nothing checks a payment reference against a bank. | M | Activate only after the money is seen in the bank; the reference is unique, so it cannot be used twice. |
| 7 | **Bills without credit notes can still be edited** (logged in the audit log). | M | See CA_REVIEW.md. Bills with a credit note are locked. |
| 8 | **Unbounded growth** of `audit_log`, old request keys and `rate_counters` (one row per user and bucket). | L | Fine for years at small-business volume. Plan archiving above a few million rows. |
| 9 | **Backups:** Pro daily backups lose up to 24 h. A Supabase project restore has not been rehearsed (a local dump/restore has). | M | BACKUP_AND_RECOVERY.md: nightly off-site dump, restore test on staging, PITR when affordable. |
| 10 | **Personal data (DPDP Act 2023).** Data access, export, correction and closure are a manual support process; the privacy policy and terms are unreviewed templates. | M | Legal review before launch (docs/legal/). OPERATIONS.md describes the process. |
| 11 | **`style-src 'unsafe-inline'`** in the CSP (UI library and print). | L | Low impact without script injection. |
| 12 | **Supply chain:** GitHub Actions pinned to major tags, not SHAs. | L | Pin actions to SHAs. Enable Dependabot security updates. |
| 13 | **Email enumeration** through sign-up and reset responses (Supabase behaviour). | L | Accept. CAPTCHA limits bulk probing. |
| 14 | **Unknown asset paths return the app's HTML** (SPA fallback) instead of 404. | L | Harmless; noted so it is not mistaken for a bug. |
| 15 | **No independent penetration test.** | M | Get one before onboarding many paying businesses. |

## Reporting

Report suspected vulnerabilities to the owner privately (add a `security@` address before launch);
do not open public GitHub issues for them.

## Operational rules

- Never use the service_role key in the app, scripts committed to git, or CI.
- Database changes only through migrations reviewed in a pull request, never ad hoc SQL in production.
- Production Supabase dashboard access: owner only, with MFA on the Supabase and Cloudflare accounts
  and on GitHub.

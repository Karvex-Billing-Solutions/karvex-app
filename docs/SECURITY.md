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
- **Turnstile CAPTCHA** on sign-up, sign-in and password reset (when configured).
- **Headers** (`dist/_headers`): strict CSP (`script-src 'self'`, no eval, `frame-ancestors 'none'`,
  `connect-src` limited to the Supabase project), HSTS, `X-Content-Type-Options`, `Referrer-Policy`,
  `Permissions-Policy`. No third-party scripts, fonts or images (checked by an e2e test).
- **Error reports** (Sentry, optional) are scrubbed of emails, GSTINs, phone numbers and tokens.
- Git history contains no secrets (checked during hardening).

Verified by 148 pgTAP assertions (access control across businesses and roles, arithmetic, numbering,
idempotency) plus integration and e2e tests.

## Residual risks

Ordered by priority. **H** = fix before or soon after launch, **M** = plan it, **L** = accept or monitor.

| # | Risk | Level | Mitigation / next step |
|---|---|---|---|
| 1 | **MFA is optional.** An owner with only a password can be phished, and the attacker gets every record. | H | Prompt owners to enrol at first sign-in, and later require `aal2` for owners in `member_role()`. |
| 2 | **CAPTCHA depends on configuration.** If `VITE_TURNSTILE_SITE_KEY` or the Supabase CAPTCHA setting is missing, sign-up and sign-in can be scripted. | H | Deployment checklist (DEPLOYMENT.md §1.6). Check it after every environment change. |
| 3 | **Session tokens in `localStorage`** (Supabase default). Any XSS could read them. | M | Strict CSP with no inline scripts limits XSS. Keep dependencies updated (Dependabot/`npm audit` in CI). |
| 4 | **No per-user rate limit on RPCs.** A signed-in user can call `save_*` or reports in a loop. Supabase's own limits cover auth endpoints only. | M | Watch usage. If abused, add a Cloudflare/Supabase rate limit or a per-user counter in the functions. |
| 5 | **`party_statement` returns a party's whole history in one response.** About 4 MB / 200 ms for a party with 20,000 bills. | M | Add date range/paging before a customer has years of history. |
| 6 | **Edits to issued invoices are allowed** (logged in the audit log). A user could quietly change a sent invoice. | M | See CA_REVIEW.md. Consider locking bills after a period or filing, with credit notes for changes. |
| 7 | **Unbounded growth** of `audit_log` (about 4–5 rows per bill) and old request keys (cleaned 1% of the time). | L | Fine for years at small-business volume. Plan archiving above a few million rows. |
| 8 | **Backups:** with Pro daily backups only, up to 24 h of invoices can be lost. Restoring production has never been rehearsed. | M | BACKUP_AND_RECOVERY.md: nightly off-site dump, quarterly restore test, PITR when affordable. |
| 9 | **Personal data (DPDP Act 2023):** party names, phones, GSTINs, addresses. There is no account deletion, data export or privacy policy yet. | M | Add a privacy policy, terms, a data-export and account-deletion request process before public launch. |
| 10 | **`style-src 'unsafe-inline'`** in the CSP (needed by the UI library and print). | L | Low impact without script injection. Revisit if styles move to classes only. |
| 11 | **Supply chain:** GitHub Actions pinned to major tags (`@v4`), not commit SHAs. npm dependencies are pinned by lockfile. | L | Pin actions to SHAs. Enable Dependabot security updates. |
| 12 | **Email enumeration** through sign-up and reset responses (Supabase behaviour). | L | Accept. CAPTCHA limits bulk probing. |
| 13 | **No independent penetration test.** | M | Get one before onboarding many paying businesses. |

## Reporting

Report suspected vulnerabilities to the owner privately (add a `security@` address before launch);
do not open public GitHub issues for them.

## Operational rules

- Never use the service_role key in the app, scripts committed to git, or CI.
- Database changes only through migrations reviewed in a pull request, never ad hoc SQL in production.
- Production Supabase dashboard access: owner only, with MFA on the Supabase and Cloudflare accounts
  and on GitHub.

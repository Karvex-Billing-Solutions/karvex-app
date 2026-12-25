# Operations (platform admin runbook)

For the people who run KARVEX: activating plans, suspensions and customer data requests.
Setup of the first admin is in DEPLOYMENT.md §1.11.

## Plans and licence states

| Plan | Length | Price |
|---|---|---|
| Free trial | 7 days from creating the first business (server time). Once per user and per email address. | free |
| Pro 1 year | 1 calendar year | ₹5,000 (change in admin → *Prices*) |
| Pro 2 years | 2 calendar years | ₹8,000 (change in admin → *Prices*) |

The 3-year plan was retired on 2026-12-25.

Every plan has every feature. A customer's state is worked out on each request from server timestamps:

- **Trial**: `now < trial_ends_at` and no paid plan.
- **Pro**: `now < paid_until`.
- **Expired**: neither. The customer can sign in, view, print and export everything, change their
  password and MFA, and see the *Subscription* page. Every new or changed record is refused by the
  database. Nothing is deleted. Activating a plan restores access immediately.
- **Suspended** (set by an admin): treated like expired, whatever the dates, until restored.

A business is writable when **any owner** of it has an active trial or plan. Staff and accountants do
not need their own plan.

## Activating or renewing a plan

Do this only after the money has arrived in KARVEX's bank account.

1. Sign in at https://admin.karvexglobal.in (MFA code required). On staging and locally it is `/admin`.
2. Search the customer by email, name or business name. Open them.
3. *Activate plan*: choose Pro 1 or 2 years, enter the amount received, the bank or UPI payment
   reference, and the date the payment was confirmed. Type `ACTIVATE` to confirm.

What the database does, in one transaction:

- **Start date:** if the customer has a paid plan that has not ended, the new period starts at its end
  (early renewal adds the full period). Otherwise it starts now (late renewal, or upgrade from trial).
  Unused trial time is not added.
- **End date:** same day and month, 1 or 2 years later, in Indian time. A plan started on 29 February
  ends on 28 February.
- **Duplicates:** the form sends a request key, so a double click or a retried request records one
  payment. A payment reference can be used only once in total (case-insensitive); reusing it is
  refused. To correct a wrong entry, ask a developer (it is a database change, logged in
  `admin_actions`, never done silently).
- Activation does not lift a suspension. Restore separately.
- The payment is stored in `subscription_payments` with the amount, reference, payment date, plan,
  start, end and the admin who recorded it. These are KARVEX's own records and never appear in the
  customer's books.

## Suspending and restoring

Use for fraud, chargebacks or abuse, with a reason. A suspended customer keeps read and export access.
*Restore* gives back whatever their dates allow.

## Admin history

Every admin action (activation, suspension, restore, price change) is in *Admin history*, newest first,
with the admin, the customer and the details. The table cannot be edited or deleted, even by admins.
Review it monthly.

## Limits

Per account in the database: 300 writes and 120 admin calls per 5 minutes, 30 activations per hour.
A customer hitting the write limit sees "Too many requests, wait a few minutes". Change limits only by a
reviewed SQL change to `public.rate_limits`.

## Customer data requests (manual)

Answer within 30 days. Verify the requester signs in to the account or writes from its email address.
Record each request (date, account, what was done) outside the app.

- **Access / export:** the customer can do this themselves: *Settings → Data & Backup* (a .json file of every
  record), plus CSV/print from each screen. Help them if needed. Admins have no access to their records.
- **Correction:** the customer edits their own business details, parties and items. Issued invoices are
  corrected with a credit note or, where allowed, an edit (kept in the audit log).
- **Account closure:** suspend the licence, ask the customer to export first, then delete the user in
  Supabase → Authentication → Users. This removes their sign-in, memberships and licence. Their businesses'
  financial records (invoices, payments, audit log) **stay in the database** because they must be kept
  for the statutory period (CA_REVIEW.md item 19). `trial_grants` keeps the email so the trial cannot
  be restarted; `subscription_payments` keeps KARVEX's own payment records.
- **Deletion of financial records** after the retention period: not built. It needs a reviewed SQL
  procedure (the audit log and stock movements are append-only by design). Do not delete rows by hand.

## Incidents

- Suspected compromise of an admin account: remove the row from `platform_admins` (SQL editor), revoke
  the user's sessions (Supabase → Authentication → Users → sign out), review `admin_actions`.
- Data loss or a bad migration: BACKUP_AND_RECOVERY.md and DEPLOYMENT.md §7.

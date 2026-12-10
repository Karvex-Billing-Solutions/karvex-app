# Roadmap (plan only, nothing here is built unless marked)

Order reflects dependencies: roles before invitations, credit notes before e-invoicing, subscriptions
before public launch. Each item ships as its own migration + UI change with pgTAP tests, like the existing
functions.

## 1. Roles (finish what exists)
Roles `owner`, `staff`, `accountant` already exist in `business_members` and RLS.
- A *Members* screen for owners: list members, change a role, remove a member.
- RPCs `set_member_role`, `remove_member`. Owner only. Never remove or demote the last owner.
  Audit-logged.
- Optional: require MFA (`aal2`) for owners (SECURITY.md risk 1).

## 2. Invitations
- Table `invitations (business_id, email, role, token_hash, expires_at, accepted_at, invited_by)`.
  Store only the token's hash. Tokens expire after 7 days and work once.
- `invite_member(business, email, role)` (owner) creates the row. Supabase Edge Function sends the
  email through the configured SMTP with a link `/invite?token=…`.
- `accept_invitation(token)`: the signed-in user's verified email must match. Adds the membership.
- Limits: invitations per business per day, members per plan.

## 3. Debit notes and purchase returns
Sales credit notes are **built** (`save_credit_note`, separate `credit_notes` tables, invoice locked once
credited). Still to do, after the CA answers CA_REVIEW.md items 10–11a:
- Debit notes (sales) and purchase returns / supplier credit notes, on the same pattern.
- A refund voucher for a party's credit balance.
- Optionally lock invoices from edits after N days or after a period is marked filed.

## 4. Onboarding
- First-run wizard: business name, GSTIN (format and checksum validated), state, address, invoice
  prefix, logo; first item; first customer; MFA prompt.
- Sample-data toggle in a separate demo business that is easy to delete.
- Import items and parties from CSV/Excel (preview, validation report, all-or-nothing).

## 5. Online payments for plans
Plans, a 72-hour trial, server-side expiry and manual activation by an admin are **built**
(OPERATIONS.md). Not built, and only worth adding once manual activation becomes a burden:
- Payment provider checkout (Razorpay or Cashfree). A Supabase Edge Function receives the webhook,
  verifies the HMAC signature, is idempotent on the event id, and calls the same activation logic as
  `admin_activate_plan` with the service role, server-side only.
- GST invoices for KARVEX's own subscription fees (CA_REVIEW.md 17a).

## 6. E-invoice (IRN) and e-way bill
Only once credit notes exist and the CA has confirmed the invoice rules.
- Goes through a GST Suvidha Provider (GSP) API, not the IRP directly. Per-business API credentials
  stored encrypted (Supabase Vault), used only by an Edge Function.
- E-invoice: generate the INV-01 JSON from a saved invoice, submit, store IRN, ack no./date and signed
  QR. Print the QR. Cancel within 24 h through the API. After that, credit note only. Only for businesses
  above the turnover threshold (setting per business).
- E-way bill: from an invoice with vehicle number/transporter and distance; store EWB number and
  validity; Part-B update; cancellation.
- Outbound calls need a CSP/`connect-src` change only if made from the browser. Planned server-side, so no change.
- Retries via a job table, with idempotent requests and clear error messages from the portal.

## Also worth scheduling
- GSTR-1-ready exports (B2B, B2CL, B2CS, HSN summary, documents issued).
- Self-service account closure and data export requests (now a manual process, OPERATIONS.md).
- A per-account limit on report reads if abuse shows up (SECURITY.md risk 4).

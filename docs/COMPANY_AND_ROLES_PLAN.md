# Company, roles and activation: plan

Status: step 1 is built (migration `20261227000001_admin_company_names.sql`); steps 2 and 3 are plans only. Written 27 December 2026.

## Decision

Do not add a separate "organization name" field. The app already asks for a **Business name** after the
first sign-in, and each business is the company. Roles and activation build on it.

Add an "organization" level above business only if a client needs one group to manage many companies with
shared staff and billing.

## What exists today

| Need | Status |
|---|---|
| Company name | Done: required "Set up your business" screen after the first sign-in |
| Separate data per company | Done: database rules limit users to businesses they are a member of |
| Roles | Database enforces `owner`, `staff`, `accountant` and `counter` (KARVEX Shop) |
| Owner adds staff or an accountant | Missing: no screen or invitation |
| Activate/deactivate | Partly: an admin can suspend an owner's account, not one company |

How suspension works now:

- It covers every company that owner has (up to 5).
- Records become read-only. Users can still sign in, view and export.
- A company stays editable if another of its owners has an active plan or trial.

## Step 1: Company name in the admin panel (built)

- [x] Add a company name column to the admin customer list.
- [x] Make the search match company names as well as email and user ID.

One database migration and a small change to `src/views/Admin.tsx`.

## Step 2: Members screen and invitations (do next)

Finish this before promising role-based access to a client. Technical design: [ROADMAP.md](ROADMAP.md),
sections 1 and 2.

1. The owner enters an employee's email and picks a role.
2. The employee opens the email link, sets a password and lands inside that company.
3. The owner can change the role or remove the person at any time.

| Role | Can do |
|---|---|
| Owner | Everything, including settings and members |
| Staff | Daily work: bills, payments, items, parties |
| Accountant | View only |

- [ ] Members screen: list, change role, remove.
- [ ] Invitation email and accept step.
- [ ] Invited people skip "Set up your business", so they do not create a separate company by mistake.
- [ ] The last owner cannot be removed or demoted.
- [ ] An invitation works only for the email it was sent to, works once, and expires.
- [ ] Only an owner can invite people or change roles.

Start with these fixed roles. Leave custom permissions until a paying client asks.

## Step 3: Activate or deactivate one company (wait)

Needed only when a client has several companies and just one must be stopped.

- [ ] Active/inactive status on each company, changed only from the KARVEX admin panel.
- [ ] Record the reason and history of each change.
- [ ] An inactive company is read-only; viewing and exporting still work.

## Who controls what (recommended)

- **KARVEX admin:** activates or deactivates companies and plans.
- **Client's owner:** adds and removes their own staff. Cannot reactivate a suspended company.
- **Staff and accountants:** neither.

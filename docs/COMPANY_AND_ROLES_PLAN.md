# Company, roles and activation: plan

Status: step 1 is built (migration `20261227000001_admin_company_names.sql`); step 2 is built except the
activity log, which is on hold; step 3 is a plan only.
Written 27 December 2026.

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
| Owner adds staff or an accountant | Built in step 2: Settings > Members |
| Activate/deactivate | Partly: an admin can suspend an owner's account, not one company |

How suspension works now:

- It covers every company that owner has (up to 5).
- Records become read-only. Users can still sign in, view and export.
- A company stays editable if another of its owners has an active plan or trial.

## Step 1: Company name in the admin panel (built)

- [x] Add a company name column to the admin customer list.
- [x] Make the search match company names as well as email and user ID.

One database migration and a small change to `src/views/Admin.tsx`.

## Step 2: Members and invitations (built), activity log (on hold)

Built on 27 December 2026 (migration `20261227000002_members_and_invitations.sql`), not yet released.
The activity log screen is on hold.

### How it works

1. The owner opens Settings > Members, enters an employee's email and picks Staff or Accountant.
2. The app shows a ready-made message with a link. The owner sends it on WhatsApp.
3. The employee signs up, or signs in, with **that same email** and confirms it.
4. The Join screen says which company invited them and as what. **Join** takes them into the company.
5. The owner can change the role or remove the person at any time.

### Decisions

- **WhatsApp first, automatic email later.** The link alone gives no access: only the person signed in with
  the invited, confirmed email can join. So no invitation email or secret link token is needed now. This
  replaces the token design in [ROADMAP.md](ROADMAP.md), section 2.
- **One owner per company for now.** Only Staff and Accountant can be invited. The owner cannot be removed or
  demoted. A second owner's trial or plan would also keep a suspended company editable.
- **Fixed roles only.** Leave custom permissions until a paying client asks.
- **After the plan ends**, the owner cannot invite, but can still remove people and change roles.
- **At most 5 people per company**, counting the owner and open invitations.
- **KARVEX companies only.** KARVEX Shop shares the database but keeps its own counter logins.

### Roles

| Role | Can do |
|---|---|
| Owner | Everything, including settings, members and the activity log |
| Staff | Daily work: bills, payments, expenses, items, parties. Can also see reports, profit and purchase prices |
| Accountant | View only |

### Members screen (owner only)

- [x] List members with name, email, role and joining date.
- [x] Invite by email, with a WhatsApp message to share or copy.
- [x] List pending invitations, and cancel one.
- [x] Show who declined, for 30 days, with Invite again and Dismiss
      (migration `20261227000003_show_declined_invitations.sql`).
- [x] Change a member's role between Staff and Accountant.
- [x] Remove a member. Their access ends at once; the records they entered stay.

### Admin switch (KARVEX admin only)

Migration `20261227000004_admin_team_switch.sql`.

- [x] Team members On/Off for each company: open a customer in the admin panel. **Off by default for every company.**
- [x] Off: the owner cannot invite and open invitations cannot be accepted. Existing members keep working, and
      the owner can still change roles and remove people.
- [x] Each change is in the Admin history.

### Join screen (invited person)

- [x] Shown before "Set up your business", so they do not create a separate company by mistake.
- [x] Join opens the company directly. Decline continues as if there were no invitation.
- [x] A company switcher for people who belong to more than one company.

### Activity log (owner only, on hold)

The database already records who added, changed or cancelled records, and when, so past activity will show too.

- [ ] Screen with date, person, action and record (for example "Cancelled invoice INV-0012"), newest first.
- [ ] Also shows invitations, joins, role changes and removals.

### Rules the database enforces

- [x] Only the owner can invite, cancel, change roles or remove people.
- [x] The owner cannot be removed or demoted.
- [x] An invitation works only for the invited email, works once, and expires after 7 days.
- [x] An owner can send at most 20 invitations an hour.

### Database and release

One new migration, which only adds things: an `invitations` table and functions for invitations and
members. Existing companies, users and bills are not changed.

- [x] Database tests for every rule above, plus all existing KARVEX and KARVEX Shop database tests.
- [x] Browser tests for inviting, joining, declining, switching company and removing.
- [ ] Apply the migration to staging and test there.
- [ ] Back up production, apply the migration, then deploy the app. The screens need the migration first.

### Cost

WhatsApp invitations and the activity log need no paid service. If automatic emails are added later: Resend is
free up to 3,000 emails a month and 100 a day, shared with any sign-up and password reset emails sent through
the same account (checked December 2026).

## Step 3: Activate or deactivate one company (wait)

Needed only when a client has several companies and just one must be stopped.

- [ ] Active/inactive status on each company, changed only from the KARVEX admin panel.
- [ ] Record the reason and history of each change.
- [ ] An inactive company is read-only; viewing and exporting still work.

## Who controls what (recommended)

- **KARVEX admin:** activates or deactivates companies and plans, and turns team members on for a company.
- **Client's owner:** adds and removes their own staff. Cannot reactivate a suspended company.
- **Staff and accountants:** neither.

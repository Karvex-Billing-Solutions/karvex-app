# Backup and recovery

All business data lives in the production Supabase Postgres database. The website holds no data and can
be redeployed from git at any time.

## What Supabase provides

Prices below are from Supabase's published pricing as last checked; **confirm them on
supabase.com/pricing before deciding**.

| Option | Restore granularity | Retention | Approx. cost |
|---|---|---|---|
| Free plan | none usable for production | none | $0, and projects pause when idle. Not suitable. |
| Pro plan daily backups | to the last daily backup | 7 days | included in Pro (~US$25/month) |
| PITR add-on | to any second | 7 / 14 / 28 days | ~US$100 / 200 / 400 per month, needs Small compute or larger |
| Own logical dumps (below) | the moment of the dump | as long as you keep them | storage only |

## Targets

| | Without PITR (Pro + own dumps) | With PITR (7 days) |
|---|---|---|
| **RPO** (data you can lose) | up to 24 h (daily backup), or less with more frequent own dumps | about 2 minutes |
| **RTO** (time to be back) | 1–4 h: restore, check, reconnect | 1–2 h |

Recommendation: start on **Pro + a nightly logical dump kept off Supabase**, and add PITR once paying
customers depend on it. A day of lost invoices is costly but recoverable from paper/PDF copies. Losing
them for good is not acceptable.

## Own logical dump (off-site copy)

Run nightly from a trusted machine or a scheduled GitHub Action that has the connection string as a
secret (Supabase → Connect → Session pooler; use a dedicated read-only role if you add one):

```sh
pg_dump "$PROD_DB_URL" --format=custom --no-owner \
  --schema=public --schema=auth --file="karvex-$(date +%F).dump"
```

Keep the privileges in the dump (no `--no-privileges`): the app's security depends on `REVOKE`s
(customers must not be able to read licences, call internal functions or write tables directly), and a
restore without them reopens everything that Supabase grants by default.

Store dumps encrypted (e.g. `age` or an encrypted bucket), outside Supabase, for 30+ days. They contain
customer names, GSTINs and phone numbers. Treat them as sensitive personal data.

## Restore procedure

1. **Stop writes.** Roll the site back to a maintenance build, or pause the project's API, so users do
   not write into a database you are about to replace.
2. **Decide the point** to restore to (time of the incident, from Sentry/audit log/user reports).
3. **Restore to a new project first, not over production** (Supabase → Database → Backups → *Restore to
   new project*, or PITR to a chosen time). For a logical dump:
   ```sh
   pg_restore --no-owner --clean --if-exists -d "$NEW_DB_URL" karvex-YYYY-MM-DD.dump
   ```
4. **Check it:** `npx supabase migration list` matches the repo; row counts of `vouchers`, `payments`,
   `expenses` look right; the latest invoice numbers per financial year; sign in as a test user.
   Then check access is still locked down (each query must return 0):
   ```sql
   select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity;            -- tables without RLS
   select count(*) from information_schema.role_table_grants
    where table_schema = 'public' and grantee = 'anon';                                -- anon table grants
   select count(*) from information_schema.role_table_grants
    where table_schema = 'public' and grantee = 'authenticated'
      and table_name in ('account_licenses','subscription_payments','platform_admins','admin_actions',
                         'plans','trial_grants','rate_limits','rate_counters');           -- licensing tables
   ```
5. **Switch over:** either restore the same point onto production (Supabase dashboard), or point the site
   at the new project (update the GitHub variables and redeploy; auth users come with the `auth`
   schema dump, but users must sign in again).
6. **Recover the gap:** invoices issued between the restore point and the incident can be re-entered
   from printed/PDF copies. The `audit_log` table of the old database (if still readable) lists every
   change with time and user.
7. Write down what happened and what changed.

## Test it

Restore a backup into a scratch project **every quarter** and run the checks in step 4. A backup that
has never been restored is not a backup.

**Rehearsal done on 2026-12-10 (local, isolated database, not production):** a 22,159-invoice test
database (public + auth schemas) was dumped with the command above (14 MB) and restored into an empty
database in about 7 seconds. Row counts, invoice totals and the profit-and-loss report were identical;
the only restore message was the harmless "schema public already exists"; the access checks above all
returned 0. This does not test restoring a Supabase project or a Supabase backup: do that on staging
before launch.

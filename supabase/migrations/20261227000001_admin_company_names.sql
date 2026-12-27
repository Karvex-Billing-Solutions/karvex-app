-- Admin panel: show the company names in the customer list and find a customer by company name.
-- The names were already visible after opening a customer (admin_customer). Only businesses the customer
-- owns count. Nothing else changes (from 20261216000001 and 20261217000001).

begin;

create or replace function public._admin_customer_row(p_user uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'user_id', u.id, 'email', u.email, 'created_at', u.created_at, 'email_confirmed_at', u.email_confirmed_at,
    'state', public.license_state(l), 'plan', l.plan, 'trial_started_at', l.trial_started_at,
    'trial_ends_at', l.trial_ends_at, 'paid_started_at', l.paid_started_at, 'paid_until', l.paid_until,
    'suspended_at', l.suspended_at, 'suspended_reason', coalesce(l.suspended_reason, ''),
    'businesses', (select count(*) from public.business_members m where m.user_id = u.id and m.role = 'owner'),
    'company_names', coalesce((select jsonb_agg(b.name order by b.created_at, b.id)
                                 from public.business_members m join public.businesses b on b.id = m.business_id
                                where m.user_id = u.id and m.role = 'owner'), '[]'::jsonb),
    'product', public._account_product(u.id)
  )
  from auth.users u left join public.account_licenses l on l.user_id = u.id
  where u.id = p_user
$$;

create or replace function public.admin_customers(p_search text default '', p_state text default 'all',
                                                  p_limit integer default 50, p_offset integer default 0,
                                                  p_product text default 'all') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v jsonb;
begin
  perform public._require_admin();
  with f as (
    select u.*, public.license_state(l) as state, public._account_product(u.id) as product
      from auth.users u left join public.account_licenses l on l.user_id = u.id
     where not public._is_counter_account(u.id)
       and (coalesce(btrim(p_search), '') = '' or u.email ilike public.like_pattern(btrim(p_search))
            or u.id::text = btrim(p_search)
            or exists (select 1 from public.business_members m join public.businesses b on b.id = m.business_id
                        where m.user_id = u.id and m.role = 'owner'
                          and b.name ilike public.like_pattern(btrim(p_search))))
  ), g as (
    select * from f
     where (coalesce(p_state, 'all') = 'all' or state = p_state)
       and (coalesce(p_product, 'all') = 'all' or product = p_product)
  ), page as (
    select * from g order by created_at desc, id limit public.page_limit(p_limit) offset greatest(coalesce(p_offset, 0), 0)
  )
  select jsonb_build_object(
    'rows', coalesce((select jsonb_agg(public._admin_customer_row(p.id) order by p.created_at desc, p.id)
                        from page p), '[]'::jsonb),
    'count', (select count(*) from g)
  ) into v;
  return v;
end $$;

commit;

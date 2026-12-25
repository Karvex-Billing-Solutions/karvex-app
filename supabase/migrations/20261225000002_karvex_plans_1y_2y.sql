-- KARVEX plans become 1 year (Rs 5,000) and 2 years (Rs 8,000). The 3-year plan is no longer sold.
-- Prices are what the customer pays. KARVEX Shop's plans are unchanged.

begin;

insert into public.plans (code, name, years, months, product, price_inr)
values ('pro_1y', 'Pro — 1 Year', 1, 12, 'suite', 5000);

update public.plans set price_inr = 8000, updated_at = now() where code = 'pro_2y';

-- Remove the 3-year plan. If anyone already bought it, the row has to stay for their licence and
-- payment records: then it only loses its price, so no one can be sold it at the old price.
do $$
begin
  if exists (select 1 from public.account_licenses where plan = 'pro_3y')
     or exists (select 1 from public.subscription_payments where plan = 'pro_3y') then
    update public.plans set price_inr = null, updated_at = now() where code = 'pro_3y';
    raise notice 'pro_3y has been sold before: kept for those records, price removed';
  else
    delete from public.plans where code = 'pro_3y';
  end if;
end $$;

commit;

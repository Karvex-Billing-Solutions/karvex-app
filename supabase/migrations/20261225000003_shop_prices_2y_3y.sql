-- KARVEX Shop (the medicine shop app): 2 years now Rs 6,000 and 3 years Rs 8,000. The 1-year plan
-- (Rs 2,999) and KARVEX's own plans are unchanged. Licences already sold keep what was paid.

begin;

update public.plans set price_inr = 6000, updated_at = now() where code = 'shop_2y';
update public.plans set price_inr = 8000, updated_at = now() where code = 'shop_3y';

do $$
begin
  if (select count(*) from public.plans where (code, price_inr) in (('shop_2y', 6000), ('shop_3y', 8000))) <> 2 then
    raise exception 'shop_2y / shop_3y not found';
  end if;
end $$;

commit;

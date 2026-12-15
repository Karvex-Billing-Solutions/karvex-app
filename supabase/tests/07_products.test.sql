-- Two products on one database: KARVEX (suite) and KARVEX Shop. A business keeps the product it was
-- created with; owners cannot change it; the admin lists and moves customers by product.
begin;
select plan(14);

create temp table t as
  select tests.create_user('suite@prod.local') as suite_owner,
         tests.create_user('shop@prod.local') as shop_owner,
         tests.create_user('admin@prod.local') as admin,
         tests.create_user('newshop@prod.local') as new_shop;
grant all on t to public;
alter table t add column suite_biz uuid, add column shop_biz uuid;

-- Creating businesses on each website.
select tests.login_as(suite_owner) from t;
update t set suite_biz = public.create_business('Main Suite Co');
select is((select product from public.businesses where id = (select suite_biz from t)), 'suite',
  'a business created without a product is a KARVEX (suite) business');
select tests.login_as(shop_owner) from t;
update t set shop_biz = public.create_business('City Medical', 'shop');
select is((select product from public.businesses where id = (select shop_biz from t)), 'shop',
  'a business created on the Shop website is a Shop business');
select throws_ok($$select public.create_business('Odd One', 'gold')$$, 'P0001', 'Unknown KARVEX product',
  'an unknown product is refused');

-- Owners edit their details but cannot change the product.
select throws_ok(format($$update public.businesses set product = 'suite' where id = %L$$, (select shop_biz from t)),
  '42501', null, 'an owner cannot move the business to another product');
select lives_ok(format($$update public.businesses set name = 'City Medical Store' where id = %L$$, (select shop_biz from t)),
  'an owner can still edit the business details');
select is((select product from public.businesses where id = (select shop_biz from t)), 'shop', 'and the product is unchanged');
select throws_ok(format($$select public.admin_set_product(%L, 'suite')$$, (select shop_owner from t)),
  '42501', null, 'a customer cannot use the admin function to change products');

-- An account that signed up on the Shop website but has not created its business yet.
select tests.logout();
update auth.users set raw_user_meta_data = '{"product": "shop"}' where id = (select new_shop from t);

-- The admin sees customers by product.
insert into public.platform_admins (user_id, note) select admin, 'test' from t;
select tests.login_as(admin, 'aal2') from t;
select is((public.admin_overview() -> 'by_product' -> 'shop' ->> 'customers')::int, 2,
  'the overview counts Shop customers: the shop owner and the Shop sign-up');
select is((public.admin_overview() -> 'by_product' -> 'suite' ->> 'customers')::int, 2,
  'and KARVEX customers separately: the suite owner and the admin');
select is((public.admin_customers('', 'all', 50, 0, 'shop') ->> 'count')::int, 2, 'the Shop tab lists only Shop customers');
select is((select jsonb_agg(r ->> 'email' order by r ->> 'email') from jsonb_array_elements(public.admin_customers('', 'all', 50, 0, 'shop') -> 'rows') r),
  '["newshop@prod.local", "shop@prod.local"]'::jsonb, 'namely these two');

-- Moving a customer to the other product.
select lives_ok(format($$select public.admin_set_product(%L, 'shop')$$, (select suite_owner from t)),
  'the admin can move a customer to KARVEX Shop');
select tests.logout();
select is((select product from public.businesses where id = (select suite_biz from t)), 'shop', 'their business moves with them');
select is((select count(*) from public.admin_actions where action = 'set_product' and target_user = (select suite_owner from t)),
  1::bigint, 'and the change is in the admin history');

select * from finish();
rollback;

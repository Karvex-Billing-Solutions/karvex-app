-- Deleting inventory items: allowed unless an active bill uses the item; deleted bills keep their lines.
begin;
select plan(9);

create temp table t as select tests.create_user('owner@test.local') as owner;
grant all on t to public;
alter table t add column s jsonb, add column biz uuid, add column item uuid, add column bill uuid;
update t set s = tests.seed_business(owner, 'Delta Traders');
update t set biz = (s ->> 'business')::uuid, item = (s ->> 'item')::uuid;
select tests.login_as(owner) from t;

-- An item never used on a bill is deleted outright.
insert into public.items (business_id, name, unit, purchase_price, sale_price, gst_rate, stock)
  select biz, 'Unused Thing', 'Nos', 10, 20, 5, 0 from t;
select lives_ok(format($$delete from public.items where business_id = %L and name = 'Unused Thing'$$, (select biz from t)),
  'an item never used on a bill can be deleted');
select is((select count(*) from public.items where name = 'Unused Thing'), 0::bigint, 'and it is gone');

-- An item on an active bill is refused, naming the bill.
update t set bill = (public.save_voucher(biz, null, tests.sale(item, 2)) ->> 'id')::uuid;
select throws_ok(format($$delete from public.items where id = %L$$, (select item from t)),
  'P0001', null, 'an item on an active bill cannot be deleted');
select ok((select count(*) = 1 from public.items where id = (select item from t)), 'the item is still there after the refusal');

-- Once that bill is deleted (cancelled), the item can be deleted and the bill keeps its line.
select lives_ok(format($$select public.cancel_voucher(%L, %L, 'Entered by mistake')$$, (select biz from t), (select bill from t)),
  'the bill is deleted');
select lives_ok(format($$delete from public.items where id = %L$$, (select item from t)),
  'the item can be deleted once no active bill uses it');
select is((select count(*) from public.voucher_lines where voucher_id = (select bill from t)), 1::bigint,
  'the deleted bill keeps its line');
select ok((select item_id is null and name <> '' from public.voucher_lines where voucher_id = (select bill from t)),
  'the line keeps the item name and loses only the link');
select is((select count(*) from public.stock_movements where item_id = (select item from t)), 0::bigint,
  'the item''s stock history goes with it');

select * from finish();
rollback;

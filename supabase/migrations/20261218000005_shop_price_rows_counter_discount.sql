-- KARVEX Shop (medicine shops):
-- 1. The same product can be stocked at more than one price (bought in at ₹55, later at ₹60). Each price is its
--    own item row, so old pieces still sell at the old price. KARVEX items stay unique by name; shop items are
--    unique by name, size and price (kept in `variant` by a trigger, never by the app).
-- 2. Each item keeps the date its stock was last received (`received_on`).
-- 3. shop_receive_stock(): add pieces to an item and move its received date, in one step.
-- 4. The billing counter may give a discount (percent of the line). Prices stay the shop's own.

-- 1. Price rows
alter table public.items add column variant text not null default '';

create or replace function public._item_variant() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.businesses b where b.id = new.business_id and b.product = 'shop') then
    new.variant := lower(trim(coalesce(new.size, ''))) || '|' || new.sale_price::text;
  else
    new.variant := '';
  end if;
  return new;
end $$;
revoke execute on function public._item_variant() from public, anon, authenticated;

create trigger items_variant before insert or update of size, sale_price on public.items
  for each row execute function public._item_variant();

update public.items i set variant = lower(trim(i.size)) || '|' || i.sale_price::text
  from public.businesses b where b.id = i.business_id and b.product = 'shop';

drop index public.items_name_unique;
create unique index items_name_unique on public.items (business_id, lower(trim(name)), variant);

-- 2. Received date
alter table public.items add column received_on date;
grant insert (received_on) on public.items to authenticated;
grant update (received_on) on public.items to authenticated;

create or replace function public.list_items(
  p_business uuid, p_search text default '', p_limit integer default 50, p_offset integer default 0
) returns jsonb
language sql stable security invoker set search_path = '' as $$
  with a as (
    select i.id, i.name, i.sku, i.hsn, i.unit, i.purchase_price, i.sale_price, i.gst_rate, i.stock, i.reorder_level, i.updated_at,
           i.size, i.pieces, i.barcode, i.batch, i.expiry, i.received_on
      from public.items i where i.business_id = p_business
  ), f as (
    select * from a
     where coalesce(p_search, '') = '' or name ilike public.like_pattern(p_search)
        or sku ilike public.like_pattern(p_search) or hsn ilike public.like_pattern(p_search)
        or barcode = trim(p_search) or batch ilike public.like_pattern(p_search)
  ), page as (
    select * from f order by lower(name), sale_price, id limit public.page_limit(p_limit) offset greatest(coalesce(p_offset, 0), 0)
  )
  select jsonb_build_object(
    'rows', coalesce((select jsonb_agg(to_jsonb(page) order by lower(page.name), page.sale_price, page.id) from page), '[]'::jsonb),
    'count', (select count(*) from f),
    'filtered_value', (select coalesce(round(sum(stock * purchase_price), 2), 0) from f),
    'all_count', (select count(*) from a),
    'all_value', (select coalesce(round(sum(stock * purchase_price), 2), 0) from a),
    'low_count', (select count(*) from a where stock <= reorder_level),
    'low', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'stock', stock, 'unit', unit) order by lower(name))
                       from (select * from a where stock <= reorder_level order by lower(name) limit 50) l), '[]'::jsonb),
    'expiring_count', (select count(*) from a where expiry is not null and expiry <= current_date + 60 and stock > 0),
    'expiring', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'batch', batch, 'expiry', expiry, 'stock', stock)
                                           order by expiry, lower(name))
                            from (select * from a where expiry is not null and expiry <= current_date + 60 and stock > 0
                                   order by expiry, lower(name) limit 50) x), '[]'::jsonb)
  )
$$;

create or replace function public.counter_items(p_business uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'name', i.name, 'unit', i.unit, 'sale_price', i.sale_price,
                                               'stock', i.stock, 'size', i.size, 'barcode', i.barcode)
                            order by lower(i.name), i.sale_price, i.id), '[]'::jsonb)
    from public.items i
   where i.business_id = p_business and public.is_member(p_business)
$$;

-- 3. Stock received for an existing price row
create or replace function public.shop_receive_stock(p_business uuid, p_item uuid, p_qty numeric, p_date date, p_key uuid)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  r jsonb;
begin
  if p_date is null then raise exception 'Enter the date the stock was received'; end if;
  if p_date > current_date + 1 then raise exception 'The date received cannot be in the future'; end if;
  if p_qty is null or p_qty <= 0 then raise exception 'Enter the number of pieces received'; end if;
  -- adjust_stock checks the caller may change this business, records the movement and is safe to retry.
  r := public.adjust_stock(p_business, p_item, p_qty, 'Received ' || to_char(p_date, 'DD Mon YYYY'), p_key);
  update public.items set received_on = greatest(coalesce(received_on, p_date), p_date)
   where business_id = p_business and id = p_item;
  return r;
end $$;
revoke execute on function public.shop_receive_stock(uuid, uuid, numeric, date, uuid) from public, anon;
grant execute on function public.shop_receive_stock(uuid, uuid, numeric, date, uuid) to authenticated;

-- 4. Counter discounts
do $$
declare
  d text;
  old_check text := E'      if coalesce(public._num(v_line ->> ''discount'', ''Discount''), 0) <> 0 then\n'
                 || E'        raise exception ''The counter cannot give discounts. Ask the owner.'' using errcode = ''42501'';\n'
                 || E'      end if;\n';
begin
  d := pg_get_functiondef('public.save_voucher(uuid, uuid, jsonb)'::regprocedure);
  if position(old_check in d) = 0 then raise exception 'save_voucher counter discount check not found'; end if;
  d := replace(d, old_check, '');
  d := replace(d, E'-- Counter: the shop''s own prices, no discounts.', E'-- Counter: the shop''s own prices (a discount is allowed).');
  execute d;
end $$;

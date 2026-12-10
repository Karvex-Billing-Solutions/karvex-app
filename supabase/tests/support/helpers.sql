-- Test helpers: create users, act as a signed-in user, build a business with stock.
-- Loaded after the migrations, into the isolated test database only.

create schema tests;
grant usage on schema tests to anon, authenticated;

-- A user who has confirmed their email address (as every user who can sign in has, in production).
create function tests.create_user(p_email text) returns uuid language sql as $$
  insert into auth.users (email, email_confirmed_at) values (p_email, now()) returning id
$$;

create function tests.create_unverified_user(p_email text) returns uuid language sql as $$
  insert into auth.users (email) values (p_email) returning id
$$;

-- Acts as a signed-in user for the rest of the transaction, like a PostgREST request would.
-- Each call is a new request: the per-transaction licence check is not carried over from the previous one.
create function tests.login_as(p_user uuid, p_aal text default 'aal1') returns void language plpgsql as $$
begin
  perform set_config('role', 'postgres', true);
  perform set_config('karvex.licensed', '', true);
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_user, 'role', 'authenticated', 'aal', p_aal)::text, true);
  perform set_config('role', 'authenticated', true);
end $$;

create function tests.login_anon() returns void language plpgsql as $$
begin
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
  perform set_config('role', 'anon', true);
end $$;

create function tests.logout() returns void language plpgsql as $$
begin
  perform set_config('role', 'postgres', true);
  perform set_config('karvex.licensed', '', true);
  perform set_config('request.jwt.claims', '', true);
end $$;

-- A business owned by p_owner, with one customer, one supplier and one item (100 in stock, GST 18%).
-- Returns ids as jsonb: business, customer, supplier, item.
create function tests.seed_business(p_owner uuid, p_name text) returns jsonb language plpgsql as $$
declare
  b uuid; c uuid; s uuid; i uuid;
begin
  perform tests.login_as(p_owner);
  b := public.create_business(p_name);
  perform tests.logout();
  update public.businesses set state = '27' where id = b;
  insert into public.parties (business_id, name, type, state) values (b, 'Customer One', 'Customer', '27') returning id into c;
  insert into public.parties (business_id, name, type, state) values (b, 'Supplier One', 'Supplier', '27') returning id into s;
  insert into public.items (business_id, name, unit, purchase_price, sale_price, gst_rate, stock)
  values (b, 'Widget', 'Nos', 60, 100, 18, 100) returning id into i;
  return jsonb_build_object('business', b, 'customer', c, 'supplier', s, 'item', i);
end $$;

-- A minimal sale payload for save_voucher.
create function tests.sale(p_item uuid, p_qty numeric, p_price numeric default 100, p_key uuid default gen_random_uuid(),
                           p_paid numeric default 0) returns jsonb language sql as $$
  select jsonb_build_object(
    'idempotency_key', p_key, 'kind', 'Sale', 'party_name', 'Customer One', 'date', '2026-06-15',
    'place_of_supply', '27', 'paid_now', p_paid, 'pay_mode', 'Cash',
    'lines', jsonb_build_array(jsonb_build_object('item_id', p_item, 'qty', p_qty, 'price', p_price,
                                                  'discount', 0, 'gst_rate', 18))
  )
$$;

grant execute on all functions in schema tests to anon, authenticated;

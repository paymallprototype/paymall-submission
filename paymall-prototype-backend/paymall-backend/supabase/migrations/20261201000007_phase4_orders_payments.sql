-- Phase 4: carts, checkout, payments and the order lifecycle.
-- Stock is HELD when an order is created and given back if the order is cancelled or expires unpaid.

-- 1. New columns and duplicate protection
alter table orders add column if not exists order_number bigint generated always as identity;
alter table orders add column if not exists idempotency_key text;   -- the same checkout request sent twice makes ONE order
alter table orders add column if not exists expires_at timestamptz; -- an unpaid order releases its stock after this time
alter table orders add column if not exists paid_at timestamptz;
alter table orders add column if not exists completed_at timestamptz;
alter table orders add column if not exists cancelled_at timestamptz;
alter table orders add column if not exists cancel_reason text;
create unique index if not exists orders_idempotency_uniq on orders (customer_id, idempotency_key) where idempotency_key is not null;
create index if not exists orders_pending_expiry on orders (expires_at) where status = 'pending';
alter table orders add constraint orders_pickup_time_check check (fulfilment_type <> 'pickup' or pickup_at is not null) not valid;

alter table transactions add column if not exists needs_refund boolean not null default false; -- money taken but the order cannot be fulfilled
alter table transactions add column if not exists note text;
create unique index if not exists transactions_gateway_payment_uniq on transactions (gateway, gateway_payment_id) where gateway_payment_id is not null;

create unique index if not exists carts_one_open_per_store on carts (customer_id, store_id) where status = 'open';

-- 2. Tighter rules: carts and orders change ONLY through the functions below
drop policy if exists carts_customer_insert on carts;
drop policy if exists carts_customer_update on carts;
drop policy if exists cart_items_customer_insert on cart_items;
drop policy if exists cart_items_customer_update on cart_items;
drop policy if exists orders_customer_insert on orders;
drop policy if exists order_items_customer_insert on order_items;
drop policy if exists orders_store_update on orders;

create or replace function order_hold_minutes() returns int language sql immutable as $$ select 15 $$;

-- 3. Helpers (not callable by app users)
create or replace function _order_json(p_order_id uuid, p_duplicate boolean default false) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'ok', true, 'duplicate', p_duplicate,
    'order', jsonb_build_object(
      'order_id', o.order_id, 'order_number', o.order_number, 'store_id', o.store_id, 'status', o.status,
      'total_amount', o.total_amount, 'fulfilment_type', o.fulfilment_type, 'pickup_at', o.pickup_at,
      'expires_at', o.expires_at, 'created_at', o.created_at, 'paid_at', o.paid_at,
      'items', coalesce((
        select jsonb_agg(jsonb_build_object('product_id', oi.product_id, 'name', p.name, 'unit', p.unit,
                 'quantity', oi.quantity, 'unit_price', oi.unit_price, 'line_total', round(oi.quantity * oi.unit_price, 2))
               order by p.name)
        from order_items oi join products p on p.product_id = oi.product_id where oi.order_id = o.order_id), '[]'::jsonb)))
  from orders o where o.order_id = p_order_id
$$;

create or replace function _release_order_stock(p_order_id uuid) returns void
language sql security definer set search_path = public as $$
  update inventory i set quantity = i.quantity + oi.quantity, updated_at = now()
  from order_items oi join orders o on o.order_id = oi.order_id
  where oi.order_id = p_order_id and i.product_id = oi.product_id and i.store_id = o.store_id
$$;
revoke all on function _order_json(uuid, boolean), _release_order_stock(uuid) from public, anon, authenticated;

-- 4. CART (customer). Prices always come from the store's inventory, never from the app.
create or replace function cart_get(p_store_id uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  with c as (select cart_id from carts where customer_id = current_customer_id() and store_id = p_store_id and status = 'open'),
  l as (
    select ci.product_id, p.name, p.unit, ci.quantity, i.price,
           (i.price is not null and i.quantity >= ci.quantity) as available,
           case when i.price is null then 0 else round(ci.quantity * i.price, 2) end as line_total
    from c join cart_items ci on ci.cart_id = c.cart_id
    join products p on p.product_id = ci.product_id
    left join inventory i on i.product_id = ci.product_id and i.store_id = p_store_id
  )
  select jsonb_build_object(
    'cart_id', (select cart_id from c), 'store_id', p_store_id,
    'lines', coalesce((select jsonb_agg(to_jsonb(l) order by l.name) from l), '[]'::jsonb),
    'total', coalesce((select sum(line_total) from l), 0),
    'all_available', coalesce((select bool_and(available) from l), true))
$$;

create or replace function cart_set_item(p_store_id uuid, p_product_id uuid, p_quantity numeric) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_customer uuid := current_customer_id();
  v_cart uuid; v_price numeric; v_unit text;
begin
  if v_customer is null then raise exception 'Only customers can use a cart'; end if;
  if not exists (select 1 from stores where store_id = p_store_id and status = 'active') then raise exception 'Store not available'; end if;
  if p_quantity is null or p_quantity < 0 or p_quantity > 1000 then raise exception 'Quantity must be between 0 and 1000'; end if;

  select i.price, p.unit into v_price, v_unit
  from inventory i join products p on p.product_id = i.product_id
  where i.store_id = p_store_id and i.product_id = p_product_id;
  if not found then raise exception 'This product is not sold by this store'; end if;
  if v_unit = 'pcs' and p_quantity <> floor(p_quantity) then raise exception 'Items sold by the piece need a whole number'; end if;

  select cart_id into v_cart from carts where customer_id = v_customer and store_id = p_store_id and status = 'open';
  if v_cart is null and p_quantity > 0 then
    insert into carts (customer_id, store_id) values (v_customer, p_store_id)
    on conflict (customer_id, store_id) where status = 'open' do nothing;
    select cart_id into v_cart from carts where customer_id = v_customer and store_id = p_store_id and status = 'open';
  end if;

  if v_cart is not null then
    if p_quantity = 0 then
      delete from cart_items where cart_id = v_cart and product_id = p_product_id;
    else
      if (select count(*) from cart_items where cart_id = v_cart and product_id <> p_product_id) >= 100 then
        raise exception 'A cart can hold at most 100 different products';
      end if;
      insert into cart_items (cart_id, product_id, quantity, unit_price) values (v_cart, p_product_id, p_quantity, v_price)
      on conflict (cart_id, product_id) do update set quantity = excluded.quantity, unit_price = excluded.unit_price;
    end if;
  end if;
  return cart_get(p_store_id);
end $$;

create or replace function cart_clear(p_store_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if current_customer_id() is null then raise exception 'Only customers can use a cart'; end if;
  delete from carts where customer_id = current_customer_id() and store_id = p_store_id and status = 'open';
  return jsonb_build_object('cleared', true);
end $$;

-- 5. CHECKOUT (customer): cart -> pending order, stock held, all in one step
create or replace function create_order_from_cart(
  p_store_id uuid, p_fulfilment text default 'in_store', p_pickup_at timestamptz default null, p_idempotency_key text default null
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_customer uuid := current_customer_id();
  v_cart uuid; v_order uuid; v_problems jsonb := '[]'::jsonb; r record;
begin
  if v_customer is null then raise exception 'Only customers can place orders'; end if;
  if p_fulfilment not in ('in_store', 'pickup') then raise exception 'fulfilment must be in_store or pickup'; end if;
  if p_fulfilment = 'pickup' and (p_pickup_at is null or p_pickup_at < now()) then raise exception 'Choose a pickup time in the future'; end if;
  if p_fulfilment = 'in_store' then p_pickup_at := null; end if;
  if not exists (select 1 from stores where store_id = p_store_id and status = 'active') then raise exception 'Store not available'; end if;

  if p_idempotency_key is not null then   -- the same request twice returns the same order
    select order_id into v_order from orders where customer_id = v_customer and idempotency_key = p_idempotency_key;
    if found then return _order_json(v_order, true); end if;
  end if;

  perform expire_pending_orders(p_store_id);  -- give back stock held by expired orders first

  select cart_id into v_cart from carts where customer_id = v_customer and store_id = p_store_id and status = 'open' for update;
  if v_cart is null or not exists (select 1 from cart_items where cart_id = v_cart) then raise exception 'Your cart is empty'; end if;

  -- lock the stock rows in a fixed order (prevents two buyers taking the last item), then check every line
  perform 1 from inventory where store_id = p_store_id and product_id in (select product_id from cart_items where cart_id = v_cart)
  order by product_id for update;

  for r in
    select ci.product_id, ci.quantity as want, p.name, i.quantity as have, i.price
    from cart_items ci join products p on p.product_id = ci.product_id
    left join inventory i on i.product_id = ci.product_id and i.store_id = p_store_id
    where ci.cart_id = v_cart order by p.name
  loop
    if r.price is null then
      v_problems := v_problems || jsonb_build_object('product_id', r.product_id, 'name', r.name, 'problem', 'not_sold');
    elsif r.have < r.want then
      v_problems := v_problems || jsonb_build_object('product_id', r.product_id, 'name', r.name, 'problem', 'insufficient_stock', 'requested', r.want, 'available', r.have);
    end if;
  end loop;
  if jsonb_array_length(v_problems) > 0 then return jsonb_build_object('ok', false, 'problems', v_problems); end if;

  insert into orders (customer_id, store_id, cart_id, total_amount, fulfilment_type, pickup_at, status, expires_at, idempotency_key)
  values (v_customer, p_store_id, v_cart, 0, p_fulfilment, p_pickup_at, 'pending', now() + make_interval(mins => order_hold_minutes()), p_idempotency_key)
  returning order_id into v_order;

  insert into order_items (order_id, product_id, quantity, unit_price, cost_price)
  select v_order, ci.product_id, ci.quantity, i.price, i.cost_price      -- price and cost are copied, so later changes do not rewrite history
  from cart_items ci join inventory i on i.product_id = ci.product_id and i.store_id = p_store_id
  where ci.cart_id = v_cart;

  update orders set total_amount = (select round(sum(quantity * unit_price), 2) from order_items where order_id = v_order) where order_id = v_order;

  update inventory i set quantity = i.quantity - ci.quantity, updated_at = now()
  from cart_items ci where ci.cart_id = v_cart and i.product_id = ci.product_id and i.store_id = p_store_id;

  update carts set status = 'ordered' where cart_id = v_cart;
  return _order_json(v_order, false);
end $$;

-- 6. CANCEL (the customer, or the store) and EXPIRY: unpaid orders only, stock goes back
create or replace function cancel_order(p_order_id uuid, p_reason text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  o orders%rowtype;
  v_by_customer boolean;
begin
  select * into o from orders where order_id = p_order_id for update;
  if not found then raise exception 'Order not found'; end if;
  v_by_customer := o.customer_id is not distinct from current_customer_id();
  if not (v_by_customer or (o.store_id = current_store_id() and has_permission('orders', 'update'))) then
    raise exception 'Order not found';   -- do not reveal that it exists
  end if;
  if o.status = 'cancelled' then return _order_json(o.order_id, true); end if;
  if o.status <> 'pending' then raise exception 'Only unpaid orders can be cancelled here. A paid order needs a refund.'; end if;

  perform _release_order_stock(o.order_id);
  update orders set status = 'cancelled', cancelled_at = now(),
         cancel_reason = coalesce(left(nullif(trim(p_reason), ''), 200), case when v_by_customer then 'cancelled by customer' else 'cancelled by store' end)
  where order_id = o.order_id;
  update transactions set status = 'failed', note = 'order cancelled' where order_id = o.order_id and status = 'initiated';
  return _order_json(o.order_id, false);
end $$;

create or replace function expire_pending_orders(p_store_id uuid default null) returns int
language plpgsql security definer set search_path = public as $$
declare v_count int := 0; r record;
begin
  for r in
    select order_id from orders
    where status = 'pending' and expires_at is not null and expires_at < now() and (p_store_id is null or store_id = p_store_id)
    for update skip locked
  loop
    perform _release_order_stock(r.order_id);
    update orders set status = 'cancelled', cancelled_at = now(), cancel_reason = 'expired' where order_id = r.order_id;
    update transactions set status = 'failed', note = 'order expired' where order_id = r.order_id and status = 'initiated';
    v_count := v_count + 1;
  end loop;
  return v_count;
end $$;

-- 7. PAYMENT RESULTS (backend only: called by the payment functions with the service key)
create or replace function mark_order_paid(p_transaction_id uuid, p_gateway text, p_gateway_payment_id text, p_method text, p_amount numeric)
returns jsonb language plpgsql security definer set search_path = public as $$
declare t transactions%rowtype; o orders%rowtype;
begin
  select * into t from transactions where transaction_id = p_transaction_id for update;
  if not found then raise exception 'Unknown transaction'; end if;
  if t.gateway <> p_gateway then raise exception 'Gateway mismatch'; end if;
  select * into o from orders where order_id = t.order_id for update;

  if t.status = 'success' then   -- the gateway repeated itself: nothing more to do
    return jsonb_build_object('ok', true, 'already', true, 'order_status', o.status);
  end if;
  if round(coalesce(p_amount, -1), 2) <> o.total_amount then
    update transactions set status = 'failed', needs_refund = true, gateway_payment_id = coalesce(p_gateway_payment_id, gateway_payment_id),
           note = format('amount mismatch: paid %s, order %s', p_amount, o.total_amount) where transaction_id = t.transaction_id;
    return jsonb_build_object('ok', false, 'reason', 'amount_mismatch', 'needs_refund', true);
  end if;

  update transactions set status = 'success', paid_at = now(), method = coalesce(p_method, method),
         gateway_payment_id = coalesce(p_gateway_payment_id, gateway_payment_id) where transaction_id = t.transaction_id;

  if o.status = 'pending' then
    update orders set status = 'paid', paid_at = now() where order_id = o.order_id;
    return jsonb_build_object('ok', true, 'order_status', 'paid');
  elsif o.status in ('paid', 'completed') then   -- paid twice
    update transactions set needs_refund = true, note = 'duplicate payment for an order that was already paid' where transaction_id = t.transaction_id;
    return jsonb_build_object('ok', true, 'order_status', o.status, 'duplicate_payment', true, 'needs_refund', true);
  else                                           -- the order was cancelled or expired before the money arrived
    update transactions set needs_refund = true, note = 'order was ' || o.status || ' when the payment arrived' where transaction_id = t.transaction_id;
    return jsonb_build_object('ok', false, 'reason', 'order_' || o.status, 'needs_refund', true);
  end if;
end $$;

create or replace function mark_payment_failed(p_transaction_id uuid, p_gateway text, p_reason text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare t transactions%rowtype;
begin
  select * into t from transactions where transaction_id = p_transaction_id for update;
  if not found then raise exception 'Unknown transaction'; end if;
  if t.gateway <> p_gateway then raise exception 'Gateway mismatch'; end if;
  if t.status = 'initiated' then
    update transactions set status = 'failed', note = left(coalesce(p_reason, 'payment failed'), 200) where transaction_id = t.transaction_id;
  end if;
  return jsonb_build_object('ok', true);   -- the order stays pending so the customer can try again until it expires
end $$;

-- 8. THE STORE'S SIDE: take payment at the counter, hand the order over
create or replace function record_counter_payment(p_order_id uuid, p_method text, p_reference text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare o orders%rowtype;
begin
  select * into o from orders where order_id = p_order_id for update;
  if not found or o.store_id is distinct from current_store_id() or not has_permission('orders', 'update') then
    raise exception 'Order not found';
  end if;
  if p_method not in ('cash', 'upi_qr', 'card') then raise exception 'method must be cash, upi_qr or card'; end if;
  if o.status in ('paid', 'completed') then return _order_json(o.order_id, true); end if;
  if o.status = 'cancelled' then raise exception 'This order was cancelled (%)', coalesce(o.cancel_reason, 'no reason'); end if;

  update transactions set status = 'failed', note = 'paid at the counter instead' where order_id = o.order_id and status = 'initiated';
  insert into transactions (order_id, gateway, gateway_payment_id, method, amount, status, paid_at)
  values (o.order_id, 'counter', nullif(trim(p_reference), ''), p_method, o.total_amount, 'success', now());
  update orders set status = 'paid', paid_at = now() where order_id = o.order_id;
  return _order_json(o.order_id, false);
end $$;

create or replace function complete_order(p_order_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare o orders%rowtype;
begin
  select * into o from orders where order_id = p_order_id for update;
  if not found or o.store_id is distinct from current_store_id() or not has_permission('orders', 'update') then
    raise exception 'Order not found';
  end if;
  if o.status = 'completed' then return _order_json(o.order_id, true); end if;
  if o.status <> 'paid' then raise exception 'Only a paid order can be handed over (this one is %)', o.status; end if;
  update orders set status = 'completed', completed_at = now() where order_id = o.order_id;
  return _order_json(o.order_id, false);
end $$;

-- 9. WHO MAY CALL WHAT
revoke all on function cart_get(uuid), cart_set_item(uuid, uuid, numeric), cart_clear(uuid),
  create_order_from_cart(uuid, text, timestamptz, text), cancel_order(uuid, text),
  record_counter_payment(uuid, text, text), complete_order(uuid),
  expire_pending_orders(uuid), mark_order_paid(uuid, text, text, text, numeric), mark_payment_failed(uuid, text, text)
  from public, anon, authenticated;
grant execute on function cart_get(uuid), cart_set_item(uuid, uuid, numeric), cart_clear(uuid),
  create_order_from_cart(uuid, text, timestamptz, text), cancel_order(uuid, text),
  record_counter_payment(uuid, text, text), complete_order(uuid) to authenticated;
grant execute on function expire_pending_orders(uuid), mark_order_paid(uuid, text, text, text, numeric), mark_payment_failed(uuid, text, text) to service_role;

-- 10. COST PRICE STAYS PRIVATE: customers may read their own order lines, but never the store's cost.
--     (Row rules cannot hide one column, so the column permission is removed instead.
--      Reports that need profit run on the backend with the service key, after checking permissions.)
revoke select on order_items from authenticated, anon;
grant select (order_item_id, order_id, product_id, quantity, unit_price) on order_items to authenticated;

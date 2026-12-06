-- Phase 5: purchases from wholesalers, refunds, customer bills, reports

-- 1. COLUMNS ------------------------------------------------------------
-- orders can now be refunded
alter table orders drop constraint if exists orders_status_check;
alter table orders add constraint orders_status_check check (status in ('pending', 'paid', 'completed', 'cancelled', 'refunded'));
alter table orders add column if not exists refunded_at timestamptz;
alter table orders add column if not exists refund_reason text;
alter table transactions add column if not exists refunded_at timestamptz;

-- purchase bills: several rows with the same bill_id are one wholesaler bill
alter table purchase_history add column if not exists bill_id uuid not null default gen_random_uuid();
alter table purchase_history add column if not exists note text;
alter table purchase_history add column if not exists created_by uuid references business_users(business_user_id) on delete set null;
alter table purchase_history add column if not exists voided_at timestamptz;
alter table purchase_history add column if not exists voided_by uuid references business_users(business_user_id) on delete set null;
alter table purchase_history add constraint purchase_history_qty_check check (quantity > 0) not valid;
alter table purchase_history add constraint purchase_history_cost_check check (cost_price >= 0) not valid;
create index if not exists purchase_history_bill_idx on purchase_history (bill_id);
create index if not exists purchase_history_store_date_idx on purchase_history (store_id, purchased_at desc);
create index if not exists orders_store_paid_idx on orders (store_id, paid_at desc) where status in ('paid', 'completed');

-- 2. NEW PERMISSIONS (owner only by default) ---------------------------------
insert into permissions (resource, action) values ('reports', 'view'), ('refunds', 'create') on conflict do nothing;
insert into role_permissions (role_id, permission_id)
select (select role_id from roles where name = 'owner'), permission_id
from permissions where (resource, action) in (('reports', 'view'), ('refunds', 'create'))
on conflict do nothing;

-- 3. CHECKOUT FOR SOMEONE ELSE: the shared core, used by the customer and by the store ----------------
create or replace function _checkout_cart(
  p_customer uuid, p_store_id uuid, p_fulfilment text, p_pickup_at timestamptz, p_idempotency_key text
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_cart uuid; v_order uuid; v_problems jsonb := '[]'::jsonb; r record;
begin
  if p_fulfilment not in ('in_store', 'pickup') then raise exception 'fulfilment must be in_store or pickup'; end if;
  if p_fulfilment = 'pickup' and (p_pickup_at is null or p_pickup_at < now()) then raise exception 'Choose a pickup time in the future'; end if;
  if p_fulfilment = 'in_store' then p_pickup_at := null; end if;
  if not exists (select 1 from stores where store_id = p_store_id and status = 'active') then raise exception 'Store not available'; end if;

  if p_idempotency_key is not null then
    select order_id into v_order from orders where customer_id = p_customer and idempotency_key = p_idempotency_key;
    if found then return _order_json(v_order, true); end if;
  end if;

  perform expire_pending_orders(p_store_id);

  select cart_id into v_cart from carts where customer_id = p_customer and store_id = p_store_id and status = 'open' for update;
  if v_cart is null or not exists (select 1 from cart_items where cart_id = v_cart) then raise exception 'The cart is empty'; end if;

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
  values (p_customer, p_store_id, v_cart, 0, p_fulfilment, p_pickup_at, 'pending', now() + make_interval(mins => order_hold_minutes()), p_idempotency_key)
  returning order_id into v_order;

  insert into order_items (order_id, product_id, quantity, unit_price, cost_price)
  select v_order, ci.product_id, ci.quantity, i.price, i.cost_price
  from cart_items ci join inventory i on i.product_id = ci.product_id and i.store_id = p_store_id
  where ci.cart_id = v_cart;

  update orders set total_amount = (select round(sum(quantity * unit_price), 2) from order_items where order_id = v_order) where order_id = v_order;
  update inventory i set quantity = i.quantity - ci.quantity, updated_at = now()
  from cart_items ci where ci.cart_id = v_cart and i.product_id = ci.product_id and i.store_id = p_store_id;
  update carts set status = 'ordered' where cart_id = v_cart;
  return _order_json(v_order, false);
end $$;

create or replace function create_order_from_cart(
  p_store_id uuid, p_fulfilment text default 'in_store', p_pickup_at timestamptz default null, p_idempotency_key text default null
) returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if current_customer_id() is null then raise exception 'Only customers can place orders'; end if;
  return _checkout_cart(current_customer_id(), p_store_id, p_fulfilment, p_pickup_at, p_idempotency_key);
end $$;

-- the store turns a customer's cart into an order (the customer asked for the bill at the counter)
create or replace function create_order_for_customer(p_customer_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_store uuid := current_store_id();
begin
  if v_store is null then raise exception 'No active store for this login'; end if;
  if not has_permission('orders', 'create') then raise exception 'No permission to bill customers'; end if;
  return _checkout_cart(p_customer_id, v_store, 'in_store', null, null);
end $$;

-- 4. CUSTOMER BILLS (store) ---------------------------------------------------
create or replace function store_dues() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_store uuid := current_store_id();
begin
  if v_store is null then raise exception 'No active store for this login'; end if;
  if not (has_permission('orders', 'view') and has_permission('carts', 'view')) then raise exception 'No permission to view customer bills'; end if;
  return coalesce((
    select jsonb_agg(q.x order by q.x ->> 'name') from (
      select jsonb_build_object(
        'customer_id', cu.customer_id, 'name', coalesce(cu.name, cu.phone, 'Customer'), 'phone', cu.phone,
        'pending_orders', coalesce(po.n, 0), 'pending_orders_amount', coalesce(po.amt, 0),
        'open_cart_items', coalesce(oc.n, 0), 'open_cart_amount', coalesce(oc.amt, 0),
        'total_due', coalesce(po.amt, 0) + coalesce(oc.amt, 0)) as x
      from customers cu
      left join (select customer_id, count(*) as n, sum(total_amount) as amt from orders
                 where store_id = v_store and status = 'pending' group by customer_id) po on po.customer_id = cu.customer_id
      left join (select c.customer_id, count(*) as n, sum(round(ci.quantity * i.price, 2)) as amt
                 from carts c join cart_items ci on ci.cart_id = c.cart_id
                 join inventory i on i.product_id = ci.product_id and i.store_id = c.store_id
                 where c.store_id = v_store and c.status = 'open' group by c.customer_id) oc on oc.customer_id = cu.customer_id
      where po.customer_id is not null or oc.customer_id is not null) q), '[]'::jsonb);
end $$;

create or replace function customer_bill(p_customer_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_store uuid := current_store_id(); v_cart jsonb; v_orders jsonb; v_cust record;
begin
  if v_store is null then raise exception 'No active store for this login'; end if;
  if not (has_permission('orders', 'view') and has_permission('carts', 'view')) then raise exception 'No permission to view customer bills'; end if;
  select name, phone into v_cust from customers where customer_id = p_customer_id;
  if not found then raise exception 'Customer not found'; end if;

  select jsonb_build_object('cart_id', c.cart_id,
           'lines', coalesce(jsonb_agg(jsonb_build_object('product_id', ci.product_id, 'name', p.name, 'unit', p.unit, 'quantity', ci.quantity,
                     'price', i.price, 'line_total', case when i.price is null then 0 else round(ci.quantity * i.price, 2) end,
                     'available', (i.price is not null and i.quantity >= ci.quantity)) order by p.name), '[]'::jsonb),
           'total', coalesce(sum(case when i.price is null then 0 else round(ci.quantity * i.price, 2) end), 0))
  into v_cart
  from carts c join cart_items ci on ci.cart_id = c.cart_id join products p on p.product_id = ci.product_id
  left join inventory i on i.product_id = ci.product_id and i.store_id = c.store_id
  where c.store_id = v_store and c.customer_id = p_customer_id and c.status = 'open'
  group by c.cart_id;

  select coalesce(jsonb_agg(_order_json(o.order_id) -> 'order' order by o.created_at), '[]'::jsonb) into v_orders
  from orders o where o.store_id = v_store and o.customer_id = p_customer_id and o.status = 'pending';

  return jsonb_build_object('customer', jsonb_build_object('customer_id', p_customer_id, 'name', coalesce(v_cust.name, v_cust.phone, 'Customer'), 'phone', v_cust.phone),
                            'open_cart', v_cart, 'pending_orders', v_orders);
end $$;

-- 5. PURCHASES FROM WHOLESALERS -------------------------------------------------
-- items: [{ "product_id": "...", "quantity": 12, "cost_price": 9.5 }]
-- cost_method: average (default: blends the new cost with the cost of stock on hand), latest, or keep
create or replace function record_purchase(
  p_items jsonb, p_supplier text default null, p_purchased_at timestamptz default null,
  p_bill_image_url text default null, p_note text default null, p_cost_method text default 'average'
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_store uuid := current_store_id();
  v_bu uuid; v_bill uuid := gen_random_uuid(); v_at timestamptz := coalesce(p_purchased_at, now());
  it jsonb; v_pid uuid; v_qty numeric; v_cost numeric; inv record; v_name text; v_new_cost numeric;
  v_lines jsonb := '[]'::jsonb; v_total numeric := 0;
begin
  if v_store is null then raise exception 'No active store for this login'; end if;
  if not (has_permission('purchase_history', 'create') and has_permission('inventory', 'update')) then raise exception 'No permission to record purchases'; end if;
  if p_cost_method not in ('average', 'latest', 'keep') then raise exception 'cost_method must be average, latest or keep'; end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then raise exception 'items must be a non-empty list'; end if;
  if jsonb_array_length(p_items) > 100 then raise exception 'A bill can have at most 100 items'; end if;
  if (select count(distinct e ->> 'product_id') from jsonb_array_elements(p_items) e) <> jsonb_array_length(p_items) then
    raise exception 'Each product can appear only once on a bill';
  end if;
  if v_at > now() + interval '1 day' then raise exception 'The purchase date cannot be in the future'; end if;
  select business_user_id into v_bu from business_users where auth_user_id = auth.uid();

  for it in select e from jsonb_array_elements(p_items) e order by e ->> 'product_id' loop   -- fixed order: no deadlocks
    v_pid := (it ->> 'product_id')::uuid; v_qty := (it ->> 'quantity')::numeric; v_cost := (it ->> 'cost_price')::numeric;
    if v_qty is null or v_qty <= 0 or v_qty > 100000 then raise exception 'Each quantity must be more than 0'; end if;
    if v_cost is null or v_cost < 0 or v_cost > 10000000 then raise exception 'Each cost price must be 0 or more'; end if;

    select i.quantity, i.cost_price, p.name into inv from inventory i join products p on p.product_id = i.product_id
    where i.product_id = v_pid and i.store_id = v_store for update of i;
    if not found then raise exception 'That product is not in your store. Add it first.'; end if;

    v_new_cost := case p_cost_method
      when 'latest' then v_cost
      when 'keep' then coalesce(inv.cost_price, v_cost)
      else case when inv.cost_price is null or inv.quantity <= 0 then v_cost
                else round((inv.quantity * inv.cost_price + v_qty * v_cost) / (inv.quantity + v_qty), 2) end
    end;

    update inventory set quantity = quantity + v_qty, cost_price = v_new_cost, updated_at = now()
    where product_id = v_pid and store_id = v_store;
    insert into purchase_history (store_id, product_id, supplier_name, quantity, cost_price, purchased_at, bill_image_url, bill_id, note, created_by)
    values (v_store, v_pid, nullif(trim(p_supplier), ''), v_qty, v_cost, v_at, nullif(trim(p_bill_image_url), ''), v_bill, nullif(trim(p_note), ''), v_bu);

    v_total := v_total + round(v_qty * v_cost, 2);
    v_lines := v_lines || jsonb_build_object('product_id', v_pid, 'name', inv.name, 'quantity', v_qty, 'cost_price', v_cost,
                 'new_stock', inv.quantity + v_qty, 'new_average_cost', v_new_cost);
  end loop;
  return jsonb_build_object('bill_id', v_bill, 'total_cost', v_total, 'lines', v_lines);
end $$;

-- Cancels a bill entered by mistake: takes the stock back out. The cost price on the product is NOT rolled back.
create or replace function void_purchase(p_bill_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_store uuid := current_store_id(); v_bu uuid; r record; v_n int := 0;
begin
  if v_store is null then raise exception 'No active store for this login'; end if;
  if not (has_permission('purchase_history', 'delete') and has_permission('inventory', 'update')) then raise exception 'No permission to cancel purchases'; end if;
  select business_user_id into v_bu from business_users where auth_user_id = auth.uid();
  if not exists (select 1 from purchase_history where bill_id = p_bill_id and store_id = v_store) then raise exception 'Bill not found'; end if;
  if exists (select 1 from purchase_history where bill_id = p_bill_id and store_id = v_store and voided_at is not null) then
    raise exception 'This bill was already cancelled';
  end if;

  for r in select ph.purchase_id, ph.product_id, ph.quantity, p.name from purchase_history ph join products p on p.product_id = ph.product_id
           where ph.bill_id = p_bill_id and ph.store_id = v_store order by ph.product_id loop
    if not exists (select 1 from inventory where product_id = r.product_id and store_id = v_store and quantity >= r.quantity) then
      raise exception 'Not enough % left in stock to take this bill back', r.name;
    end if;
    update inventory set quantity = quantity - r.quantity, updated_at = now() where product_id = r.product_id and store_id = v_store;
    update purchase_history set voided_at = now(), voided_by = v_bu where purchase_id = r.purchase_id;
    v_n := v_n + 1;
  end loop;
  return jsonb_build_object('bill_id', p_bill_id, 'lines_cancelled', v_n);
end $$;

-- 6. REFUNDS ---------------------------------------------------------------
-- Full refund of a paid order. For online payments the backend asks the gateway to return the money first.
create or replace function refund_order(p_order_id uuid, p_reason text default null, p_restock boolean default true) returns jsonb
language plpgsql security definer set search_path = public as $$
declare o orders%rowtype;
begin
  select * into o from orders where order_id = p_order_id for update;
  if not found or o.store_id is distinct from current_store_id() then raise exception 'Order not found'; end if;
  if not has_permission('refunds', 'create') then raise exception 'No permission to refund orders'; end if;
  if o.status = 'refunded' then return _order_json(o.order_id, true); end if;
  if o.status not in ('paid', 'completed') then raise exception 'Only paid orders can be refunded (this one is %)', o.status; end if;

  if p_restock then
    update inventory i set quantity = i.quantity + oi.quantity, updated_at = now()
    from order_items oi where oi.order_id = o.order_id and i.product_id = oi.product_id and i.store_id = o.store_id;
  end if;
  update transactions set status = 'refunded', refunded_at = now(), needs_refund = false where order_id = o.order_id and status = 'success';
  update orders set status = 'refunded', refunded_at = now(), refund_reason = left(coalesce(nullif(trim(p_reason), ''), 'refunded by store'), 200)
  where order_id = o.order_id;
  return _order_json(o.order_id, false);
end $$;

-- A payment that was flagged "needs refund" (wrong amount, paid twice, paid after cancellation) has been returned
create or replace function resolve_refund(p_transaction_id uuid, p_note text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare t transactions%rowtype;
begin
  select tr.* into t from transactions tr join orders o on o.order_id = tr.order_id
  where tr.transaction_id = p_transaction_id and o.store_id = current_store_id() for update of tr;
  if not found then raise exception 'Payment not found'; end if;
  if not has_permission('refunds', 'create') then raise exception 'No permission to refund payments'; end if;
  if not t.needs_refund then raise exception 'This payment does not need a refund'; end if;
  update transactions set status = 'refunded', refunded_at = now(), needs_refund = false,
         note = left(coalesce(nullif(trim(p_note), ''), note), 200) where transaction_id = t.transaction_id;
  return jsonb_build_object('transaction_id', t.transaction_id, 'refunded', true);
end $$;

-- 7. REPORTS (store owner by default: permission reports:view) -----------------
create or replace function _report_store() returns uuid
language plpgsql stable security definer set search_path = public as $$
declare v uuid := current_store_id();
begin
  if v is null then raise exception 'No active store for this login'; end if;
  if not has_permission('reports', 'view') then raise exception 'No permission to view reports'; end if;
  return v;
end $$;

create or replace function report_summary(p_from timestamptz, p_to timestamptz) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v uuid := _report_store();
begin
  return (
    with paid as (
      select order_id, total_amount from orders
      where store_id = v and status in ('paid', 'completed') and paid_at >= p_from and paid_at < p_to),
    lines as (select oi.quantity, oi.unit_price, oi.cost_price from order_items oi join paid using (order_id))
    select jsonb_build_object(
      'from', p_from, 'to', p_to,
      'orders', (select count(*) from paid),
      'revenue', coalesce((select sum(total_amount) from paid), 0),
      'average_order_value', coalesce((select round(avg(total_amount), 2) from paid), 0),
      'items_sold', coalesce((select sum(quantity) from lines), 0),
      'profit', coalesce((select round(sum((unit_price - cost_price) * quantity), 2) from lines where cost_price is not null), 0),
      'items_without_cost', (select count(*) from lines where cost_price is null),
      'refunds', jsonb_build_object(
        'orders', (select count(*) from orders where store_id = v and status = 'refunded' and refunded_at >= p_from and refunded_at < p_to),
        'amount', coalesce((select sum(total_amount) from orders where store_id = v and status = 'refunded' and refunded_at >= p_from and refunded_at < p_to), 0)),
      'pending', jsonb_build_object(
        'orders', (select count(*) from orders where store_id = v and status = 'pending'),
        'amount', coalesce((select sum(total_amount) from orders where store_id = v and status = 'pending'), 0)),
      'by_method', coalesce((
        select jsonb_object_agg(m, amt) from (
          select coalesce(t.method, t.gateway) as m, sum(t.amount) as amt
          from transactions t join orders o on o.order_id = t.order_id
          where o.store_id = v and t.status = 'success' and t.paid_at >= p_from and t.paid_at < p_to group by 1) x), '{}'::jsonb)));
end $$;

create or replace function report_daily(p_from timestamptz, p_to timestamptz) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v uuid := _report_store();
begin
  if p_to - p_from > interval '366 days' then raise exception 'Choose a period of at most 366 days'; end if;
  return coalesce((
    with o as (
      select order_id, total_amount, (paid_at at time zone 'Asia/Kolkata')::date as day from orders
      where store_id = v and status in ('paid', 'completed') and paid_at >= p_from and paid_at < p_to),
    r as (select day, count(*) as orders, sum(total_amount) as revenue from o group by day),
    p as (select o.day, sum((oi.unit_price - oi.cost_price) * oi.quantity) as profit
          from o join order_items oi on oi.order_id = o.order_id where oi.cost_price is not null group by o.day)
    select jsonb_agg(jsonb_build_object('day', r.day, 'orders', r.orders, 'revenue', r.revenue, 'profit', coalesce(round(p.profit, 2), 0)) order by r.day)
    from r left join p on p.day = r.day), '[]'::jsonb);
end $$;

create or replace function report_top_products(p_from timestamptz, p_to timestamptz, p_by text default 'revenue', p_limit int default 10) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v uuid := _report_store();
begin
  if p_by not in ('revenue', 'profit', 'quantity') then raise exception 'by must be revenue, profit or quantity'; end if;
  return coalesce((
    select jsonb_agg(to_jsonb(t)) from (
      select p.product_id, p.name, p.unit, sum(oi.quantity) as quantity, round(sum(oi.quantity * oi.unit_price), 2) as revenue,
             coalesce(round(sum((oi.unit_price - oi.cost_price) * oi.quantity) filter (where oi.cost_price is not null), 2), 0) as profit
      from orders o join order_items oi on oi.order_id = o.order_id join products p on p.product_id = oi.product_id
      where o.store_id = v and o.status in ('paid', 'completed') and o.paid_at >= p_from and o.paid_at < p_to
      group by p.product_id, p.name, p.unit
      order by case p_by when 'revenue' then sum(oi.quantity * oi.unit_price)
                         when 'profit' then coalesce(sum((oi.unit_price - oi.cost_price) * oi.quantity) filter (where oi.cost_price is not null), 0)
                         else sum(oi.quantity) end desc, p.name
      limit greatest(1, least(coalesce(p_limit, 10), 50))) t), '[]'::jsonb);
end $$;

create or replace function report_stock() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v uuid := _report_store();
begin
  return (
    select jsonb_build_object(
      'items', count(*),
      'out_of_stock', count(*) filter (where i.quantity <= 0),
      'low_stock', count(*) filter (where i.quantity > 0 and i.quantity <= i.low_stock_level),
      'items_without_cost', count(*) filter (where i.cost_price is null),
      'stock_value_at_cost', coalesce(round(sum(i.quantity * i.cost_price) filter (where i.cost_price is not null and i.quantity > 0), 2), 0),
      'stock_value_at_price', coalesce(round(sum(i.quantity * i.price) filter (where i.quantity > 0), 2), 0),
      'no_sales_in_30_days', coalesce((
        select jsonb_agg(to_jsonb(d)) from (
          select p.product_id, p.name, i2.quantity, round(i2.quantity * i2.price, 2) as value_at_price
          from inventory i2 join products p on p.product_id = i2.product_id
          where i2.store_id = v and i2.quantity > 0
            and not exists (select 1 from order_items oi join orders o on o.order_id = oi.order_id
                            where o.store_id = v and oi.product_id = i2.product_id and o.status in ('paid', 'completed')
                              and o.paid_at > now() - interval '30 days')
          order by i2.quantity * i2.price desc limit 20) d), '[]'::jsonb))
    from inventory i where i.store_id = v);
end $$;

create or replace function report_purchases(p_from timestamptz, p_to timestamptz) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v uuid := _report_store();
begin
  return (
    with ph as (select * from purchase_history where store_id = v and voided_at is null and purchased_at >= p_from and purchased_at < p_to)
    select jsonb_build_object(
      'from', p_from, 'to', p_to,
      'bills', (select count(distinct bill_id) from ph),
      'total_spent', coalesce((select round(sum(quantity * cost_price), 2) from ph), 0),
      'by_supplier', coalesce((select jsonb_agg(to_jsonb(s) order by s.total desc) from (
          select coalesce(supplier_name, '(no supplier)') as supplier, count(distinct bill_id) as bills, round(sum(quantity * cost_price), 2) as total
          from ph group by 1) s), '[]'::jsonb),
      'top_products', coalesce((select jsonb_agg(to_jsonb(t) order by t.total desc) from (
          select p.name, sum(ph.quantity) as quantity, round(sum(ph.quantity * ph.cost_price), 2) as total
          from ph join products p on p.product_id = ph.product_id group by p.name order by total desc limit 20) t), '[]'::jsonb)));
end $$;

-- 8. WHO MAY CALL WHAT ---------------------------------------------------------
revoke all on function _checkout_cart(uuid, uuid, text, timestamptz, text), _report_store() from public, anon, authenticated;
revoke all on function create_order_from_cart(uuid, text, timestamptz, text), create_order_for_customer(uuid), store_dues(), customer_bill(uuid),
  record_purchase(jsonb, text, timestamptz, text, text, text), void_purchase(uuid), refund_order(uuid, text, boolean), resolve_refund(uuid, text),
  report_summary(timestamptz, timestamptz), report_daily(timestamptz, timestamptz), report_top_products(timestamptz, timestamptz, text, int),
  report_stock(), report_purchases(timestamptz, timestamptz) from public, anon;
grant execute on function create_order_from_cart(uuid, text, timestamptz, text), create_order_for_customer(uuid), store_dues(), customer_bill(uuid),
  record_purchase(jsonb, text, timestamptz, text, text, text), void_purchase(uuid), refund_order(uuid, text, boolean), resolve_refund(uuid, text),
  report_summary(timestamptz, timestamptz), report_daily(timestamptz, timestamptz), report_top_products(timestamptz, timestamptz, text, int),
  report_stock(), report_purchases(timestamptz, timestamptz) to authenticated;

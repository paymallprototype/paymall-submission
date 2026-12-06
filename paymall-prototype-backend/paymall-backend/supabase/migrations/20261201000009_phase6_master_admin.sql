-- Phase 6: master admin (platform owner)

-- 1. The action log can record master admin actions
alter table audit_logs drop constraint if exists audit_logs_actor_type_check;
alter table audit_logs add constraint audit_logs_actor_type_check check (actor_type in ('business_user', 'customer', 'agent', 'platform_admin'));

-- 2. STORE APPLICATIONS: a logged-in person applies, a master admin approves or rejects
create table store_applications (
  application_id uuid primary key default gen_random_uuid(),
  applicant_auth_id uuid not null references auth.users(id) on delete cascade,
  applicant_email text,
  store_name text not null,
  address text,
  phone text,
  message text,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  review_note text,
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  store_id uuid references stores(store_id) on delete set null,
  created_at timestamptz not null default now()
);
create unique index store_applications_one_pending on store_applications (applicant_auth_id) where status = 'pending';
alter table store_applications enable row level security;
create policy applications_read_own on store_applications for select to authenticated using (applicant_auth_id = auth.uid());
-- applications are created and reviewed by the backend only

-- 3. BLOCKED CUSTOMERS cannot use carts or place orders
alter table customers add column if not exists blocked_at timestamptz;
alter table customers add column if not exists block_reason text;

create or replace function _active_customer() returns uuid
language plpgsql stable security definer set search_path = public as $$
declare v uuid := current_customer_id();
begin
  if v is null then raise exception 'Only customers can use a cart'; end if;
  if exists (select 1 from customers where customer_id = v and blocked_at is not null) then
    raise exception 'Your account is blocked. Please contact PayMall support.';
  end if;
  return v;
end $$;
revoke all on function _active_customer() from public, anon, authenticated;

create or replace function cart_set_item(p_store_id uuid, p_product_id uuid, p_quantity numeric) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_customer uuid := _active_customer();
  v_cart uuid; v_price numeric; v_unit text;
begin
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

create or replace function create_order_from_cart(
  p_store_id uuid, p_fulfilment text default 'in_store', p_pickup_at timestamptz default null, p_idempotency_key text default null
) returns jsonb language plpgsql security definer set search_path = public as $$
begin
  return _checkout_cart(_active_customer(), p_store_id, p_fulfilment, p_pickup_at, p_idempotency_key);
end $$;

-- 4. SETTINGS the master admin can change (the hold time of unpaid orders)
create table app_settings (
  key text primary key,
  value text not null,
  updated_at timestamptz not null default now()
);
alter table app_settings enable row level security;   -- no policies: backend only
insert into app_settings (key, value) values ('order_hold_minutes', '15') on conflict do nothing;

create or replace function order_hold_minutes() returns int
language sql stable security definer set search_path = public as $$
  select coalesce((select value::int from app_settings where key = 'order_hold_minutes'), 15)
$$;

-- 5. There is always at least one master admin (checked after the whole delete, so a bulk delete cannot empty the table)
create or replace function guard_platform_admins() returns trigger language plpgsql as $$
begin
  if exists (select 1 from old_rows) and not exists (select 1 from platform_admins) then
    raise exception 'There must be at least one master admin';
  end if;
  return null;
end $$;
create trigger guard_platform_admins after delete on platform_admins
referencing old table as old_rows for each statement execute function guard_platform_admins();

create or replace function platform_admin_list() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_platform_admin() then raise exception 'Master admin only'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('auth_user_id', pa.auth_user_id, 'email', u.email, 'since', pa.created_at) order by pa.created_at)
                   from platform_admins pa join auth.users u on u.id = pa.auth_user_id), '[]'::jsonb);
end $$;

-- 6. CATALOG CLEAN-UP
-- pairs of products with similar names and the same unit (the same pack sold twice under slightly different names)
create or replace function catalog_duplicates(p_threshold real default 0.7, p_limit int default 50) returns jsonb
language plpgsql stable security definer set search_path = public, extensions as $$
begin
  if not is_platform_admin() then raise exception 'Master admin only'; end if;
  return coalesce((
    select jsonb_agg(to_jsonb(d)) from (
      select a.product_id as a_id, a.name as a_name, a.barcode as a_barcode,
             b.product_id as b_id, b.name as b_name, b.barcode as b_barcode, a.unit,
             round(similarity(a.name, b.name)::numeric, 2) as similarity,
             (select count(*) from inventory i where i.product_id = a.product_id) as a_stores,
             (select count(*) from inventory i where i.product_id = b.product_id) as b_stores,
             exists (select 1 from inventory ia join inventory ib on ib.store_id = ia.store_id
                     where ia.product_id = a.product_id and ib.product_id = b.product_id) as sold_together_in_one_store
      from products a join products b
        on a.product_id < b.product_id and a.unit = b.unit and a.name % b.name and similarity(a.name, b.name) >= p_threshold
      order by similarity(a.name, b.name) desc, a.name
      limit greatest(1, least(coalesce(p_limit, 50), 200))) d), '[]'::jsonb);
end $$;

-- joins two catalog products into one: every store keeps selling it, with its own price and stock
create or replace function merge_products(p_keep uuid, p_remove uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  k products%rowtype; r products%rowtype; v_moved int; v_combined int := 0; v_barcode text; inv record;
begin
  if not is_platform_admin() then raise exception 'Master admin only'; end if;
  if p_keep = p_remove then raise exception 'Choose two different products'; end if;
  select * into k from products where product_id = p_keep for update;
  if not found then raise exception 'Product to keep not found'; end if;
  select * into r from products where product_id = p_remove for update;
  if not found then raise exception 'Product to remove not found'; end if;
  if k.unit <> r.unit then raise exception 'The two products have different units (% and %)', k.unit, r.unit; end if;

  -- stores that sell both: stock is added together, the kept product keeps its price and cost
  for inv in select ir.store_id, ir.quantity from inventory ir where ir.product_id = p_remove
             and exists (select 1 from inventory ik where ik.product_id = p_keep and ik.store_id = ir.store_id) loop
    update inventory set quantity = quantity + inv.quantity, updated_at = now() where product_id = p_keep and store_id = inv.store_id;
    delete from inventory where product_id = p_remove and store_id = inv.store_id;
    v_combined := v_combined + 1;
  end loop;
  update inventory set product_id = p_keep where product_id = p_remove;
  get diagnostics v_moved = row_count;

  update purchase_history set product_id = p_keep where product_id = p_remove;
  update business_orders set product_id = p_keep where product_id = p_remove;
  update order_items set product_id = p_keep where product_id = p_remove;
  update cart_items kk set quantity = kk.quantity + rr.quantity
    from cart_items rr where rr.product_id = p_remove and kk.product_id = p_keep and kk.cart_id = rr.cart_id;
  delete from cart_items rr using cart_items kk where rr.product_id = p_remove and kk.product_id = p_keep and kk.cart_id = rr.cart_id;
  update cart_items set product_id = p_keep where product_id = p_remove;

  v_barcode := r.barcode;
  update products set barcode = null where product_id = p_remove;
  if k.barcode is null and v_barcode is not null then update products set barcode = v_barcode where product_id = p_keep; end if;
  delete from products where product_id = p_remove;
  return jsonb_build_object('kept', p_keep, 'removed', p_remove, 'stores_moved', v_moved, 'stores_combined', v_combined);
end $$;

create or replace function delete_unused_product(p_product_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not is_platform_admin() then raise exception 'Master admin only'; end if;
  if not exists (select 1 from products where product_id = p_product_id) then raise exception 'Product not found'; end if;
  if exists (select 1 from inventory where product_id = p_product_id)
     or exists (select 1 from order_items where product_id = p_product_id)
     or exists (select 1 from cart_items where product_id = p_product_id)
     or exists (select 1 from purchase_history where product_id = p_product_id)
     or exists (select 1 from business_orders where product_id = p_product_id) then
    raise exception 'This product is still in use by a store, an order, a cart or a purchase. Merge it into another product instead.';
  end if;
  delete from products where product_id = p_product_id;
  return jsonb_build_object('deleted', p_product_id);
end $$;

-- 7. PLATFORM REPORTS (no store profit or cost: that stays private to each store)
create or replace function platform_overview(p_from timestamptz, p_to timestamptz) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_platform_admin() then raise exception 'Master admin only'; end if;
  return (
    with paid as (select order_id, store_id, total_amount from orders where status in ('paid', 'completed') and paid_at >= p_from and paid_at < p_to)
    select jsonb_build_object(
      'from', p_from, 'to', p_to,
      'orders', (select count(*) from paid),
      'gmv', coalesce((select sum(total_amount) from paid), 0),
      'average_order_value', coalesce((select round(avg(total_amount), 2) from paid), 0),
      'active_stores', (select count(distinct store_id) from paid),
      'stores', jsonb_build_object('total', (select count(*) from stores), 'active', (select count(*) from stores where status = 'active'),
                                    'suspended', (select count(*) from stores where status = 'suspended'),
                                    'new', (select count(*) from stores where created_at >= p_from and created_at < p_to)),
      'new_customers', (select count(*) from customers where created_at >= p_from and created_at < p_to),
      'refunds', jsonb_build_object('orders', (select count(*) from orders where status = 'refunded' and refunded_at >= p_from and refunded_at < p_to),
                                     'amount', coalesce((select sum(total_amount) from orders where status = 'refunded' and refunded_at >= p_from and refunded_at < p_to), 0)),
      'pending', jsonb_build_object('orders', (select count(*) from orders where status = 'pending'),
                                     'amount', coalesce((select sum(total_amount) from orders where status = 'pending'), 0)),
      'payments_needing_refund', (select count(*) from transactions where needs_refund),
      'applications_waiting', (select count(*) from store_applications where status = 'pending'),
      'by_method', coalesce((select jsonb_object_agg(m, amt) from (
          select coalesce(t.method, t.gateway) as m, sum(t.amount) as amt from transactions t
          where t.status = 'success' and t.paid_at >= p_from and t.paid_at < p_to group by 1) x), '{}'::jsonb),
      'top_stores', coalesce((select jsonb_agg(to_jsonb(t)) from (
          select s.store_id, s.name, count(*) as orders, sum(pd.total_amount) as revenue
          from paid pd join stores s on s.store_id = pd.store_id group by s.store_id, s.name order by sum(pd.total_amount) desc limit 10) t), '[]'::jsonb)));
end $$;

create or replace function platform_store_report(p_from timestamptz, p_to timestamptz) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_platform_admin() then raise exception 'Master admin only'; end if;
  return coalesce((
    select jsonb_agg(to_jsonb(x) order by x.revenue desc, x.name) from (
      select s.store_id, s.name, s.status, s.created_at,
        (select count(*) from business_users bu where bu.store_id = s.store_id) as members,
        (select count(*) from inventory i where i.store_id = s.store_id) as products,
        (select count(*) from orders o where o.store_id = s.store_id and o.status in ('paid', 'completed') and o.paid_at >= p_from and o.paid_at < p_to) as orders,
        coalesce((select sum(o.total_amount) from orders o where o.store_id = s.store_id and o.status in ('paid', 'completed') and o.paid_at >= p_from and o.paid_at < p_to), 0) as revenue,
        coalesce((select sum(o.total_amount) from orders o where o.store_id = s.store_id and o.status = 'refunded' and o.refunded_at >= p_from and o.refunded_at < p_to), 0) as refunds,
        (select count(*) from orders o where o.store_id = s.store_id and o.status = 'pending') as pending_orders,
        (select max(o.paid_at) from orders o where o.store_id = s.store_id and o.status in ('paid', 'completed')) as last_paid_order_at
      from stores s) x), '[]'::jsonb);
end $$;

-- voice agent latency and cost per store (the numbers for the pilot report)
create or replace function platform_voice_report(p_from timestamptz, p_to timestamptz) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_platform_admin() then raise exception 'Master admin only'; end if;
  return jsonb_build_object(
    'from', p_from, 'to', p_to,
    'latency', coalesce((
      select jsonb_agg(to_jsonb(l)) from (
        select coalesce(tool, 'ALL TOOLS') as tool, count(*) as calls,
          round(percentile_cont(0.5) within group (order by ms_speech_to_toolcall + ms_tool_roundtrip)) as voice_to_db_p50_ms,
          round(percentile_cont(0.95) within group (order by ms_speech_to_toolcall + ms_tool_roundtrip)) as voice_to_db_p95_ms,
          round(percentile_cont(0.5) within group (order by ms_tool_server)) as edge_function_p50_ms,
          round(percentile_cont(0.5) within group (order by ms_total)) as ask_to_answer_p50_ms,
          round(percentile_cont(0.95) within group (order by ms_total)) as ask_to_answer_p95_ms
        from agent_metrics
        where kind = 'tool' and ms_speech_to_toolcall is not null and ms_tool_roundtrip is not null and created_at >= p_from and created_at < p_to
        group by rollup (tool) order by (tool is null), tool) l), '[]'::jsonb),
    'stores', coalesce((
      select jsonb_agg(to_jsonb(c) order by c.gemini_usd_from_tokens desc) from (
        select st.name as store, s.sessions, round(s.mic_s / 60, 1) as mic_minutes, round(s.play_s / 60, 1) as agent_speech_minutes,
          round((coalesce(u.a_in, 0) * pricing_rate('audio_in') + coalesce(u.a_out, 0) * pricing_rate('audio_out')
               + coalesce(u.t_in, 0) * pricing_rate('text_in') + coalesce(u.t_out, 0) * pricing_rate('text_out')) / 1e6, 4) as gemini_usd_from_tokens,
          round((s.mic_s * 25 * pricing_rate('audio_in') + s.play_s * 25 * pricing_rate('audio_out')) / 1e6, 4) as gemini_usd_from_minutes,
          round((s.tr_s * 25 * pricing_rate('transcribe_in') + (s.tr_c / 4.0) * pricing_rate('transcribe_out')) / 1e6, 4) as transcriber_usd
        from (select store_id, count(*) as sessions, sum(mic_seconds) as mic_s, sum(playback_seconds) as play_s,
                     sum(transcribe_seconds) as tr_s, sum(transcribe_chars) as tr_c
              from agent_sessions where started_at >= p_from and started_at < p_to group by store_id) s
        left join (select store_id, sum(coalesce(tok_audio_in, 0)) as a_in, sum(coalesce(tok_audio_out, 0)) as a_out,
                          sum(coalesce(tok_text_in, 0)) as t_in, sum(coalesce(tok_text_out, 0) + coalesce(tok_thoughts, 0)) as t_out
                   from agent_metrics where kind = 'usage' and created_at >= p_from and created_at < p_to group by store_id) u on u.store_id = s.store_id
        join stores st on st.store_id = s.store_id) c), '[]'::jsonb));
end $$;

-- A master admin settles a payment that was flagged for refund, in any store
create or replace function platform_resolve_refund(p_transaction_id uuid, p_note text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare t transactions%rowtype;
begin
  if not is_platform_admin() then raise exception 'Master admin only'; end if;
  select * into t from transactions where transaction_id = p_transaction_id for update;
  if not found then raise exception 'Payment not found'; end if;
  if not t.needs_refund then raise exception 'This payment does not need a refund'; end if;
  update transactions set status = 'refunded', refunded_at = now(), needs_refund = false,
         note = left(coalesce(nullif(trim(p_note), ''), note), 200) where transaction_id = t.transaction_id;
  return jsonb_build_object('transaction_id', t.transaction_id, 'refunded', true);
end $$;

-- 8. WHO MAY CALL WHAT (every function above checks is_platform_admin() itself)
revoke all on function platform_admin_list(), catalog_duplicates(real, int), merge_products(uuid, uuid), delete_unused_product(uuid),
  platform_overview(timestamptz, timestamptz), platform_store_report(timestamptz, timestamptz), platform_voice_report(timestamptz, timestamptz),
  platform_resolve_refund(uuid, text) from public, anon;
grant execute on function platform_admin_list(), catalog_duplicates(real, int), merge_products(uuid, uuid), delete_unused_product(uuid),
  platform_overview(timestamptz, timestamptz), platform_store_report(timestamptz, timestamptz), platform_voice_report(timestamptz, timestamptz),
  platform_resolve_refund(uuid, text) to authenticated;

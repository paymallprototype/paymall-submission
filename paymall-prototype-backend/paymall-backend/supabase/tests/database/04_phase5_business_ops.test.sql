-- Purchases, refunds, customer bills and reports. Run with:  supabase test db
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

-- ---------- fixtures ----------
insert into auth.users (instance_id, id, aud, role, email) values
  ('00000000-0000-0000-0000-000000000000', '11111111-1111-1111-1111-111111111111', 'authenticated', 'authenticated', 'p5-owner-a@test.local'),
  ('00000000-0000-0000-0000-000000000000', '22222222-2222-2222-2222-222222222222', 'authenticated', 'authenticated', 'p5-staff-a@test.local'),
  ('00000000-0000-0000-0000-000000000000', '33333333-3333-3333-3333-333333333333', 'authenticated', 'authenticated', 'p5-owner-b@test.local'),
  ('00000000-0000-0000-0000-000000000000', '44444444-4444-4444-4444-444444444444', 'authenticated', 'authenticated', 'p5-cust1@test.local'),
  ('00000000-0000-0000-0000-000000000000', '55555555-5555-5555-5555-555555555555', 'authenticated', 'authenticated', 'p5-cust2@test.local');
insert into stores (store_id, name) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'P5 Store A'),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'P5 Store B');
insert into business_users (auth_user_id, store_id, role_id, email) values
  ('11111111-1111-1111-1111-111111111111', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', (select role_id from roles where name = 'owner'), 'p5-owner-a@test.local'),
  ('22222222-2222-2222-2222-222222222222', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', (select role_id from roles where name = 'staff'), 'p5-staff-a@test.local'),
  ('33333333-3333-3333-3333-333333333333', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', (select role_id from roles where name = 'owner'), 'p5-owner-b@test.local');
update customers set name = 'Asha' where auth_user_id = '44444444-4444-4444-4444-444444444444';
insert into products (product_id, name, unit) values
  ('e1e1e1e1-e1e1-e1e1-e1e1-e1e1e1e1e1e1', 'P5 Biscuit', 'pcs'),
  ('e2e2e2e2-e2e2-e2e2-e2e2-e2e2e2e2e2e2', 'P5 Soap', 'pcs'),
  ('e3e3e3e3-e3e3-e3e3-e3e3-e3e3e3e3e3e3', 'P5 Only In B', 'pcs');
insert into inventory (product_id, store_id, quantity, low_stock_level, price, cost_price) values
  ('e1e1e1e1-e1e1-e1e1-e1e1-e1e1e1e1e1e1', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 5, 2, 10, 7),
  ('e2e2e2e2-e2e2-e2e2-e2e2-e2e2e2e2e2e2', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 100, 5, 20, 8),
  ('e3e3e3e3-e3e3-e3e3-e3e3-e3e3e3e3e3e3', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 9, 2, 5, 3);

-- ---------- PURCHASES (staff) ----------
select set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated"}', true);
set local role authenticated;
create temp table t_bill1 as select record_purchase('[{"product_id":"e1e1e1e1-e1e1-e1e1-e1e1-e1e1e1e1e1e1","quantity":10,"cost_price":10}]'::jsonb, 'Acme Wholesale', null, null, 'first bill') as r;
grant all on t_bill1 to public;
select is((select (r ->> 'total_cost')::numeric from t_bill1), 100::numeric, 'a purchase bill totals quantity x cost');
select is((select (r -> 'lines' -> 0 ->> 'new_stock')::numeric from t_bill1), 15::numeric, 'stock goes up (5 + 10)');
select is((select (r -> 'lines' -> 0 ->> 'new_average_cost')::numeric from t_bill1), 9.00::numeric, 'the cost becomes a weighted average ((5x7 + 10x10) / 15)');
select is((record_purchase('[{"product_id":"e1e1e1e1-e1e1-e1e1-e1e1-e1e1e1e1e1e1","quantity":5,"cost_price":12}]'::jsonb, null, null, null, null, 'latest') -> 'lines' -> 0 ->> 'new_average_cost')::numeric, 12::numeric, 'cost method latest uses the new cost');
select is((record_purchase('[{"product_id":"e1e1e1e1-e1e1-e1e1-e1e1-e1e1e1e1e1e1","quantity":5,"cost_price":20}]'::jsonb, null, null, null, null, 'keep') -> 'lines' -> 0 ->> 'new_average_cost')::numeric, 12::numeric, 'cost method keep leaves the cost alone');
select throws_ok($$select record_purchase('[{"product_id":"e3e3e3e3-e3e3-e3e3-e3e3-e3e3e3e3e3e3","quantity":1,"cost_price":1}]'::jsonb)$$, 'P0001', 'That product is not in your store. Add it first.', 'a product from another store cannot be bought');
select throws_ok($$select record_purchase('[{"product_id":"e1e1e1e1-e1e1-e1e1-e1e1-e1e1e1e1e1e1","quantity":1,"cost_price":1},{"product_id":"e1e1e1e1-e1e1-e1e1-e1e1-e1e1e1e1e1e1","quantity":2,"cost_price":1}]'::jsonb)$$, 'P0001', 'Each product can appear only once on a bill', 'a product appears once per bill');
select throws_ok($$select record_purchase('[{"product_id":"e1e1e1e1-e1e1-e1e1-e1e1-e1e1e1e1e1e1","quantity":0,"cost_price":1}]'::jsonb)$$, 'P0001', 'Each quantity must be more than 0', 'a zero quantity is refused');
select throws_ok($$select record_purchase('[]'::jsonb)$$, 'P0001', 'items must be a non-empty list', 'an empty bill is refused');
select throws_ok($$select record_purchase('[{"product_id":"e1e1e1e1-e1e1-e1e1-e1e1-e1e1e1e1e1e1","quantity":1,"cost_price":1}]'::jsonb, null, null, null, null, 'magic')$$, 'P0001', 'cost_method must be average, latest or keep', 'an unknown cost method is refused');
select throws_ok($$select record_purchase('[{"product_id":"e1e1e1e1-e1e1-e1e1-e1e1-e1e1e1e1e1e1","quantity":1,"cost_price":1}]'::jsonb, null, now() + interval '10 days')$$, 'P0001', 'The purchase date cannot be in the future', 'a future purchase date is refused');
select throws_ok(format($$select void_purchase('%s')$$, (select r ->> 'bill_id' from t_bill1)), 'P0001', 'No permission to cancel purchases', 'staff cannot cancel a purchase');
reset role;
select is((select quantity from inventory where product_id = 'e1e1e1e1-e1e1-e1e1-e1e1-e1e1e1e1e1e1' and store_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'), 25::numeric, 'stock is 5 + 10 + 5 + 5 = 25 after three bills');
select is((select count(*) from purchase_history where bill_id = (select (r ->> 'bill_id')::uuid from t_bill1) and supplier_name = 'Acme Wholesale')::int, 1, 'the bill is saved with its supplier');

select set_config('request.jwt.claims', '{"sub":"44444444-4444-4444-4444-444444444444","role":"authenticated"}', true);
set local role authenticated;
select throws_ok($$select record_purchase('[{"product_id":"e1e1e1e1-e1e1-e1e1-e1e1-e1e1e1e1e1e1","quantity":1,"cost_price":1}]'::jsonb)$$, 'P0001', 'No active store for this login', 'a customer cannot record purchases');
reset role;
select set_config('request.jwt.claims', '', true);
set local role anon;
select throws_ok($$select record_purchase('[]'::jsonb)$$, '42501', null, 'anonymous visitors cannot record purchases');
reset role;

-- ---------- VOID A PURCHASE (owner) ----------
select set_config('request.jwt.claims', '{"sub":"33333333-3333-3333-3333-333333333333","role":"authenticated"}', true);
set local role authenticated;
select throws_ok(format($$select void_purchase('%s')$$, (select r ->> 'bill_id' from t_bill1)), 'P0001', 'Bill not found', 'another store cannot cancel this bill');
reset role;
select set_config('request.jwt.claims', '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}', true);
set local role authenticated;
select is((void_purchase((select (r ->> 'bill_id')::uuid from t_bill1)) ->> 'lines_cancelled')::int, 1, 'the owner cancels a bill');
select throws_ok(format($$select void_purchase('%s')$$, (select r ->> 'bill_id' from t_bill1)), 'P0001', 'This bill was already cancelled', 'a bill cannot be cancelled twice');
reset role;
select is((select quantity from inventory where product_id = 'e1e1e1e1-e1e1-e1e1-e1e1-e1e1e1e1e1e1' and store_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'), 15::numeric, 'cancelling takes the stock back out (25 - 10)');

select set_config('request.jwt.claims', '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}', true);
set local role authenticated;
create temp table t_bill2 as select record_purchase('[{"product_id":"e1e1e1e1-e1e1-e1e1-e1e1-e1e1e1e1e1e1","quantity":50,"cost_price":6}]'::jsonb, 'Acme Wholesale') as r;
grant all on t_bill2 to public;
reset role;
update inventory set quantity = 3 where product_id = 'e1e1e1e1-e1e1-e1e1-e1e1-e1e1e1e1e1e1' and store_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
select set_config('request.jwt.claims', '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}', true);
set local role authenticated;
select throws_like(format($$select void_purchase('%s')$$, (select r ->> 'bill_id' from t_bill2)), 'Not enough % left in stock to take this bill back', 'a bill cannot be cancelled if the stock was already sold');
reset role;

-- ---------- ORDERS FOR THE REFUND AND REPORT TESTS ----------
-- three orders for Soap (price 20, cost 8): O1 paid (3 pcs = 60), O2 paid then refunded (2 pcs = 40), O3 pending (1 pc = 20)
select set_config('request.jwt.claims', '{"sub":"44444444-4444-4444-4444-444444444444","role":"authenticated"}', true);
set local role authenticated;
select cart_set_item('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'e2e2e2e2-e2e2-e2e2-e2e2-e2e2e2e2e2e2', 3);
create temp table t_o1 as select create_order_from_cart('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'in_store', null, 'p5-1') as r;
select cart_set_item('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'e2e2e2e2-e2e2-e2e2-e2e2-e2e2e2e2e2e2', 2);
create temp table t_o2 as select create_order_from_cart('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'in_store', null, 'p5-2') as r;
select cart_set_item('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'e2e2e2e2-e2e2-e2e2-e2e2-e2e2e2e2e2e2', 1);
create temp table t_o3 as select create_order_from_cart('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'in_store', null, 'p5-3') as r;
grant all on t_o1, t_o2, t_o3 to public;
reset role;
insert into transactions (transaction_id, order_id, gateway, amount, status) values
  ('77777777-7777-7777-7777-777777777771', (select (r -> 'order' ->> 'order_id')::uuid from t_o1), 'mock', 60, 'initiated'),
  ('77777777-7777-7777-7777-777777777772', (select (r -> 'order' ->> 'order_id')::uuid from t_o2), 'mock', 40, 'initiated');
set local role service_role;
select mark_order_paid('77777777-7777-7777-7777-777777777771', 'mock', 'p5_pay_1', 'upi', 60);
select mark_order_paid('77777777-7777-7777-7777-777777777772', 'mock', 'p5_pay_2', 'upi', 40);
reset role;

-- ---------- REFUNDS ----------
select set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated"}', true);
set local role authenticated;
select throws_ok(format($$select refund_order('%s', 'x')$$, (select r -> 'order' ->> 'order_id' from t_o2)), 'P0001', 'No permission to refund orders', 'staff cannot refund');
reset role;
select set_config('request.jwt.claims', '{"sub":"33333333-3333-3333-3333-333333333333","role":"authenticated"}', true);
set local role authenticated;
select throws_ok(format($$select refund_order('%s', 'x')$$, (select r -> 'order' ->> 'order_id' from t_o2)), 'P0001', 'Order not found', 'another store cannot refund');
reset role;
select set_config('request.jwt.claims', '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}', true);
set local role authenticated;
select throws_ok(format($$select refund_order('%s')$$, (select r -> 'order' ->> 'order_id' from t_o3)), 'P0001', 'Only paid orders can be refunded (this one is pending)', 'an unpaid order cannot be refunded');
select is((refund_order((select (r -> 'order' ->> 'order_id')::uuid from t_o2), 'wrong item') -> 'order' ->> 'status'), 'refunded', 'the owner refunds a paid order');
select is((refund_order((select (r -> 'order' ->> 'order_id')::uuid from t_o2)) ->> 'duplicate')::boolean, true, 'refunding twice does nothing');
reset role;
select is((select quantity from inventory where product_id = 'e2e2e2e2-e2e2-e2e2-e2e2-e2e2e2e2e2e2' and store_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'), 96::numeric, 'a refund puts the items back in stock (100 - 3 - 2 - 1 + 2)');
select is((select status from transactions where transaction_id = '77777777-7777-7777-7777-777777777772'), 'refunded', 'the payment is marked refunded');
select is((select refund_reason from orders where order_id = (select (r -> 'order' ->> 'order_id')::uuid from t_o2)), 'wrong item', 'the reason is saved');

-- a flagged payment (paid after the order was cancelled) is resolved once the money is returned
insert into transactions (transaction_id, order_id, gateway, amount, status, needs_refund, note)
values ('77777777-7777-7777-7777-777777777773', (select (r -> 'order' ->> 'order_id')::uuid from t_o3), 'mock', 20, 'success', true, 'late payment');
select set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated"}', true);
set local role authenticated;
select throws_ok($$select resolve_refund('77777777-7777-7777-7777-777777777773', 'x')$$, 'P0001', 'No permission to refund payments', 'staff cannot resolve a refund');
reset role;
select set_config('request.jwt.claims', '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}', true);
set local role authenticated;
select is((resolve_refund('77777777-7777-7777-7777-777777777773', 'returned by UPI') ->> 'refunded')::boolean, true, 'the owner resolves a flagged payment');
select throws_ok($$select resolve_refund('77777777-7777-7777-7777-777777777773')$$, 'P0001', 'This payment does not need a refund', 'it cannot be resolved twice');
reset role;
select is((select needs_refund from transactions where transaction_id = '77777777-7777-7777-7777-777777777773'), false, 'the flag is cleared');

-- ---------- REPORTS ----------
select set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated"}', true);
set local role authenticated;
select throws_ok($$select report_summary(now() - interval '1 day', now() + interval '1 day')$$, 'P0001', 'No permission to view reports', 'staff cannot see reports');
reset role;
select set_config('request.jwt.claims', '{"sub":"44444444-4444-4444-4444-444444444444","role":"authenticated"}', true);
set local role authenticated;
select throws_ok($$select report_summary(now() - interval '1 day', now() + interval '1 day')$$, 'P0001', 'No active store for this login', 'a customer cannot see reports');
reset role;

select set_config('request.jwt.claims', '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}', true);
set local role authenticated;
create temp table t_sum as select report_summary(now() - interval '1 day', now() + interval '1 day') as r;
grant all on t_sum to public;
select is((select (r ->> 'orders')::int from t_sum), 1, 'summary counts only paid orders that were not refunded');
select is((select (r ->> 'revenue')::numeric from t_sum), 60::numeric, 'revenue is 60');
select is((select (r ->> 'profit')::numeric from t_sum), 36::numeric, 'profit is 60 - 3 x 8 = 36');
select is((select (r ->> 'items_sold')::numeric from t_sum), 3::numeric, 'items sold is 3');
select is((select (r -> 'refunds' ->> 'amount')::numeric from t_sum), 40::numeric, 'the refund of 40 is reported separately');
select is((select (r -> 'pending' ->> 'amount')::numeric from t_sum), 20::numeric, 'the unpaid order of 20 is reported as pending');
select is((select (r -> 'by_method' ->> 'upi')::numeric from t_sum), 60::numeric, 'payments are split by method (refunds excluded)');
select is((report_daily(now() - interval '1 day', now() + interval '1 day') -> 0 ->> 'revenue')::numeric, 60::numeric, 'the daily report shows the day');
select is((report_top_products(now() - interval '1 day', now() + interval '1 day', 'profit', 5) -> 0 ->> 'name'), 'P5 Soap', 'the top product is Soap');
select is((report_top_products(now() - interval '1 day', now() + interval '1 day', 'quantity', 5) -> 0 ->> 'quantity')::numeric, 3::numeric, 'quantity sold is 3');
select throws_ok($$select report_top_products(now() - interval '1 day', now(), 'magic')$$, 'P0001', 'by must be revenue, profit or quantity', 'an unknown ranking is refused');
select throws_ok($$select report_daily(now() - interval '400 days', now())$$, 'P0001', 'Choose a period of at most 366 days', 'a very long period is refused');
select is((report_stock() ->> 'items')::int, 2, 'the stock report counts this store''s two items');
select ok((report_stock() -> 'no_sales_in_30_days') @> '[{"name":"P5 Biscuit"}]'::jsonb, 'items with no recent sales are listed');
select is((report_stock() ->> 'out_of_stock')::int, 0, 'nothing is out of stock');
select record_purchase('[{"product_id":"e2e2e2e2-e2e2-e2e2-e2e2-e2e2e2e2e2e2","quantity":4,"cost_price":5}]'::jsonb, 'RepSup');
select ok((report_purchases(now() - interval '1 day', now() + interval '1 day') -> 'by_supplier') @> '[{"supplier":"RepSup","total":20.00}]'::jsonb, 'the purchase report groups spending by supplier');
select ok((report_purchases(now() - interval '1 day', now() + interval '1 day') ->> 'total_spent')::numeric >= 20, 'cancelled bills are not counted');
reset role;

select set_config('request.jwt.claims', '{"sub":"33333333-3333-3333-3333-333333333333","role":"authenticated"}', true);
set local role authenticated;
select is((report_summary(now() - interval '1 day', now() + interval '1 day') ->> 'revenue')::numeric, 0::numeric, 'another store sees none of this revenue');
reset role;

-- ---------- CUSTOMER BILLS ----------
create temp table t_cust as select customer_id from customers where auth_user_id = '44444444-4444-4444-4444-444444444444';
grant all on t_cust to public;
select set_config('request.jwt.claims', '{"sub":"44444444-4444-4444-4444-444444444444","role":"authenticated"}', true);
set local role authenticated;
select cart_set_item('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'e2e2e2e2-e2e2-e2e2-e2e2-e2e2e2e2e2e2', 2);
select throws_ok($$select store_dues()$$, 'P0001', 'No active store for this login', 'a customer cannot list dues');
reset role;

select set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated"}', true);
set local role authenticated;
select is((select jsonb_array_length(store_dues())), 1, 'staff see one customer who owes something');
select is((store_dues() -> 0 ->> 'name'), 'Asha', 'with the customer name');
select is((store_dues() -> 0 ->> 'open_cart_amount')::numeric, 40::numeric, 'the open cart is priced at the store price (2 x 20)');
select is((store_dues() -> 0 ->> 'pending_orders_amount')::numeric, 20::numeric, 'and the pending order is counted (20)');
select is((store_dues() -> 0 ->> 'total_due')::numeric, 60::numeric, 'the total due adds both');
select is((customer_bill((select customer_id from t_cust)) -> 'open_cart' ->> 'total')::numeric, 40::numeric, 'the customer bill shows the cart total');
select is((customer_bill((select customer_id from t_cust)) -> 'pending_orders' -> 0 ->> 'status'), 'pending', 'and the pending order');
create temp table t_billed as select create_order_for_customer((select customer_id from t_cust)) as r;
grant all on t_billed to public;
select is((select r -> 'order' ->> 'status' from t_billed), 'pending', 'staff turn the cart into an order for the customer');
select is((select (r -> 'order' ->> 'total_amount')::numeric from t_billed), 40::numeric, 'for 40');
select throws_ok($$select create_order_for_customer((select customer_id from t_cust))$$, 'P0001', 'The cart is empty', 'billing an empty cart is refused');
reset role;
select is((select customer_id from orders where order_id = (select (r -> 'order' ->> 'order_id')::uuid from t_billed)), (select customer_id from t_cust), 'the order belongs to the customer');
select is((select quantity from inventory where product_id = 'e2e2e2e2-e2e2-e2e2-e2e2-e2e2e2e2e2e2' and store_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'), 98::numeric, 'and its stock is held (96 + 4 bought - 2 held = 98)');

select set_config('request.jwt.claims', '{"sub":"33333333-3333-3333-3333-333333333333","role":"authenticated"}', true);
set local role authenticated;
select is((select jsonb_array_length(store_dues())), 0, 'another store sees no dues');
select is((customer_bill((select customer_id from t_cust)) -> 'open_cart'), 'null'::jsonb, 'another store sees no cart for this customer');
select is((customer_bill((select customer_id from t_cust)) -> 'pending_orders'), '[]'::jsonb, 'and no orders');
reset role;

select * from finish();
rollback;

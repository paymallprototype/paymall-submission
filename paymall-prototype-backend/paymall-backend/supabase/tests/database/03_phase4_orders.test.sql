-- Cart, checkout, payment and order lifecycle tests. Run with:  supabase test db
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

create function public.test_rows_affected(q text) returns int language plpgsql as $$
declare n int;
begin execute q; get diagnostics n = row_count; return n; end $$;

-- ---------- fixtures ----------
insert into auth.users (instance_id, id, aud, role, email) values
  ('00000000-0000-0000-0000-000000000000', '11111111-1111-1111-1111-111111111111', 'authenticated', 'authenticated', 'p4-owner-a@test.local'),
  ('00000000-0000-0000-0000-000000000000', '22222222-2222-2222-2222-222222222222', 'authenticated', 'authenticated', 'p4-staff-a@test.local'),
  ('00000000-0000-0000-0000-000000000000', '33333333-3333-3333-3333-333333333333', 'authenticated', 'authenticated', 'p4-owner-b@test.local'),
  ('00000000-0000-0000-0000-000000000000', '44444444-4444-4444-4444-444444444444', 'authenticated', 'authenticated', 'p4-cust1@test.local'),
  ('00000000-0000-0000-0000-000000000000', '55555555-5555-5555-5555-555555555555', 'authenticated', 'authenticated', 'p4-cust2@test.local');
insert into stores (store_id, name) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'P4 Store A'),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'P4 Store B');
insert into business_users (auth_user_id, store_id, role_id, email) values
  ('11111111-1111-1111-1111-111111111111', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', (select role_id from roles where name = 'owner'), 'p4-owner-a@test.local'),
  ('22222222-2222-2222-2222-222222222222', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', (select role_id from roles where name = 'staff'), 'p4-staff-a@test.local'),
  ('33333333-3333-3333-3333-333333333333', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', (select role_id from roles where name = 'owner'), 'p4-owner-b@test.local');
insert into products (product_id, name, unit) values
  ('e1e1e1e1-e1e1-e1e1-e1e1-e1e1e1e1e1e1', 'P4 Biscuit', 'pcs'),
  ('e2e2e2e2-e2e2-e2e2-e2e2-e2e2e2e2e2e2', 'P4 Rice', 'kg'),
  ('e3e3e3e3-e3e3-e3e3-e3e3-e3e3e3e3e3e3', 'P4 Only In B', 'pcs');
insert into inventory (product_id, store_id, quantity, low_stock_level, price, cost_price) values
  ('e1e1e1e1-e1e1-e1e1-e1e1-e1e1e1e1e1e1', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 5, 2, 10, 7),
  ('e2e2e2e2-e2e2-e2e2-e2e2-e2e2e2e2e2e2', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 20, 2, 50, 40),
  ('e3e3e3e3-e3e3-e3e3-e3e3-e3e3e3e3e3e3', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 9, 2, 5, 3);

-- ---------- CART (customer 1) ----------
select set_config('request.jwt.claims', '{"sub":"44444444-4444-4444-4444-444444444444","role":"authenticated"}', true);
set local role authenticated;

select is((cart_set_item('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'e1e1e1e1-e1e1-e1e1-e1e1-e1e1e1e1e1e1', 2) ->> 'total')::numeric, 20::numeric, 'cart total uses the store price');
select is((cart_set_item('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'e2e2e2e2-e2e2-e2e2-e2e2-e2e2e2e2e2e2', 1.5) ->> 'total')::numeric, 95::numeric, 'fractional kilos are allowed');
select throws_ok($$select cart_set_item('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'e1e1e1e1-e1e1-e1e1-e1e1-e1e1e1e1e1e1', 1.5)$$, 'P0001', 'Items sold by the piece need a whole number', 'pieces need whole numbers');
select throws_ok($$select cart_set_item('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'e3e3e3e3-e3e3-e3e3-e3e3-e3e3e3e3e3e3', 1)$$, 'P0001', 'This product is not sold by this store', 'a product from another store cannot be added');
select throws_ok($$select cart_set_item('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'e1e1e1e1-e1e1-e1e1-e1e1-e1e1e1e1e1e1', -1)$$, 'P0001', 'Quantity must be between 0 and 1000', 'a negative quantity is refused');
select throws_ok($$insert into cart_items (cart_id, product_id, quantity, unit_price) select cart_id, 'e1e1e1e1-e1e1-e1e1-e1e1-e1e1e1e1e1e1', 1, 0.01 from carts limit 1$$, '42501', null, 'a customer cannot write cart rows directly (no fake prices)');
select throws_ok($$insert into orders (customer_id, store_id, total_amount) select customer_id, 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 0.01 from customers limit 1$$, '42501', null, 'a customer cannot create an order directly');
select is((cart_set_item('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'e2e2e2e2-e2e2-e2e2-e2e2-e2e2e2e2e2e2', 0) ->> 'total')::numeric, 20::numeric, 'quantity 0 removes an item');
reset role;

-- ---------- CHECKOUT ----------
select set_config('request.jwt.claims', '{"sub":"44444444-4444-4444-4444-444444444444","role":"authenticated"}', true);
set local role authenticated;
create temp table t_order as select create_order_from_cart('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'in_store', null, 'key-1') as r;
grant all on t_order to public;
select is((select (r -> 'order' ->> 'status') from t_order), 'pending', 'checkout creates a pending order');
select is((select (r -> 'order' ->> 'total_amount')::numeric from t_order), 20::numeric, 'the order total is right');
reset role;
select is((select quantity from inventory where product_id = 'e1e1e1e1-e1e1-e1e1-e1e1-e1e1e1e1e1e1' and store_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'), 3::numeric, 'stock is held (5 - 2 = 3)');
select is((select cost_price from order_items where order_id = (select (r -> 'order' ->> 'order_id')::uuid from t_order)), 7::numeric, 'the cost price is copied into the order for profit reports');
select is((select status from carts where customer_id = (select customer_id from customers where auth_user_id = '44444444-4444-4444-4444-444444444444') and store_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'), 'ordered', 'the cart is closed');

select set_config('request.jwt.claims', '{"sub":"44444444-4444-4444-4444-444444444444","role":"authenticated"}', true);
set local role authenticated;
select is((create_order_from_cart('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'in_store', null, 'key-1') ->> 'duplicate')::boolean, true, 'the same request again returns the same order');
select is((create_order_from_cart('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'in_store', null, 'key-1') -> 'order' ->> 'order_id'), (select (r -> 'order' ->> 'order_id') from t_order), 'and it is really the same order');
select throws_ok($$select create_order_from_cart('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'in_store', null, 'key-2')$$, 'P0001', 'The cart is empty', 'an empty cart cannot be checked out');
select is((select count(*) from order_items where quantity > 0)::int, 1, 'a customer can read the lines of their own order');
select throws_ok($$select cost_price from order_items$$, '42501', null, 'a customer cannot read the store''s cost price on order lines');
select throws_ok($$select * from order_items$$, '42501', null, 'select * on order lines is refused (cost price is not readable)');

-- not enough stock: nothing is created and nothing is held
select cart_set_item('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'e1e1e1e1-e1e1-e1e1-e1e1-e1e1e1e1e1e1', 4);
select is((create_order_from_cart('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'in_store', null, 'key-3') -> 'problems' -> 0 ->> 'problem'), 'insufficient_stock', 'too many items is reported');
select is((select count(*) from orders where idempotency_key = 'key-3')::int, 0, 'and no order is created');
select throws_ok($$select create_order_from_cart('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'pickup', null, 'key-4')$$, 'P0001', 'Choose a pickup time in the future', 'a pickup order needs a time');
select cart_clear('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa');
reset role;

-- ---------- ANOTHER CUSTOMER CANNOT SEE OR CANCEL IT ----------
select set_config('request.jwt.claims', '{"sub":"55555555-5555-5555-5555-555555555555","role":"authenticated"}', true);
set local role authenticated;
select is((select count(*) from orders where store_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa')::int, 0, 'another customer cannot see the order');
select throws_ok(format($$select cancel_order('%s')$$, (select r -> 'order' ->> 'order_id' from t_order)), 'P0001', 'Order not found', 'another customer cannot cancel it');
reset role;

-- ---------- CANCEL GIVES STOCK BACK ----------
select set_config('request.jwt.claims', '{"sub":"44444444-4444-4444-4444-444444444444","role":"authenticated"}', true);
set local role authenticated;
select is((cancel_order((select (r -> 'order' ->> 'order_id')::uuid from t_order)) -> 'order' ->> 'status'), 'cancelled', 'the customer cancels an unpaid order');
select is((cancel_order((select (r -> 'order' ->> 'order_id')::uuid from t_order)) ->> 'duplicate')::boolean, true, 'cancelling twice is harmless');
reset role;
select is((select quantity from inventory where product_id = 'e1e1e1e1-e1e1-e1e1-e1e1-e1e1e1e1e1e1' and store_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'), 5::numeric, 'cancelling returns the stock');

-- ---------- EXPIRY ----------
select set_config('request.jwt.claims', '{"sub":"44444444-4444-4444-4444-444444444444","role":"authenticated"}', true);
set local role authenticated;
select cart_set_item('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'e1e1e1e1-e1e1-e1e1-e1e1-e1e1e1e1e1e1', 3);
create temp table t_order2 as select create_order_from_cart('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'in_store', null, 'key-5') as r;
grant all on t_order2 to public;
reset role;
select is((select quantity from inventory where product_id = 'e1e1e1e1-e1e1-e1e1-e1e1-e1e1e1e1e1e1' and store_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'), 2::numeric, 'a second order holds stock again (5 - 3 = 2)');
update orders set expires_at = now() - interval '1 minute' where order_id = (select (r -> 'order' ->> 'order_id')::uuid from t_order2);
set local role service_role;
select is(expire_pending_orders(), 1, 'one expired order is cancelled');
reset role;
select is((select quantity from inventory where product_id = 'e1e1e1e1-e1e1-e1e1-e1e1-e1e1e1e1e1e1' and store_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'), 5::numeric, 'and its stock is returned');
select is((select cancel_reason from orders where order_id = (select (r -> 'order' ->> 'order_id')::uuid from t_order2)), 'expired', 'the reason is recorded');

-- ---------- WHO MAY CALL PAYMENT FUNCTIONS ----------
select set_config('request.jwt.claims', '{"sub":"44444444-4444-4444-4444-444444444444","role":"authenticated"}', true);
set local role authenticated;
select throws_ok($$select mark_order_paid(gen_random_uuid(), 'mock', 'x', 'upi', 1)$$, '42501', null, 'a customer cannot mark an order paid');
select throws_ok($$select mark_payment_failed(gen_random_uuid(), 'mock', 'x')$$, '42501', null, 'a customer cannot mark a payment failed');
select throws_ok($$select expire_pending_orders()$$, '42501', null, 'a customer cannot run order expiry');
select throws_ok($$select record_counter_payment(gen_random_uuid(), 'cash', null)$$, 'P0001', 'Order not found', 'a customer cannot take counter payments');
reset role;
select set_config('request.jwt.claims', '', true);
set local role anon;
select throws_ok($$select cart_get('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa')$$, '42501', null, 'anonymous visitors cannot use carts');
reset role;

-- ---------- PAYMENT RESULTS (backend) ----------
select set_config('request.jwt.claims', '{"sub":"44444444-4444-4444-4444-444444444444","role":"authenticated"}', true);
set local role authenticated;
select cart_set_item('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'e1e1e1e1-e1e1-e1e1-e1e1-e1e1e1e1e1e1', 1);
create temp table t_order3 as select create_order_from_cart('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'in_store', null, 'key-6') as r;
grant all on t_order3 to public;
reset role;
insert into transactions (transaction_id, order_id, gateway, amount, status)
values ('77777777-7777-7777-7777-777777777771', (select (r -> 'order' ->> 'order_id')::uuid from t_order3), 'mock', 10, 'initiated');

set local role service_role;
select is((mark_order_paid('77777777-7777-7777-7777-777777777771', 'mock', 'pay_1', 'upi', 9) ->> 'reason'), 'amount_mismatch', 'a payment of the wrong amount is rejected');
reset role;
select is((select needs_refund from transactions where transaction_id = '77777777-7777-7777-7777-777777777771'), true, 'and flagged for refund');
select is((select status from orders where order_id = (select (r -> 'order' ->> 'order_id')::uuid from t_order3)), 'pending', 'the order stays pending after a wrong amount');

insert into transactions (transaction_id, order_id, gateway, amount, status)
values ('77777777-7777-7777-7777-777777777772', (select (r -> 'order' ->> 'order_id')::uuid from t_order3), 'mock', 10, 'initiated');
set local role service_role;
select is((mark_order_paid('77777777-7777-7777-7777-777777777772', 'mock', 'pay_2', 'upi', 10) ->> 'order_status'), 'paid', 'the right amount marks the order paid');
select is((mark_order_paid('77777777-7777-7777-7777-777777777772', 'mock', 'pay_2', 'upi', 10) ->> 'already')::boolean, true, 'a repeated gateway message does nothing');
select throws_ok($$select mark_order_paid('77777777-7777-7777-7777-777777777772', 'other', 'pay_2', 'upi', 10)$$, 'P0001', 'Gateway mismatch', 'the gateway must match the transaction');
reset role;
select ok((select paid_at from orders where order_id = (select (r -> 'order' ->> 'order_id')::uuid from t_order3)) is not null, 'paid_at is recorded');
select throws_ok($$insert into transactions (order_id, gateway, gateway_payment_id, amount) select order_id, 'mock', 'pay_2', 10 from orders limit 1$$, '23505', null, 'the same gateway payment id cannot be recorded twice');

-- ---------- STORE SIDE ----------
select set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated"}', true);
set local role authenticated;
select is(test_rows_affected($q$update orders set status = 'paid'$q$), 0, 'staff cannot change an order directly');
select is((complete_order((select (r -> 'order' ->> 'order_id')::uuid from t_order3)) -> 'order' ->> 'status'), 'completed', 'staff hands over a paid order');
reset role;

select set_config('request.jwt.claims', '{"sub":"44444444-4444-4444-4444-444444444444","role":"authenticated"}', true);
set local role authenticated;
select cart_set_item('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'e1e1e1e1-e1e1-e1e1-e1e1-e1e1e1e1e1e1', 2);
create temp table t_order4 as select create_order_from_cart('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'in_store', null, 'key-7') as r;
grant all on t_order4 to public;
reset role;

select set_config('request.jwt.claims', '{"sub":"33333333-3333-3333-3333-333333333333","role":"authenticated"}', true);
set local role authenticated;
select throws_ok(format($$select record_counter_payment('%s', 'cash', null)$$, (select r -> 'order' ->> 'order_id' from t_order4)), 'P0001', 'Order not found', 'another store cannot take payment for this order');
select throws_ok(format($$select complete_order('%s')$$, (select r -> 'order' ->> 'order_id' from t_order4)), 'P0001', 'Order not found', 'another store cannot complete it');
reset role;

select set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated"}', true);
set local role authenticated;
select throws_ok(format($$select complete_order('%s')$$, (select r -> 'order' ->> 'order_id' from t_order4)), 'P0001', null, 'an unpaid order cannot be handed over');
select throws_ok(format($$select record_counter_payment('%s', 'bitcoin', null)$$, (select r -> 'order' ->> 'order_id' from t_order4)), 'P0001', 'method must be cash, upi_qr or card', 'an unknown payment method is refused');
select is((record_counter_payment((select (r -> 'order' ->> 'order_id')::uuid from t_order4), 'upi_qr', 'UPI-REF-1') -> 'order' ->> 'status'), 'paid', 'staff takes a counter payment');
select is((record_counter_payment((select (r -> 'order' ->> 'order_id')::uuid from t_order4), 'cash', null) ->> 'duplicate')::boolean, true, 'paying an already paid order does nothing');
select throws_ok(format($$select cancel_order('%s')$$, (select r -> 'order' ->> 'order_id' from t_order4)), 'P0001', 'Only unpaid orders can be cancelled here. A paid order needs a refund.', 'a paid order cannot be cancelled here');
reset role;
select is((select amount from transactions where order_id = (select (r -> 'order' ->> 'order_id')::uuid from t_order4) and gateway = 'counter'), 20::numeric, 'the counter payment is recorded with the order amount');

-- store cancels an unpaid order and stock returns
select set_config('request.jwt.claims', '{"sub":"44444444-4444-4444-4444-444444444444","role":"authenticated"}', true);
set local role authenticated;
select cart_set_item('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'e1e1e1e1-e1e1-e1e1-e1e1-e1e1e1e1e1e1', 1);
create temp table t_order5 as select create_order_from_cart('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'in_store', null, 'key-8') as r;
grant all on t_order5 to public;
reset role;
select set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated"}', true);
set local role authenticated;
select is((cancel_order((select (r -> 'order' ->> 'order_id')::uuid from t_order5), 'customer left') -> 'order' ->> 'status'), 'cancelled', 'staff can cancel an unpaid order');
reset role;
select is((select cancel_reason from orders where order_id = (select (r -> 'order' ->> 'order_id')::uuid from t_order5)), 'customer left', 'with the reason given');

-- ---------- SUSPENDED STORE ----------
update stores set status = 'suspended' where store_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
select set_config('request.jwt.claims', '{"sub":"44444444-4444-4444-4444-444444444444","role":"authenticated"}', true);
set local role authenticated;
select throws_ok($$select cart_set_item('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'e1e1e1e1-e1e1-e1e1-e1e1-e1e1e1e1e1e1', 1)$$, 'P0001', 'Store not available', 'nobody can shop at a suspended store');
reset role;

select * from finish();
rollback;

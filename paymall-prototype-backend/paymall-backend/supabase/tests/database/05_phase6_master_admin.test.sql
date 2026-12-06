-- Master admin tests. Run with:  supabase test db
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

-- ---------- fixtures ----------
insert into auth.users (instance_id, id, aud, role, email) values
  ('00000000-0000-0000-0000-000000000000', '66666666-6666-6666-6666-666666666666', 'authenticated', 'authenticated', 'p6-admin@test.local'),
  ('00000000-0000-0000-0000-000000000000', '11111111-1111-1111-1111-111111111111', 'authenticated', 'authenticated', 'p6-owner-a@test.local'),
  ('00000000-0000-0000-0000-000000000000', '33333333-3333-3333-3333-333333333333', 'authenticated', 'authenticated', 'p6-owner-b@test.local'),
  ('00000000-0000-0000-0000-000000000000', '44444444-4444-4444-4444-444444444444', 'authenticated', 'authenticated', 'p6-cust1@test.local'),
  ('00000000-0000-0000-0000-000000000000', '55555555-5555-5555-5555-555555555555', 'authenticated', 'authenticated', 'p6-cust2@test.local'),
  ('00000000-0000-0000-0000-000000000000', '77777777-7777-7777-7777-777777777777', 'authenticated', 'authenticated', 'p6-applicant@test.local');
insert into platform_admins (auth_user_id) values ('66666666-6666-6666-6666-666666666666');
insert into stores (store_id, name) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'P6 Store A'),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'P6 Store B');
insert into business_users (auth_user_id, store_id, role_id, email) values
  ('11111111-1111-1111-1111-111111111111', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', (select role_id from roles where name = 'owner'), 'p6-owner-a@test.local'),
  ('33333333-3333-3333-3333-333333333333', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', (select role_id from roles where name = 'owner'), 'p6-owner-b@test.local');
insert into products (product_id, name, unit, barcode) values
  ('e1e1e1e1-e1e1-e1e1-e1e1-e1e1e1e1e1e1', 'P6 Maggi Noodles', 'pcs', null),
  ('e2e2e2e2-e2e2-e2e2-e2e2-e2e2e2e2e2e2', 'P6 Maggi Noodle', 'pcs', '9666666666666'),
  ('e3e3e3e3-e3e3-e3e3-e3e3-e3e3e3e3e3e3', 'P6 Zzxq Kilo Thing', 'kg', null),
  ('e4e4e4e4-e4e4-e4e4-e4e4-e4e4e4e4e4e4', 'P6 Unused Product', 'pcs', null);
insert into inventory (product_id, store_id, quantity, low_stock_level, price, cost_price) values
  ('e1e1e1e1-e1e1-e1e1-e1e1-e1e1e1e1e1e1', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 5, 2, 10, 7),
  ('e2e2e2e2-e2e2-e2e2-e2e2-e2e2e2e2e2e2', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 3, 2, 11, 8),
  ('e2e2e2e2-e2e2-e2e2-e2e2-e2e2e2e2e2e2', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 7, 2, 12, 9);
-- a cart with both duplicates, an order line and a purchase line for the product that will be merged away
insert into carts (cart_id, customer_id, store_id) values
  ('c1c1c1c1-c1c1-c1c1-c1c1-c1c1c1c1c1c1', (select customer_id from customers where auth_user_id = '44444444-4444-4444-4444-444444444444'), 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa');
insert into cart_items (cart_id, product_id, quantity, unit_price) values
  ('c1c1c1c1-c1c1-c1c1-c1c1-c1c1c1c1c1c1', 'e1e1e1e1-e1e1-e1e1-e1e1-e1e1e1e1e1e1', 2, 10),
  ('c1c1c1c1-c1c1-c1c1-c1c1-c1c1c1c1c1c1', 'e2e2e2e2-e2e2-e2e2-e2e2-e2e2e2e2e2e2', 1, 11);
insert into orders (order_id, customer_id, store_id, total_amount, status, paid_at) values
  ('d1d1d1d1-d1d1-d1d1-d1d1-d1d1d1d1d1d1', (select customer_id from customers where auth_user_id = '44444444-4444-4444-4444-444444444444'), 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 100, 'paid', now());
insert into order_items (order_id, product_id, quantity, unit_price, cost_price) values
  ('d1d1d1d1-d1d1-d1d1-d1d1-d1d1d1d1d1d1', 'e2e2e2e2-e2e2-e2e2-e2e2-e2e2e2e2e2e2', 10, 10, 6);
insert into purchase_history (store_id, product_id, supplier_name, quantity, cost_price) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'e2e2e2e2-e2e2-e2e2-e2e2-e2e2e2e2e2e2', 'P6 Supplier', 4, 8);

-- ---------- WHO IS A MASTER ADMIN ----------
select set_config('request.jwt.claims', '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}', true);
set local role authenticated;
select is(is_platform_admin(), false, 'a store owner is not a master admin');
select throws_ok($$select platform_overview(now() - interval '1 day', now())$$, 'P0001', 'Master admin only', 'a store owner cannot see platform reports');
select throws_ok($$select platform_store_report(now() - interval '1 day', now())$$, 'P0001', 'Master admin only', 'nor the store report');
select throws_ok($$select platform_voice_report(now() - interval '1 day', now())$$, 'P0001', 'Master admin only', 'nor the voice report');
select throws_ok($$select catalog_duplicates()$$, 'P0001', 'Master admin only', 'nor catalog duplicates');
select throws_ok($$select merge_products('e1e1e1e1-e1e1-e1e1-e1e1-e1e1e1e1e1e1', 'e2e2e2e2-e2e2-e2e2-e2e2-e2e2e2e2e2e2')$$, 'P0001', 'Master admin only', 'a store owner cannot merge products');
select throws_ok($$select delete_unused_product('e4e4e4e4-e4e4-e4e4-e4e4-e4e4e4e4e4e4')$$, 'P0001', 'Master admin only', 'nor delete products');
select throws_ok($$select platform_admin_list()$$, 'P0001', 'Master admin only', 'nor list the master admins');
select throws_ok($$select platform_resolve_refund(gen_random_uuid())$$, 'P0001', 'Master admin only', 'nor settle refunds across stores');
reset role;
select set_config('request.jwt.claims', '', true);
set local role anon;
select throws_ok($$select platform_overview(now(), now())$$, '42501', null, 'anonymous visitors cannot call platform reports');
select throws_ok($$select merge_products(gen_random_uuid(), gen_random_uuid())$$, '42501', null, 'anonymous visitors cannot merge products');
reset role;

-- ---------- CATALOG CLEAN-UP (master admin) ----------
select set_config('request.jwt.claims', '{"sub":"66666666-6666-6666-6666-666666666666","role":"authenticated"}', true);
set local role authenticated;
select is(is_platform_admin(), true, 'the master admin is recognised');
select ok((catalog_duplicates(0.7, 200)) @> '[{"a_name":"P6 Maggi Noodle","b_name":"P6 Maggi Noodles"}]'::jsonb
       or (catalog_duplicates(0.7, 200)) @> '[{"a_name":"P6 Maggi Noodles","b_name":"P6 Maggi Noodle"}]'::jsonb, 'similar names with the same unit are listed as duplicates');
select ok((catalog_duplicates(0.7, 200)) @> '[{"sold_together_in_one_store":true}]'::jsonb, 'and flagged when one store sells both');
select is((select count(*) from jsonb_array_elements(catalog_duplicates(0.99, 200)) e where e ->> 'a_name' like 'P6%')::int, 0, 'a strict threshold hides them');
select throws_ok($$select merge_products('e1e1e1e1-e1e1-e1e1-e1e1-e1e1e1e1e1e1', 'e1e1e1e1-e1e1-e1e1-e1e1-e1e1e1e1e1e1')$$, 'P0001', 'Choose two different products', 'a product cannot be merged into itself');
select throws_like($$select merge_products('e1e1e1e1-e1e1-e1e1-e1e1-e1e1e1e1e1e1', 'e3e3e3e3-e3e3-e3e3-e3e3-e3e3e3e3e3e3')$$, 'The two products have different units%', 'products with different units cannot be merged');
create temp table t_merge as select merge_products('e1e1e1e1-e1e1-e1e1-e1e1-e1e1e1e1e1e1', 'e2e2e2e2-e2e2-e2e2-e2e2-e2e2e2e2e2e2') as r;
grant all on t_merge to public;
select is((select (r ->> 'stores_combined')::int from t_merge), 1, 'one store sold both, so its stock is combined');
select is((select (r ->> 'stores_moved')::int from t_merge), 1, 'the other store simply moves to the kept product');
reset role;
select is((select count(*) from products where product_id = 'e2e2e2e2-e2e2-e2e2-e2e2-e2e2e2e2e2e2')::int, 0, 'the duplicate product is gone');
select is((select quantity from inventory where product_id = 'e1e1e1e1-e1e1-e1e1-e1e1-e1e1e1e1e1e1' and store_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'), 8::numeric, 'store A stock is added together (5 + 3)');
select is((select price from inventory where product_id = 'e1e1e1e1-e1e1-e1e1-e1e1-e1e1e1e1e1e1' and store_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'), 10::numeric, 'and keeps the kept product''s price');
select is((select quantity from inventory where product_id = 'e1e1e1e1-e1e1-e1e1-e1e1-e1e1e1e1e1e1' and store_id = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'), 7::numeric, 'store B now sells the kept product with its own stock and price');
select is((select price from inventory where product_id = 'e1e1e1e1-e1e1-e1e1-e1e1-e1e1e1e1e1e1' and store_id = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'), 12::numeric, 'store B keeps its own price');
select is((select barcode from products where product_id = 'e1e1e1e1-e1e1-e1e1-e1e1-e1e1e1e1e1e1'), '9666666666666', 'the barcode moves to the kept product');
select is((select quantity from cart_items where cart_id = 'c1c1c1c1-c1c1-c1c1-c1c1-c1c1c1c1c1c1' and product_id = 'e1e1e1e1-e1e1-e1e1-e1e1-e1e1e1e1e1e1'), 3::numeric, 'a cart that had both now has one line (2 + 1)');
select is((select count(*) from order_items where order_id = 'd1d1d1d1-d1d1-d1d1-d1d1-d1d1d1d1d1d1' and product_id = 'e1e1e1e1-e1e1-e1e1-e1e1-e1e1e1e1e1e1')::int, 1, 'old order lines follow the kept product');
select is((select count(*) from purchase_history where supplier_name = 'P6 Supplier' and product_id = 'e1e1e1e1-e1e1-e1e1-e1e1-e1e1e1e1e1e1')::int, 1, 'and so do purchase lines');

select set_config('request.jwt.claims', '{"sub":"66666666-6666-6666-6666-666666666666","role":"authenticated"}', true);
set local role authenticated;
select throws_like($$select delete_unused_product('e1e1e1e1-e1e1-e1e1-e1e1-e1e1e1e1e1e1')$$, 'This product is still in use%', 'a product in use cannot be deleted');
select is((delete_unused_product('e4e4e4e4-e4e4-e4e4-e4e4-e4e4e4e4e4e4') ->> 'deleted'), 'e4e4e4e4-e4e4-e4e4-e4e4-e4e4e4e4e4e4', 'an unused product can be deleted');
reset role;

-- ---------- STORE APPLICATIONS ----------
insert into store_applications (application_id, applicant_auth_id, applicant_email, store_name)
values ('a1a1a1a1-a1a1-a1a1-a1a1-a1a1a1a1a1a1', '77777777-7777-7777-7777-777777777777', 'p6-applicant@test.local', 'My New Mart');
select throws_ok($$insert into store_applications (applicant_auth_id, store_name) values ('77777777-7777-7777-7777-777777777777', 'Second try')$$, '23505', null, 'one waiting application per person');
select set_config('request.jwt.claims', '{"sub":"77777777-7777-7777-7777-777777777777","role":"authenticated"}', true);
set local role authenticated;
select is((select count(*) from store_applications)::int, 1, 'an applicant sees their own application');
select throws_ok($$insert into store_applications (applicant_auth_id, store_name, status) values ('77777777-7777-7777-7777-777777777777', 'Sneaky', 'approved')$$, '42501', null, 'an applicant cannot write applications directly');
reset role;
select set_config('request.jwt.claims', '{"sub":"44444444-4444-4444-4444-444444444444","role":"authenticated"}', true);
set local role authenticated;
select is((select count(*) from store_applications)::int, 0, 'other people cannot see it');
reset role;

-- ---------- BLOCKED CUSTOMERS ----------
update customers set blocked_at = now(), block_reason = 'abuse' where auth_user_id = '55555555-5555-5555-5555-555555555555';
select set_config('request.jwt.claims', '{"sub":"55555555-5555-5555-5555-555555555555","role":"authenticated"}', true);
set local role authenticated;
select throws_ok($$select cart_set_item('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'e1e1e1e1-e1e1-e1e1-e1e1-e1e1e1e1e1e1', 1)$$, 'P0001', 'Your account is blocked. Please contact PayMall support.', 'a blocked customer cannot fill a cart');
select throws_ok($$select create_order_from_cart('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa')$$, 'P0001', 'Your account is blocked. Please contact PayMall support.', 'or place an order');
reset role;
update customers set blocked_at = null where auth_user_id = '55555555-5555-5555-5555-555555555555';
select set_config('request.jwt.claims', '{"sub":"55555555-5555-5555-5555-555555555555","role":"authenticated"}', true);
set local role authenticated;
select is((cart_set_item('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'e1e1e1e1-e1e1-e1e1-e1e1-e1e1e1e1e1e1', 1) ->> 'total')::numeric, 10::numeric, 'after unblocking the customer can shop again');
reset role;

-- ---------- SETTINGS ----------
select is(order_hold_minutes(), 15, 'unpaid orders are held for 15 minutes by default');
update app_settings set value = '25' where key = 'order_hold_minutes';
select is(order_hold_minutes(), 25, 'and the master admin can change that');
select set_config('request.jwt.claims', '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}', true);
set local role authenticated;
select is((select count(*) from app_settings)::int, 0, 'store owners cannot read platform settings');
select is((select count(*) from pricing_rates where key = 'audio_in')::int, 1, 'but can read pricing rates');
reset role;

-- ---------- THERE IS ALWAYS A MASTER ADMIN ----------
-- a real database may already have other master admins: keep only the test admin so the checks below are about the last one
delete from platform_admins where auth_user_id <> '66666666-6666-6666-6666-666666666666';
insert into platform_admins (auth_user_id) values ('11111111-1111-1111-1111-111111111111');
select lives_ok($$delete from platform_admins where auth_user_id = '11111111-1111-1111-1111-111111111111'$$, 'one of two master admins can be removed');
select throws_ok($$delete from platform_admins$$, 'P0001', 'There must be at least one master admin', 'a bulk delete cannot remove the last master admin');
select throws_ok($$delete from platform_admins where auth_user_id = '66666666-6666-6666-6666-666666666666'$$, 'P0001', 'There must be at least one master admin', 'the last master admin cannot be removed');
select lives_ok($$delete from platform_admins where auth_user_id = '00000000-0000-0000-0000-00000000dead'$$, 'deleting nothing is harmless');

-- ---------- PLATFORM REPORTS ----------
insert into agent_sessions (session_id, store_id, model, input_mode, mic_seconds, playback_seconds, started_at)
values ('5e5e5e5e-5e5e-5e5e-5e5e-5e5e5e5e5e5e', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'm', 'auto', 120, 60, now());
insert into agent_metrics (session_id, store_id, kind, tool, ms_speech_to_toolcall, ms_tool_roundtrip, ms_tool_server, ms_total) values
  ('5e5e5e5e-5e5e-5e5e-5e5e-5e5e5e5e5e5e', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'tool', 'p6_tool', 1000, 200, 80, 1500),
  ('5e5e5e5e-5e5e-5e5e-5e5e-5e5e5e5e5e5e', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'tool', 'p6_tool', 2000, 400, 120, 2500);
insert into agent_metrics (session_id, store_id, kind, tok_audio_in) values ('5e5e5e5e-5e5e-5e5e-5e5e-5e5e5e5e5e5e', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'usage', 3000);
insert into transactions (transaction_id, order_id, gateway, amount, status, needs_refund)
values ('88888888-8888-8888-8888-888888888881', 'd1d1d1d1-d1d1-d1d1-d1d1-d1d1d1d1d1d1', 'mock', 100, 'success', true);

select set_config('request.jwt.claims', '{"sub":"66666666-6666-6666-6666-666666666666","role":"authenticated"}', true);
set local role authenticated;
select ok((platform_overview(now() - interval '1 hour', now() + interval '1 hour') ->> 'gmv')::numeric >= 100, 'the overview counts the paid order in GMV');
select ok((platform_overview(now() - interval '1 hour', now() + interval '1 hour') ->> 'orders')::int >= 1, 'and the order count');
select ok((platform_overview(now() - interval '1 hour', now() + interval '1 hour') ->> 'payments_needing_refund')::int >= 1, 'and the payments waiting for a refund');
select is((select e ->> 'revenue' from jsonb_array_elements(platform_store_report(now() - interval '1 hour', now() + interval '1 hour')) e where e ->> 'store_id' = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa')::numeric, 100::numeric, 'the store report shows store A revenue');
select is((select e ->> 'members' from jsonb_array_elements(platform_store_report(now() - interval '1 hour', now() + interval '1 hour')) e where e ->> 'store_id' = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa')::int, 1, 'and its team size');
select is((select e ->> 'voice_to_db_p50_ms' from jsonb_array_elements(platform_voice_report(now() - interval '1 hour', now() + interval '1 hour') -> 'latency') e where e ->> 'tool' = 'p6_tool')::numeric, 1800::numeric, 'voice-to-database median latency is the middle of 1200 and 2400');
select is((select e ->> 'calls' from jsonb_array_elements(platform_voice_report(now() - interval '1 hour', now() + interval '1 hour') -> 'latency') e where e ->> 'tool' = 'p6_tool')::int, 2, 'with the number of calls');
select is((select e ->> 'gemini_usd_from_tokens' from jsonb_array_elements(platform_voice_report(now() - interval '1 hour', now() + interval '1 hour') -> 'stores') e where e ->> 'store' = 'P6 Store A')::numeric, 0.009::numeric, 'the per-store cost from tokens (3000 audio tokens at $3 per million)');
select is((select e ->> 'mic_minutes' from jsonb_array_elements(platform_voice_report(now() - interval '1 hour', now() + interval '1 hour') -> 'stores') e where e ->> 'store' = 'P6 Store A')::numeric, 2.0::numeric, 'and the minutes of speech');
select ok((platform_admin_list()) @> '[{"email":"p6-admin@test.local"}]'::jsonb, 'the master admin list shows the admin');
select is((platform_resolve_refund('88888888-8888-8888-8888-888888888881', 'returned') ->> 'refunded')::boolean, true, 'a master admin settles a flagged payment in any store');
select throws_ok($$select platform_resolve_refund('88888888-8888-8888-8888-888888888881')$$, 'P0001', 'This payment does not need a refund', 'but only once');
reset role;

-- the action log accepts master admin entries
select lives_ok($$insert into audit_logs (actor_type, actor_id, action, entity) values ('platform_admin', '66666666-6666-6666-6666-666666666666', 'test action', 'stores')$$, 'master admin actions can be logged');

select * from finish();
rollback;

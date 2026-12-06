-- Catalog and stock tests. Run with:  supabase test db
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

-- fixtures
insert into auth.users (instance_id, id, aud, role, email) values
  ('00000000-0000-0000-0000-000000000000', '11111111-1111-1111-1111-111111111111', 'authenticated', 'authenticated', 'p3-owner-a@test.local'),
  ('00000000-0000-0000-0000-000000000000', '22222222-2222-2222-2222-222222222222', 'authenticated', 'authenticated', 'p3-staff-a@test.local'),
  ('00000000-0000-0000-0000-000000000000', '44444444-4444-4444-4444-444444444444', 'authenticated', 'authenticated', 'p3-cust@test.local');
insert into stores (store_id, name) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'P3 Store A'),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'P3 Store B');
insert into business_users (auth_user_id, store_id, role_id, email) values
  ('11111111-1111-1111-1111-111111111111', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', (select role_id from roles where name = 'owner'), 'p3-owner-a@test.local'),
  ('22222222-2222-2222-2222-222222222222', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', (select role_id from roles where name = 'staff'), 'p3-staff-a@test.local');
insert into products (product_id, name, unit, barcode) values
  ('eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee', 'Zzqx Noodles', 'pcs', '9111111111111'),
  ('ffffffff-ffff-ffff-ffff-ffffffffffff', 'Zzqx Only In B', 'pcs', null);
insert into inventory (product_id, store_id, quantity, low_stock_level, price, cost_price) values
  ('eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 5, 2, 10, 7),
  ('ffffffff-ffff-ffff-ffff-ffffffffffff', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 5, 2, 10, 7);

-- constraints
select throws_ok($$insert into products (name, unit) values ('Box thing', 'box')$$, '23514', null, 'an unknown unit is rejected');
select throws_ok($$insert into products (name, unit, barcode) values ('Another', 'pcs', '9111111111111')$$, '23505', null, 'the same barcode cannot be used twice');

-- search (as a store owner)
select set_config('request.jwt.claims', '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}', true);
set local role authenticated;
select ok((select count(*) from catalog_search('zzqx noodles') where product_id = 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee') = 1, 'catalog search finds a product by its name');
select ok((select count(*) from catalog_search('qx nood') where product_id = 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee') = 1, 'catalog search finds a part of a name');
select is((select count(*) from catalog_search('a')), 0::bigint, 'a one-letter search returns nothing');
reset role;

-- stock changes as staff of store A
select set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated"}', true);
set local role authenticated;
select is((change_stock('eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee', 'add', 3) ->> 'new')::numeric, 8::numeric, 'staff can add stock');
select is((change_stock('eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee', 'set', 20) ->> 'old')::numeric, 8::numeric, 'set reports the old quantity');
select is((select quantity from inventory where product_id = 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee' and store_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'), 20::numeric, 'the new quantity is saved');
select throws_ok($$select change_stock('eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee', 'add', -100)$$, 'P0001', 'Stock cannot go below zero', 'stock cannot go below zero');
select throws_ok($$select change_stock('ffffffff-ffff-ffff-ffff-ffffffffffff', 'add', 1)$$, 'P0001', 'Product is not stocked in this store', 'another store''s product cannot be changed');
select throws_ok($$select change_stock('eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee', 'multiply', 2)$$, 'P0001', 'mode must be set or add', 'an unknown mode is refused');
reset role;

-- a customer cannot change stock
select set_config('request.jwt.claims', '{"sub":"44444444-4444-4444-4444-444444444444","role":"authenticated"}', true);
set local role authenticated;
select throws_ok($$select change_stock('eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee', 'add', 1)$$, 'P0001', 'No active store for this login', 'a customer cannot change stock');
reset role;

-- not logged in
select set_config('request.jwt.claims', '', true);
set local role anon;
select throws_ok($$select change_stock('eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee', 'add', 1)$$, '42501', null, 'anonymous visitors cannot call change_stock');
select throws_ok($$select * from catalog_search('zzqx')$$, '42501', null, 'anonymous visitors cannot search the catalog');
reset role;

-- suspended store
update stores set status = 'suspended' where store_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
select set_config('request.jwt.claims', '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}', true);
set local role authenticated;
select throws_ok($$select change_stock('eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee', 'add', 1)$$, 'P0001', 'No active store for this login', 'a suspended store cannot change stock');
reset role;

select * from finish();
rollback;

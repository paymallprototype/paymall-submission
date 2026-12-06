-- Security tests for Phase 2. Run with:  supabase test db
-- Everything happens inside one transaction that is rolled back, so no data is left behind.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

-- helper: how many rows a statement touched, run with the CURRENT role so row level security applies
create function public.test_rows_affected(q text) returns int language plpgsql as $$
declare n int;
begin execute q; get diagnostics n = row_count; return n; end $$;

-- ---------- fixtures (as the database owner) ----------
-- logins: owner A, staff A, owner B, customer 1, customer 2, master admin
insert into auth.users (instance_id, id, aud, role, email) values
  ('00000000-0000-0000-0000-000000000000', '11111111-1111-1111-1111-111111111111', 'authenticated', 'authenticated', 'owner-a@test.local'),
  ('00000000-0000-0000-0000-000000000000', '22222222-2222-2222-2222-222222222222', 'authenticated', 'authenticated', 'staff-a@test.local'),
  ('00000000-0000-0000-0000-000000000000', '33333333-3333-3333-3333-333333333333', 'authenticated', 'authenticated', 'owner-b@test.local'),
  ('00000000-0000-0000-0000-000000000000', '44444444-4444-4444-4444-444444444444', 'authenticated', 'authenticated', 'cust1@test.local'),
  ('00000000-0000-0000-0000-000000000000', '55555555-5555-5555-5555-555555555555', 'authenticated', 'authenticated', 'cust2@test.local'),
  ('00000000-0000-0000-0000-000000000000', '66666666-6666-6666-6666-666666666666', 'authenticated', 'authenticated', 'admin@test.local');

insert into stores (store_id, name) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Test Store A'),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'Test Store B');

insert into business_users (auth_user_id, store_id, role_id, email) values
  ('11111111-1111-1111-1111-111111111111', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', (select role_id from roles where name = 'owner'), 'owner-a@test.local'),
  ('22222222-2222-2222-2222-222222222222', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', (select role_id from roles where name = 'staff'), 'staff-a@test.local'),
  ('33333333-3333-3333-3333-333333333333', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', (select role_id from roles where name = 'owner'), 'owner-b@test.local');

insert into platform_admins (auth_user_id) values ('66666666-6666-6666-6666-666666666666');

insert into products (product_id, name, unit) values ('eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee', 'Test Product', 'pcs');
insert into inventory (product_id, store_id, quantity, low_stock_level, price, cost_price) values
  ('eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 5, 2, 10, 7),
  ('eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 6, 2, 11, 8);

insert into carts (cart_id, customer_id, store_id) values
  ('c1c1c1c1-c1c1-c1c1-c1c1-c1c1c1c1c1c1', (select customer_id from customers where auth_user_id = '44444444-4444-4444-4444-444444444444'), 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'),
  ('c2c2c2c2-c2c2-c2c2-c2c2-c2c2c2c2c2c2', (select customer_id from customers where auth_user_id = '55555555-5555-5555-5555-555555555555'), 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa');

-- ---------- CUSTOMER 1 ----------
select set_config('request.jwt.claims', '{"sub":"44444444-4444-4444-4444-444444444444","role":"authenticated"}', true);
set local role authenticated;

select is((select count(*) from carts where store_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa')::int, 1, 'customer sees only their own cart');
select throws_ok($$insert into cart_items (cart_id, product_id, quantity, unit_price) values ('c2c2c2c2-c2c2-c2c2-c2c2-c2c2c2c2c2c2', 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee', 1, 10)$$,
  '42501', null, 'customer cannot add items to another customer''s cart');
select is((select count(*) from inventory)::int, 0, 'customer cannot read inventory (cost price is hidden)');
select ok((select count(*) from store_products where store_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa') > 0, 'customer can browse store_products');
select hasnt_column('public', 'store_products', 'cost_price', 'store_products has no cost_price column');
select is(test_rows_affected($q$update products set name = 'hacked'$q$), 0, 'customer cannot edit the catalog');
select is(test_rows_affected($q$delete from carts$q$), 0, 'customer cannot delete carts');
select is((select count(*) from platform_admins)::int, 0, 'customer cannot read platform_admins');
select is((select count(*) from business_users where store_id in ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'))::int, 0, 'customer cannot read business users');
select is(is_platform_admin(), false, 'customer is not a platform admin');
select throws_ok($$select auth_user_id_by_email('owner-a@test.local')$$, '42501', null, 'customer cannot look up logins by email');
reset role;

-- ---------- OWNER A ----------
select set_config('request.jwt.claims', '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}', true);
set local role authenticated;

select is((select count(*) from inventory where store_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa')::int, 1, 'owner A sees store A inventory');
select is((select count(*) from inventory where store_id = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb')::int, 0, 'owner A cannot see store B inventory');
select is(test_rows_affected($q$update inventory set price = 12 where store_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'$q$), 1, 'owner A can change store A price');
select is(test_rows_affected($q$update inventory set price = 99 where store_id = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'$q$), 0, 'owner A cannot change store B price');
select is((select count(*) from business_users where store_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa')::int, 2, 'owner A sees the team of store A');
select is((select count(*) from business_users where store_id = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb')::int, 0, 'owner A cannot see the team of store B');
select is(is_platform_admin(), false, 'owner is not a platform admin');
select is((select count(*) from platform_admins)::int, 0, 'owner cannot read platform_admins');
select throws_ok($$select auth_user_id_by_email('cust1@test.local')$$, '42501', null, 'owner cannot look up logins by email');
reset role;

-- ---------- STAFF A ----------
select set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated"}', true);
set local role authenticated;

select is(test_rows_affected($q$update inventory set quantity = 9 where store_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'$q$), 1, 'staff can update stock');
select is(test_rows_affected($q$delete from inventory where store_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'$q$), 0, 'staff cannot delete inventory');
select throws_ok($$insert into business_users (auth_user_id, store_id, role_id) values ('44444444-4444-4444-4444-444444444444', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', (select role_id from roles where name = 'staff'))$$,
  '42501', null, 'staff cannot add team members');
select is(test_rows_affected($q$update stores set name = 'renamed' where store_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'$q$), 0, 'staff cannot edit the store');
reset role;

-- ---------- MASTER ADMIN ----------
select set_config('request.jwt.claims', '{"sub":"66666666-6666-6666-6666-666666666666","role":"authenticated"}', true);
set local role authenticated;
select is(is_platform_admin(), true, 'master admin is recognised');
reset role;

-- ---------- NOT LOGGED IN ----------
select set_config('request.jwt.claims', '', true);
set local role anon;
select is((select count(*) from stores)::int, 0, 'anonymous visitors see no stores');
select is((select count(*) from products)::int, 0, 'anonymous visitors see no products');
select throws_ok($$select * from store_products$$, '42501', null, 'anonymous visitors cannot read store_products');
reset role;

-- ---------- SUSPENDED STORE ----------
update stores set status = 'suspended' where store_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';

select set_config('request.jwt.claims', '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}', true);
set local role authenticated;
select is(current_store_id(), null, 'owner of a suspended store has no store');
select is(has_permission('inventory', 'view'), false, 'owner of a suspended store has no permissions');
select is((select count(*) from inventory where store_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa')::int, 0, 'suspended store inventory is hidden from its owner');
reset role;

select set_config('request.jwt.claims', '{"sub":"44444444-4444-4444-4444-444444444444","role":"authenticated"}', true);
set local role authenticated;
select is((select count(*) from store_products where store_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa')::int, 0, 'customers cannot see products of a suspended store');
select is((select count(*) from stores where store_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa')::int, 0, 'customers cannot see a suspended store');
reset role;

update stores set status = 'active' where store_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';

-- ---------- OWNER RULES ----------
select throws_ok($$delete from business_users where store_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' and auth_user_id = '11111111-1111-1111-1111-111111111111'$$,
  'P0001', 'A store must keep at least one owner', 'the last owner cannot be removed');
select throws_ok($$update business_users set role_id = (select role_id from roles where name = 'staff') where auth_user_id = '11111111-1111-1111-1111-111111111111'$$,
  'P0001', 'A store must keep at least one owner', 'the last owner cannot be demoted');
select throws_ok($$update business_users set role_id = (select role_id from roles where name = 'customer') where auth_user_id = '22222222-2222-2222-2222-222222222222'$$,
  'P0001', 'A business user cannot have the customer role', 'a business user cannot get the customer role');

-- ---------- INVITES ----------
insert into store_invites (store_id, email, role_id)
values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'new-staff@test.local', (select role_id from roles where name = 'staff'));
insert into auth.users (instance_id, id, aud, role, email) values
  ('00000000-0000-0000-0000-000000000000', '77777777-7777-7777-7777-777777777777', 'authenticated', 'authenticated', 'New-Staff@test.local'),
  ('00000000-0000-0000-0000-000000000000', '88888888-8888-8888-8888-888888888888', 'authenticated', 'authenticated', 'shopper@test.local');
select is((select count(*) from business_users where auth_user_id = '77777777-7777-7777-7777-777777777777' and store_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa')::int, 1, 'an invited email becomes staff of that store');
select is((select count(*) from customers where auth_user_id = '77777777-7777-7777-7777-777777777777')::int, 0, 'an invited staff member is not created as a customer');
select ok((select accepted_at from store_invites where lower(email) = 'new-staff@test.local') is not null, 'the invite is marked as accepted');
select is((select count(*) from customers where auth_user_id = '88888888-8888-8888-8888-888888888888')::int, 1, 'a normal sign-up becomes a customer');

-- ---------- BACKEND LOOKUP ----------
set local role service_role;
select is(auth_user_id_by_email('OWNER-A@test.local'), '11111111-1111-1111-1111-111111111111'::uuid, 'the backend can look up a login by email');
reset role;

-- ---------- DELETING A WHOLE STORE IS ALLOWED ----------
select lives_ok($$delete from stores where store_id = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'$$, 'a whole store can be deleted even though it had an owner');

select * from finish();
rollback;

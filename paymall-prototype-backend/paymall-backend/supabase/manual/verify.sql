-- Run each block in Studio > SQL Editor. Expected results are in the comments.

-- 1. Tables in the public schema (expect 24 rows: the 17 core tables plus pricing_rates, agent_sessions, agent_metrics, platform_admins, store_invites, store_applications, app_settings)
select table_name from information_schema.tables
where table_schema = 'public' and table_type = 'BASE TABLE' order by 1;

-- 2. Row level security on every table (expect rls_on = true for ALL rows)
select relname as table_name, relrowsecurity as rls_on
from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' order by 1;

-- 3. Number of security policies (expect 42)
select count(*) as policies from pg_policies where schemaname = 'public';

-- 4. Seed data: 7 products in the shared catalog, 9 inventory rows across 2 stores
select (select count(*) from products) as products,
       (select count(*) from inventory) as inventory_rows,
       (select count(*) from stores) as stores,
       (select count(*) from roles) as roles;

-- 5. One product sold by two stores at different prices (expect 2 rows for Pepsi)
select p.name, s.name as store, i.price, i.quantity
from inventory i join products p using (product_id) join stores s using (store_id)
where p.name in ('Pepsi', 'Sugar') order by p.name, s.name;

-- 6. Customer-safe view has NO cost_price column (expect: price, in_stock; no cost)
select * from store_products limit 3;

-- 7. Reports exist and run (expect: latency report shows one 'ALL TOOLS' row with 0 calls; daily costs show 0 rows; no error)
select * from agent_latency_report;
select * from store_unit_costs_daily;

-- 8. Phase 2: master admins and invites (expect 0 and 0 until you use them) and store status (expect 'active')
select (select count(*) from platform_admins) as master_admins, (select count(*) from store_invites) as invites;
select name, status from stores order by name;

-- 9. Phase 3 functions exist (expect 2 rows: catalog_search, change_stock)
select proname from pg_proc where pronamespace = 'public'::regnamespace and proname in ('catalog_search', 'change_stock') order by 1;

-- 10. Allowed units are enforced (expect an error mentioning products_unit_check; nothing is saved)
-- insert into products (name, unit) values ('Test', 'box');

-- 11. Phase 4 functions exist (expect 10 rows)
select proname from pg_proc where pronamespace = 'public'::regnamespace
and proname in ('cart_get','cart_set_item','cart_clear','create_order_from_cart','cancel_order','expire_pending_orders',
                'mark_order_paid','mark_payment_failed','record_counter_payment','complete_order') order by 1;

-- 12. Orders that are waiting for payment, with the stock they hold (expect 0 rows on a fresh database)
select order_number, status, total_amount, expires_at from orders where status = 'pending' order by created_at;

-- 13. Payments that need a refund (money taken but the order could not be fulfilled). Expect 0 rows normally.
select t.transaction_id, t.order_id, t.amount, t.note from transactions t where t.needs_refund;

-- 14. Phase 5 functions exist (expect 12 rows)
select proname from pg_proc where pronamespace = 'public'::regnamespace
and proname in ('record_purchase','void_purchase','refund_order','resolve_refund','report_summary','report_daily','report_top_products',
                'report_stock','report_purchases','store_dues','customer_bill','create_order_for_customer') order by 1;

-- 15. New permissions: reports and refunds are owner only (expect 2 rows, both for the owner role)
select r.name as role, p.resource, p.action
from role_permissions rp join roles r on r.role_id = rp.role_id join permissions p on p.permission_id = rp.permission_id
where (p.resource, p.action) in (('reports','view'), ('refunds','create')) order by 1, 2;

-- 16. Wholesaler bills, newest first (expect 0 rows until you record one)
select purchased_at, supplier_name, count(*) as items, round(sum(quantity * cost_price), 2) as total
from purchase_history where voided_at is null group by bill_id, purchased_at, supplier_name order by purchased_at desc limit 10;

-- 17. Phase 6 functions exist (expect 8 rows)
select proname from pg_proc where pronamespace = 'public'::regnamespace
and proname in ('platform_admin_list','catalog_duplicates','merge_products','delete_unused_product','platform_overview',
                'platform_store_report','platform_voice_report','platform_resolve_refund') order by 1;

-- 18. Settings and applications (expect order_hold_minutes = 15 unless you changed it, and 0 waiting applications at first)
select key, value from app_settings;
select status, count(*) from store_applications group by status;

-- 19. Master admins (expect at least 1: you)
select u.email from platform_admins pa join auth.users u on u.id = pa.auth_user_id;

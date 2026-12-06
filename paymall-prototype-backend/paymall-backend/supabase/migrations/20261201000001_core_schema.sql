-- PayMall schema for Supabase (run once in SQL Editor)

-- 1. ACCESS TABLES
create table roles (
  role_id bigint generated always as identity primary key,
  name text not null unique
);

create table permissions (
  permission_id bigint generated always as identity primary key,
  resource text not null,
  action text not null check (action in ('view','create','update','delete')),
  unique (resource, action)
);

create table role_permissions (
  role_id bigint not null references roles(role_id) on delete cascade,
  permission_id bigint not null references permissions(permission_id) on delete cascade,
  primary key (role_id, permission_id)
);

-- 2. PEOPLE AND STORES
create table stores (
  store_id uuid primary key default gen_random_uuid(),
  name text not null,
  address text,
  phone text,
  image_url text,
  created_at timestamptz not null default now()
);

create table business_users (
  business_user_id uuid primary key default gen_random_uuid(),
  auth_user_id uuid unique references auth.users(id) on delete set null,
  store_id uuid not null references stores(store_id) on delete cascade,
  role_id bigint not null references roles(role_id),
  name text,
  phone text,
  email text,
  voice_pin_hash text,
  image_url text,
  created_at timestamptz not null default now()
);

create table customers (
  customer_id uuid primary key default gen_random_uuid(),
  auth_user_id uuid unique references auth.users(id) on delete set null,
  name text,
  phone text,
  email text,
  image_url text,
  created_at timestamptz not null default now()
);

create table auth_accounts (
  auth_id uuid primary key default gen_random_uuid(),
  provider text not null default 'google',
  provider_uid text,
  email text,
  business_user_id uuid references business_users(business_user_id) on delete cascade,
  customer_id uuid references customers(customer_id) on delete cascade,
  created_at timestamptz not null default now(),
  check (num_nonnulls(business_user_id, customer_id) = 1)
);

-- 3. CATALOG AND STOCK
-- shared catalog: ONE row per product for all stores (price and cost live in inventory)
create table products (
  product_id uuid primary key default gen_random_uuid(),
  name text not null,
  barcode text,
  category text,
  unit text not null default 'pcs',
  image_url text,
  created_at timestamptz not null default now()
);
create unique index products_barcode_uniq on products (barcode) where barcode is not null;

create table inventory (
  inventory_id uuid primary key default gen_random_uuid(),
  product_id uuid not null references products(product_id) on delete cascade,
  store_id uuid not null references stores(store_id) on delete cascade,
  quantity numeric(12,2) not null default 0,
  low_stock_level numeric(12,2) not null default 5,
  price numeric(12,2) not null check (price >= 0),          -- this store's selling price
  cost_price numeric(12,2) check (cost_price >= 0),          -- this store's buying cost
  updated_at timestamptz not null default now(),
  unique (product_id, store_id)
);

create table purchase_history (
  purchase_id uuid primary key default gen_random_uuid(),
  store_id uuid not null references stores(store_id) on delete cascade,
  product_id uuid not null references products(product_id) on delete cascade,
  supplier_name text,
  quantity numeric(12,2) not null,
  cost_price numeric(12,2) not null,
  purchased_at timestamptz not null default now(),
  bill_image_url text
);

create table business_orders (
  b_order_id uuid primary key default gen_random_uuid(),
  store_id uuid not null references stores(store_id) on delete cascade,
  business_user_id uuid references business_users(business_user_id) on delete set null,
  product_id uuid not null references products(product_id) on delete cascade,
  quantity numeric(12,2) not null,
  status text not null default 'pending' check (status in ('pending','confirmed','received','cancelled')),
  created_at timestamptz not null default now()
);

-- 4. SHOPPING AND PAYMENTS
create table carts (
  cart_id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references customers(customer_id) on delete cascade,
  store_id uuid not null references stores(store_id) on delete cascade,
  status text not null default 'open' check (status in ('open','ordered')),
  created_at timestamptz not null default now()
);

create table cart_items (
  cart_item_id uuid primary key default gen_random_uuid(),
  cart_id uuid not null references carts(cart_id) on delete cascade,
  product_id uuid not null references products(product_id),
  quantity numeric(12,2) not null check (quantity > 0),
  unit_price numeric(12,2) not null,
  unique (cart_id, product_id)
);

create table orders (
  order_id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references customers(customer_id),
  store_id uuid not null references stores(store_id),
  cart_id uuid references carts(cart_id),
  total_amount numeric(12,2) not null,
  fulfilment_type text not null default 'in_store' check (fulfilment_type in ('in_store','pickup')),
  status text not null default 'pending' check (status in ('pending','paid','completed','cancelled')),
  created_at timestamptz not null default now()
);

create table order_items (
  order_item_id uuid primary key default gen_random_uuid(),
  order_id uuid not null references orders(order_id) on delete cascade,
  product_id uuid not null references products(product_id),
  quantity numeric(12,2) not null,
  unit_price numeric(12,2) not null,
  cost_price numeric(12,2)
);

create table transactions (
  transaction_id uuid primary key default gen_random_uuid(),
  order_id uuid not null references orders(order_id),
  gateway text not null default 'mock',
  gateway_payment_id text,
  method text,
  amount numeric(12,2) not null,
  currency text not null default 'INR',
  status text not null default 'initiated' check (status in ('initiated','success','failed','refunded')),
  paid_at timestamptz,
  created_at timestamptz not null default now()
);

-- 5. SYSTEM
create table audit_logs (
  log_id uuid primary key default gen_random_uuid(),
  store_id uuid references stores(store_id) on delete cascade,
  actor_type text not null check (actor_type in ('business_user','customer','agent')),
  actor_id uuid,
  action text not null,
  entity text,
  entity_id uuid,
  created_at timestamptz not null default now()
);

-- 6. INDEXES ON JOIN COLUMNS
create index on business_users (store_id);
create index on inventory (store_id);
create index on purchase_history (store_id, product_id);
create index on business_orders (store_id);
create index on carts (customer_id);
create index on cart_items (cart_id);
create index on orders (customer_id);
create index on orders (store_id);
create index on order_items (order_id);
create index on transactions (order_id);
create index on audit_logs (store_id, created_at desc);

-- 7. SEED ROLES AND PERMISSIONS
insert into roles (name) values ('owner'), ('staff'), ('customer');

insert into permissions (resource, action)
select r, a
from unnest(array['stores','products','inventory','purchase_history','business_orders',
                  'orders','carts','customers','business_users']) as r
cross join unnest(array['view','create','update','delete']) as a;

-- owner: everything
insert into role_permissions
select (select role_id from roles where name = 'owner'), permission_id from permissions;

-- staff: view/create/update on daily-work tables, view store; no delete
insert into role_permissions
select (select role_id from roles where name = 'staff'), permission_id
from permissions
where (resource in ('products','inventory','purchase_history','business_orders','orders')
       and action in ('view','create','update'))
   or (resource in ('stores','carts') and action = 'view');

-- customer: view products, build carts, create orders; no delete
insert into role_permissions
select (select role_id from roles where name = 'customer'), permission_id
from permissions
where (resource = 'products' and action = 'view')
   or (resource = 'carts' and action in ('view','create','update'))
   or (resource = 'orders' and action in ('view','create'));

-- 8. HELPER FUNCTIONS (used by security rules)
create function current_store_id() returns uuid
language sql stable security definer set search_path = public as $$
  select store_id from business_users where auth_user_id = auth.uid() limit 1
$$;

create function current_customer_id() returns uuid
language sql stable security definer set search_path = public as $$
  select customer_id from customers where auth_user_id = auth.uid() limit 1
$$;

create function has_permission(p_resource text, p_action text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1
    from business_users bu
    join role_permissions rp on rp.role_id = bu.role_id
    join permissions p on p.permission_id = rp.permission_id
    where bu.auth_user_id = auth.uid()
      and p.resource = p_resource and p.action = p_action
  )
$$;

-- 9. AUTO-CREATE A CUSTOMER ROW ON EVERY NEW GOOGLE SIGN-IN
create function handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into customers (auth_user_id, name, email, image_url)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'name'),
    new.email,
    new.raw_user_meta_data->>'avatar_url'
  )
  on conflict (auth_user_id) do nothing;
  return new;
end $$;

create trigger on_auth_user_created
after insert on auth.users
for each row execute function handle_new_user();

-- 10. ROW LEVEL SECURITY
do $$
declare t text;
begin
  foreach t in array array['roles','permissions','role_permissions','stores','business_users',
    'customers','auth_accounts','products','inventory','purchase_history','business_orders',
    'carts','cart_items','orders','order_items','transactions','audit_logs']
  loop
    execute format('alter table %I enable row level security', t);
  end loop;
end $$;

-- reference data readable by any signed-in user
create policy roles_read on roles for select to authenticated using (true);
create policy permissions_read on permissions for select to authenticated using (true);
create policy role_permissions_read on role_permissions for select to authenticated using (true);

-- stores: anyone signed in can view; only permitted business users of that store can edit
create policy stores_read on stores for select to authenticated using (true);
create policy stores_update on stores for update to authenticated
  using (store_id = current_store_id() and has_permission('stores','update'));

-- business users: see yourself and your store's team; owner manages team
create policy bu_read on business_users for select to authenticated
  using (auth_user_id = auth.uid() or store_id = current_store_id());
create policy bu_insert on business_users for insert to authenticated
  with check (store_id = current_store_id() and has_permission('business_users','create'));
create policy bu_update on business_users for update to authenticated
  using (store_id = current_store_id() and has_permission('business_users','update'));
create policy bu_delete on business_users for delete to authenticated
  using (store_id = current_store_id() and has_permission('business_users','delete'));

-- customers: own row only; no delete
create policy customers_read on customers for select to authenticated
  using (auth_user_id = auth.uid());
create policy customers_insert on customers for insert to authenticated
  with check (auth_user_id = auth.uid());
create policy customers_update on customers for update to authenticated
  using (auth_user_id = auth.uid());

-- auth_accounts: written by backend only; users read their own
create policy auth_accounts_read on auth_accounts for select to authenticated
  using (customer_id = current_customer_id()
         or business_user_id in (select business_user_id from business_users where auth_user_id = auth.uid()));

-- products (shared catalog): everyone signed in can read; create/edit/delete only through your backend (service_role)
create policy products_read on products for select to authenticated using (true);

-- store-scoped tables: business users with the right permission
do $$
declare t text;
begin
  foreach t in array array['inventory','purchase_history','business_orders']
  loop
    if t <> 'products' then
      execute format('create policy %I on %I for select to authenticated using (store_id = current_store_id() and has_permission(%L,%L))',
        t||'_store_read', t, t, 'view');
    end if;
    execute format('create policy %I on %I for insert to authenticated with check (store_id = current_store_id() and has_permission(%L,%L))',
      t||'_store_insert', t, t, 'create');
    execute format('create policy %I on %I for update to authenticated using (store_id = current_store_id() and has_permission(%L,%L))',
      t||'_store_update', t, t, 'update');
    execute format('create policy %I on %I for delete to authenticated using (store_id = current_store_id() and has_permission(%L,%L))',
      t||'_store_delete', t, t, 'delete');
  end loop;
end $$;

-- carts: customer owns theirs; business users can view their store's carts; customers cannot delete
create policy carts_customer_read on carts for select to authenticated
  using (customer_id = current_customer_id());
create policy carts_customer_insert on carts for insert to authenticated
  with check (customer_id = current_customer_id());
create policy carts_customer_update on carts for update to authenticated
  using (customer_id = current_customer_id());
create policy carts_store_read on carts for select to authenticated
  using (store_id = current_store_id() and has_permission('carts','view'));

create policy cart_items_customer_read on cart_items for select to authenticated
  using (cart_id in (select cart_id from carts where customer_id = current_customer_id()));
create policy cart_items_customer_insert on cart_items for insert to authenticated
  with check (cart_id in (select cart_id from carts where customer_id = current_customer_id()));
create policy cart_items_customer_update on cart_items for update to authenticated
  using (cart_id in (select cart_id from carts where customer_id = current_customer_id()));

-- orders
create policy orders_customer_read on orders for select to authenticated
  using (customer_id = current_customer_id());
create policy orders_customer_insert on orders for insert to authenticated
  with check (customer_id = current_customer_id());
create policy orders_store_read on orders for select to authenticated
  using (store_id = current_store_id() and has_permission('orders','view'));
create policy orders_store_update on orders for update to authenticated
  using (store_id = current_store_id() and has_permission('orders','update'));

create policy order_items_read on order_items for select to authenticated
  using (order_id in (select order_id from orders
        where customer_id = current_customer_id()
           or (store_id = current_store_id() and has_permission('orders','view'))));
create policy order_items_customer_insert on order_items for insert to authenticated
  with check (order_id in (select order_id from orders where customer_id = current_customer_id()));

-- transactions: readable by the buyer and the store; written only by your backend (service_role)
create policy transactions_read on transactions for select to authenticated
  using (order_id in (select order_id from orders
        where customer_id = current_customer_id()
           or (store_id = current_store_id() and has_permission('orders','view'))));

-- audit logs: store team can read; written only by your backend (service_role)
create policy audit_logs_read on audit_logs for select to authenticated
  using (store_id = current_store_id());

-- customer-safe view: price and availability per store, WITHOUT cost_price
create view store_products as
select i.store_id, p.product_id, p.name, p.barcode, p.category, p.unit, p.image_url,
       i.price, (i.quantity > 0) as in_stock
from inventory i
join products p on p.product_id = i.product_id;
revoke all on store_products from anon;
grant select on store_products to authenticated;

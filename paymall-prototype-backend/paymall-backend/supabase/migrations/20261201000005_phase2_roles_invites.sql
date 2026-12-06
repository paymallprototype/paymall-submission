-- Phase 2: master admin, store status, staff invites, safer roles

-- 1. MASTER ADMINS (platform level). RLS is on and there are NO policies on purpose:
--    only the backend (service role) and SQL can read or write this table.
create table platform_admins (
  auth_user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table platform_admins enable row level security;

create function is_platform_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from platform_admins where auth_user_id = auth.uid())
$$;

-- 2. STORE STATUS: a suspended store loses business access and disappears for customers
alter table stores add column if not exists status text not null default 'active'
  check (status in ('active', 'suspended'));

create or replace function current_store_id() returns uuid
language sql stable security definer set search_path = public as $$
  select bu.store_id
  from business_users bu
  join stores s on s.store_id = bu.store_id
  where bu.auth_user_id = auth.uid() and s.status = 'active'
  limit 1
$$;

create or replace function has_permission(p_resource text, p_action text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1
    from business_users bu
    join stores s on s.store_id = bu.store_id and s.status = 'active'
    join role_permissions rp on rp.role_id = bu.role_id
    join permissions p on p.permission_id = rp.permission_id
    where bu.auth_user_id = auth.uid()
      and p.resource = p_resource and p.action = p_action
  )
$$;

drop policy if exists stores_read on stores;
create policy stores_read on stores for select to authenticated using (status = 'active');

create or replace view store_products as
select i.store_id, p.product_id, p.name, p.barcode, p.category, p.unit, p.image_url,
       i.price, (i.quantity > 0) as in_stock
from inventory i
join products p on p.product_id = i.product_id
join stores s on s.store_id = i.store_id
where s.status = 'active';

-- 3. STAFF INVITES
create table store_invites (
  invite_id uuid primary key default gen_random_uuid(),
  store_id uuid not null references stores(store_id) on delete cascade,
  email text not null,
  role_id bigint not null references roles(role_id),
  invited_by uuid references business_users(business_user_id) on delete set null, -- null when invited by a master admin
  created_at timestamptz not null default now(),
  accepted_at timestamptz                                                         -- set when the login account is created and linked
);
create unique index store_invites_pending_email on store_invites (store_id, lower(email)) where accepted_at is null;
alter table store_invites enable row level security;
create policy invites_read on store_invites for select to authenticated
  using (store_id = current_store_id() and has_permission('business_users', 'view'));
-- invites are created by the backend (service role) only

-- A new login becomes a business user when an invite exists for its email, otherwise a customer
create or replace function handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  inv record;
  v_name text := coalesce(new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'name');
begin
  select * into inv from store_invites
  where lower(email) = lower(new.email) and accepted_at is null
  order by created_at desc limit 1;

  if found then
    insert into business_users (auth_user_id, store_id, role_id, name, email)
    values (new.id, inv.store_id, inv.role_id, coalesce(v_name, split_part(new.email, '@', 1)), new.email)
    on conflict (auth_user_id) do nothing;
    update store_invites set accepted_at = now() where invite_id = inv.invite_id;
  else
    insert into customers (auth_user_id, name, email, image_url)
    values (new.id, v_name, new.email, new.raw_user_meta_data->>'avatar_url')
    on conflict (auth_user_id) do nothing;
  end if;
  return new;
end $$;

-- 4. SAFER ROLES: a store always keeps an owner, and business users are never given the customer role
create or replace function guard_business_users() returns trigger
language plpgsql as $$
declare
  v_owner bigint := (select role_id from roles where name = 'owner');
  v_cust  bigint := (select role_id from roles where name = 'customer');
begin
  if tg_op in ('INSERT', 'UPDATE') and new.role_id = v_cust then
    raise exception 'A business user cannot have the customer role';
  end if;
  if tg_op = 'DELETE' or (tg_op = 'UPDATE' and (new.role_id <> old.role_id or new.store_id <> old.store_id)) then
    if old.role_id = v_owner
       and exists (select 1 from stores where store_id = old.store_id)  -- a deleted store may lose everyone
       and not exists (select 1 from business_users
                       where store_id = old.store_id and role_id = v_owner
                         and business_user_id <> old.business_user_id) then
      raise exception 'A store must keep at least one owner';
    end if;
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;

create trigger guard_business_users
before insert or update or delete on business_users
for each row execute function guard_business_users();

-- 5. LOOK UP A LOGIN BY EMAIL (backend only)
create function auth_user_id_by_email(p_email text) returns uuid
language sql stable security definer set search_path = public, auth as $$
  select id from auth.users where lower(email) = lower(p_email) limit 1
$$;
revoke all on function auth_user_id_by_email(text) from public, anon, authenticated;
grant execute on function auth_user_id_by_email(text) to service_role;

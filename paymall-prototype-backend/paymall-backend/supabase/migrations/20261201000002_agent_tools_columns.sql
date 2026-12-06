-- Columns and search index used by the agent tools
create extension if not exists pg_trgm with schema extensions;
alter table products add column if not exists unit text not null default 'pcs';
alter table orders add column if not exists pickup_at timestamptz;   -- for "orders for tomorrow"
create index if not exists products_name_trgm on products using gin (name extensions.gin_trgm_ops);

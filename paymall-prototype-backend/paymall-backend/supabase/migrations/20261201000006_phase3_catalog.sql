-- Phase 3: catalog and inventory

-- 1. Allowed units (the agent's bill calculator understands exactly these)
alter table products add constraint products_unit_check check (unit in ('pcs', 'kg', 'g', 'ltr', 'ml'));

-- 2. Fuzzy search of the SHARED catalog: finds similar names so the same product is not created twice
create or replace function catalog_search(p_q text, p_limit int default 20)
returns table (product_id uuid, name text, barcode text, category text, unit text, image_url text, score real)
language sql stable set search_path = public, extensions as $$
  with q as (
    select '%' || replace(replace(replace(trim(p_q), E'\\', E'\\\\'), '%', E'\\%'), '_', E'\\_') || '%' as pat
  )
  select p.product_id, p.name, p.barcode, p.category, p.unit, p.image_url,
         greatest(similarity(p.name, trim(p_q)), case when p.name ilike q.pat then 0.6 else 0 end)::real as score
  from products p, q
  where length(trim(p_q)) >= 2 and (p.name % trim(p_q) or p.name ilike q.pat)
  order by score desc, p.name
  limit greatest(1, least(coalesce(p_limit, 20), 50))
$$;
revoke all on function catalog_search(text, int) from public, anon;
grant execute on function catalog_search(text, int) to authenticated, service_role;

-- 3. Safe stock changes for the caller's own store (runs as the caller, so the security rules apply)
create or replace function change_stock(p_product_id uuid, p_mode text, p_value numeric)
returns jsonb language plpgsql set search_path = public as $$
declare
  v_store uuid := current_store_id();
  v_old numeric;
  v_new numeric;
begin
  if v_store is null then raise exception 'No active store for this login'; end if;
  if not has_permission('inventory', 'update') then raise exception 'No permission to change stock'; end if;
  if p_mode not in ('set', 'add') then raise exception 'mode must be set or add'; end if;
  if p_value is null then raise exception 'value is required'; end if;

  select quantity into v_old from inventory
  where product_id = p_product_id and store_id = v_store
  for update;                                   -- locks the row so two changes cannot overwrite each other
  if not found then raise exception 'Product is not stocked in this store'; end if;

  v_new := case when p_mode = 'set' then p_value else v_old + p_value end;
  if v_new < 0 then raise exception 'Stock cannot go below zero'; end if;

  update inventory set quantity = v_new, updated_at = now()
  where product_id = p_product_id and store_id = v_store;
  return jsonb_build_object('old', v_old, 'new', v_new);
end $$;
revoke all on function change_stock(uuid, text, numeric) from public, anon;
grant execute on function change_stock(uuid, text, numeric) to authenticated, service_role;

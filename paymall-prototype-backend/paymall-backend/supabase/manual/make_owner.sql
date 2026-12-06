-- Run AFTER creating the user in Studio (Authentication > Users > Add user).
-- Links that user to the Demo Mart store as its owner.
do $$
declare
  v_email      text := 'owner@paymall.local';   -- change if you used another email
  v_store_name text := 'Demo Mart';
  v_auth uuid; v_store uuid; v_role bigint;
begin
  select id into v_auth from auth.users where email = v_email;
  if v_auth is null then
    raise exception 'No user with email % found. Create it in Studio > Authentication > Users first.', v_email;
  end if;
  select store_id into v_store from stores where name = v_store_name order by created_at limit 1;
  if v_store is null then
    raise exception 'Store % not found. Run: supabase db reset', v_store_name;
  end if;
  select role_id into v_role from roles where name = 'owner';

  insert into business_users (auth_user_id, store_id, role_id, name, email)
  values (v_auth, v_store, v_role, 'Demo Owner', v_email)
  on conflict (auth_user_id) do update set store_id = excluded.store_id, role_id = excluded.role_id;

  raise notice 'Owner % linked to store %', v_email, v_store_name;
end $$;

-- Check: should return one row with role = owner
select bu.name, bu.email, r.name as role, s.name as store
from business_users bu
join roles r on r.role_id = bu.role_id
join stores s on s.store_id = bu.store_id;

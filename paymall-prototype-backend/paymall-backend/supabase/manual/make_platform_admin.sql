-- Makes an existing login a master (platform) admin.
-- Create the user first in Studio > Authentication > Users (tick Auto Confirm User), then run this.
do $$
declare
  v_email text := 'admin@paymall.local';   -- change to the email you created
  v_auth uuid;
begin
  select id into v_auth from auth.users where email = v_email;
  if v_auth is null then
    raise exception 'No user with email % found. Create it in Studio > Authentication > Users first.', v_email;
  end if;
  insert into platform_admins (auth_user_id) values (v_auth) on conflict do nothing;
  raise notice 'Master admin set: %', v_email;
end $$;

select u.email, pa.created_at from platform_admins pa join auth.users u on u.id = pa.auth_user_id;

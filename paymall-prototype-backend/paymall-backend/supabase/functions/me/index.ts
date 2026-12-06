// GET /me : who is logged in, and which app should they land in?
import { serveFunction, HttpError } from "../_shared/http.ts";
import { getCaller, findBusiness } from "../_shared/auth.ts";

serveFunction("me", async (req, route) => {
  if (route.method !== "GET" || route.segs.length) throw new HttpError("Not found", 404);
  const c = await getCaller(req);

  const [pa, biz, cust] = await Promise.all([
    c.admin.from("platform_admins").select("auth_user_id").eq("auth_user_id", c.user.id).maybeSingle(),
    findBusiness(c),
    c.admin.from("customers").select("customer_id,name,phone,image_url").eq("auth_user_id", c.user.id).maybeSingle(),
  ]);

  let business = null;
  if (biz) {
    let permissions: string[] = [];
    if (biz.storeStatus === "active") {
      const { data } = await c.admin.from("role_permissions").select("permissions(resource,action)").eq("role_id", biz.roleId);
      // deno-lint-ignore no-explicit-any
      permissions = ((data ?? []) as any[]).map((r) => `${r.permissions.resource}:${r.permissions.action}`).sort();
    }
    business = {
      business_user_id: biz.businessUserId, role: biz.role, permissions,
      store: { store_id: biz.storeId, name: biz.storeName, status: biz.storeStatus },
    };
  }

  const isAdmin = !!pa.data;
  return {
    user: c.user,
    is_platform_admin: isAdmin,
    business,
    customer: cust.data ?? null,
    // a suggestion for which app to open first
    home: isAdmin ? "master_admin" : business ? "business_admin" : "customer",
  };
});

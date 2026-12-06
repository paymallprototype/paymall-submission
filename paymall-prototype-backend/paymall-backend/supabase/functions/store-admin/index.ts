// Store owner tools. Routes:
//   GET    /store-admin/team                  list members and pending invites
//   POST   /store-admin/team/invite           { email, role: "staff" | "owner", name? }
//   PATCH  /store-admin/team/:id              { role: "staff" | "owner" }
//   DELETE /store-admin/team/:id              remove a member
import { serveFunction, HttpError, readBody, reqEmail, optString, reqString, isUuid, json } from "../_shared/http.ts";
import { getCaller, requireBusiness, need, roleIdByName } from "../_shared/auth.ts";
import { inviteToStore } from "../_shared/invites.ts";

const ROLES = ["staff", "owner"];
const roleFrom = (body: Record<string, unknown>) => {
  const r = reqString(body, "role", 20).toLowerCase();
  if (!ROLES.includes(r)) throw new HttpError("role must be staff or owner");
  return r as "staff" | "owner";
};
// the database refuses to leave a store without an owner: show that as a clear conflict
const dbError = (message: string) => new HttpError(message, /at least one owner/i.test(message) ? 409 : 400);

serveFunction("store-admin", async (req, route) => {
  const c = await getCaller(req);
  const biz = await requireBusiness(c);
  const [area, id] = route.segs;
  if (area !== "team") throw new HttpError("Not found", 404);

  if (route.method === "GET" && !id) {
    await need(c, "business_users", "view");
    const [members, invites] = await Promise.all([
      c.db.from("business_users").select("business_user_id,name,email,phone,created_at,roles(name)")
        .eq("store_id", biz.storeId).order("created_at"),
      c.db.from("store_invites").select("invite_id,email,created_at,roles(name)")
        .eq("store_id", biz.storeId).is("accepted_at", null).order("created_at"),
    ]);
    if (members.error) throw new HttpError(members.error.message, 500);
    // deno-lint-ignore no-explicit-any
    const m = (members.data ?? []) as any[];
    // deno-lint-ignore no-explicit-any
    const i = (invites.data ?? []) as any[];
    return {
      members: m.map((x) => ({ id: x.business_user_id, name: x.name, email: x.email, phone: x.phone, role: x.roles?.name, joined_at: x.created_at, is_you: x.business_user_id === biz.businessUserId })),
      pending_invites: i.map((x) => ({ id: x.invite_id, email: x.email, role: x.roles?.name, invited_at: x.created_at })),
    };
  }

  if (route.method === "POST" && id === "invite") {
    await need(c, "business_users", "create");
    const body = await readBody(req);
    const result = await inviteToStore(c.admin, {
      storeId: biz.storeId, email: reqEmail(body), roleName: roleFrom(body),
      invitedBy: biz.businessUserId, fullName: optString(body, "name", 100),
    });
    return json(result, 201);
  }

  if (id && isUuid(id) && route.method === "PATCH") {
    await need(c, "business_users", "update");
    const roleId = await roleIdByName(c.admin, roleFrom(await readBody(req)));
    const { data, error } = await c.db.from("business_users").update({ role_id: roleId })
      .eq("business_user_id", id).eq("store_id", biz.storeId).select("business_user_id");
    if (error) throw dbError(error.message);
    if (!data?.length) throw new HttpError("Team member not found", 404);
    return { updated: true };
  }

  if (id && isUuid(id) && route.method === "DELETE") {
    await need(c, "business_users", "delete");
    if (id === biz.businessUserId) throw new HttpError("You cannot remove yourself.", 400);
    const { data, error } = await c.db.from("business_users").delete()
      .eq("business_user_id", id).eq("store_id", biz.storeId).select("business_user_id");
    if (error) throw dbError(error.message);
    if (!data?.length) throw new HttpError("Team member not found", 404);
    return { removed: true };
  }

  throw new HttpError("Not found", 404);
});

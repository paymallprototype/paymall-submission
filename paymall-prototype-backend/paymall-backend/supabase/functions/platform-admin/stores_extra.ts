// More store tools: GET /stores/:id, POST /stores/:id/owners, DELETE /stores/:id/team/:business_user_id
import { HttpError, readBody, reqEmail, optString, isUuid, json } from "../_shared/http.ts";
import { inviteToStore } from "../_shared/invites.ts";
import { platformAudit } from "../_shared/audit.ts";
import type { Handler } from "./context.ts";

// deno-lint-ignore no-explicit-any
type Row = Record<string, any>;

export const storesExtra: Handler = async ({ admin, adminId }, req, route) => {
  const [area, id, sub, member] = route.segs;
  if (area !== "stores" || !id || !isUuid(id)) return undefined;

  if (!sub && route.method === "GET") {
    const { data: store } = await admin.from("stores").select("store_id,name,address,phone,image_url,status,created_at").eq("store_id", id).maybeSingle();
    if (!store) throw new HttpError("Store not found", 404);
    const count = async (table: string, f: (q: ReturnType<typeof admin.from>) => unknown) => {
      // deno-lint-ignore no-explicit-any
      const { count: n } = await (f(admin.from(table).select("*", { count: "exact", head: true }) as any) as any);
      return n ?? 0;
    };
    const [team, products, pending, paidRows, last] = await Promise.all([
      admin.from("business_users").select("business_user_id,name,email,created_at,roles(name)").eq("store_id", id).order("created_at"),
      count("inventory", (q) => (q as Row).eq("store_id", id)),
      count("orders", (q) => (q as Row).eq("store_id", id).eq("status", "pending")),
      admin.from("orders").select("total_amount").eq("store_id", id).in("status", ["paid", "completed"]).gte("paid_at", new Date(Date.now() - 30 * 864e5).toISOString()).limit(5000),
      admin.from("orders").select("paid_at").eq("store_id", id).in("status", ["paid", "completed"]).order("paid_at", { ascending: false }).limit(1),
    ]);
    const revenue = ((paidRows.data ?? []) as Row[]).reduce((s, o) => s + Number(o.total_amount), 0);
    return {
      store,
      team: ((team.data ?? []) as Row[]).map((m) => ({ id: m.business_user_id, name: m.name, email: m.email, role: m.roles?.name, joined_at: m.created_at })),
      products, pending_orders: pending, orders_last_30_days: (paidRows.data ?? []).length, revenue_last_30_days: Math.round(revenue * 100) / 100,
      last_paid_order_at: (last.data as Row[] | null)?.[0]?.paid_at ?? null,
    };
  }

  if (sub === "owners" && !member && route.method === "POST") {
    const b = await readBody(req);
    const { data: store } = await admin.from("stores").select("name").eq("store_id", id).maybeSingle();
    if (!store) throw new HttpError("Store not found", 404);
    const email = reqEmail(b);
    const r = await inviteToStore(admin, { storeId: id, email, roleName: "owner", invitedBy: null, fullName: optString(b, "name", 100) });
    await platformAudit(admin, { adminId, storeId: id, action: `add_owner ${email} to ${store.name}`, entity: "business_users" });
    return json(r, 201);
  }

  if (sub === "team" && member && isUuid(member) && route.method === "DELETE") {
    const { data, error } = await admin.from("business_users").delete().eq("business_user_id", member).eq("store_id", id).select("email");
    if (error) throw new HttpError(error.message, /at least one owner/i.test(error.message) ? 409 : 400);
    if (!data?.length) throw new HttpError("Team member not found", 404);
    await platformAudit(admin, { adminId, storeId: id, action: `remove_member ${(data[0] as Row).email}`, entity: "business_users", entityId: member });
    return { removed: true };
  }
  return undefined;
};

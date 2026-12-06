// Settings, pricing rates, action log and the list of master admins:
//   GET /settings   PUT /settings { order_hold_minutes }
//   GET /pricing-rates   PUT /pricing-rates { key, value }
//   GET /audit?store_id=&actor_type=&limit=
//   GET /admins   DELETE /admins/:auth_user_id
import { HttpError, readBody, isUuid, dbError } from "../_shared/http.ts";
import { platformAudit } from "../_shared/audit.ts";
import type { Handler } from "./context.ts";

export const settings: Handler = async ({ c, admin, adminId }, req, route) => {
  const [area, id] = route.segs;
  const m = route.method;

  if (area === "settings" && !id) {
    if (m === "GET") {
      const { data } = await admin.from("app_settings").select("key,value,updated_at");
      const map: Record<string, unknown> = { order_hold_minutes: 15 };
      // deno-lint-ignore no-explicit-any
      ((data ?? []) as any[]).forEach((r) => { map[r.key] = r.key === "order_hold_minutes" ? Number(r.value) : r.value; });
      return { settings: map };
    }
    if (m === "PUT") {
      const b = await readBody(req);
      const v = b.order_hold_minutes;
      if (typeof v !== "number" || !Number.isInteger(v) || v < 1 || v > 240) throw new HttpError("order_hold_minutes must be a whole number from 1 to 240");
      const { error } = await admin.from("app_settings").upsert({ key: "order_hold_minutes", value: String(v), updated_at: new Date().toISOString() });
      if (error) throw new HttpError(error.message, 500);
      await platformAudit(admin, { adminId, action: `set order_hold_minutes to ${v}`, entity: "app_settings" });
      return { settings: { order_hold_minutes: v } };
    }
  }

  if (area === "pricing-rates" && !id) {
    if (m === "GET") {
      const { data, error } = await admin.from("pricing_rates").select("key,value,note,updated_at").order("key");
      if (error) throw new HttpError(error.message, 500);
      return { rates: data ?? [] };
    }
    if (m === "PUT") {
      const b = await readBody(req);
      if (typeof b.key !== "string" || typeof b.value !== "number" || !Number.isFinite(b.value) || b.value < 0 || b.value > 1e6) throw new HttpError("key (text) and value (a number, 0 or more) are required");
      const { data: old } = await admin.from("pricing_rates").select("value").eq("key", b.key).maybeSingle();
      if (!old) throw new HttpError("Unknown rate. Existing rates can be changed, new ones are added with a migration.", 404);
      const { error } = await admin.from("pricing_rates").update({ value: b.value, updated_at: new Date().toISOString() }).eq("key", b.key);
      if (error) throw new HttpError(error.message, 500);
      await platformAudit(admin, { adminId, action: `set rate ${b.key}: ${old.value} -> ${b.value}`, entity: "pricing_rates" });
      return { key: b.key, value: b.value };
    }
  }

  if (area === "audit" && !id && m === "GET") {
    const limit = Math.min(Math.max(Number(route.query.get("limit")) || 100, 1), 200);
    let q = admin.from("audit_logs").select("log_id,created_at,store_id,actor_type,actor_id,action,entity,entity_id,undone_at,stores(name)").order("created_at", { ascending: false }).limit(limit);
    const store = route.query.get("store_id"), actor = route.query.get("actor_type");
    if (store) { if (!isUuid(store)) throw new HttpError("store_id is not valid"); q = q.eq("store_id", store); }
    if (actor) { if (!["business_user", "customer", "agent", "platform_admin"].includes(actor)) throw new HttpError("actor_type is not valid"); q = q.eq("actor_type", actor); }
    const { data, error } = await q;
    if (error) throw new HttpError(error.message, 500);
    return { entries: data ?? [] };
  }

  if (area === "admins") {
    if (!id && m === "GET") {
      const { data, error } = await c.db.rpc("platform_admin_list");
      if (error) throw dbError(error);
      return { admins: data };
    }
    if (id && isUuid(id) && m === "DELETE") {
      if (id === adminId) throw new HttpError("You cannot remove yourself. Ask another master admin to do it.", 400);
      const { data, error } = await admin.from("platform_admins").delete().eq("auth_user_id", id).select("auth_user_id");
      if (error) throw new HttpError(error.message, /at least one master admin/i.test(error.message) ? 409 : 400);
      if (!data?.length) throw new HttpError("Master admin not found", 404);
      await platformAudit(admin, { adminId, action: "remove_master_admin", entity: "platform_admins", entityId: id });
      return { removed: true };
    }
  }
  return undefined;
};

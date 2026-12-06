// Master admin tools (platform owner only). Routes:
//   GET    /platform-admin/stats
//   GET    /platform-admin/stores
//   POST   /platform-admin/stores             { name, address?, phone?, owner_email, owner_name? }
//   PATCH  /platform-admin/stores/:id         { name?, address?, phone?, status?: "active" | "suspended" }
//   POST   /platform-admin/admins             { email }  (the person must already have a login)
//   POST   /platform-admin/maintenance/expire-orders   cancel unpaid orders past their time and return their stock
//   GET    /platform-admin/catalog/products?q=     search the shared catalog (or the 50 newest)
//   PATCH  /platform-admin/catalog/products/:id    edit any shared product { name?, category?, unit?, image_url?, barcode? }
import { serveFunction, HttpError, readBody, reqEmail, reqString, optString, optUnit, optBarcode, optUrl, isUuid, json } from "../_shared/http.ts";
import { getCaller, requirePlatformAdmin } from "../_shared/auth.ts";
import { inviteToStore } from "../_shared/invites.ts";
import { platformAudit } from "../_shared/audit.ts";
import type { Handler } from "./context.ts";
import { applications } from "./applications.ts";
import { storesExtra } from "./stores_extra.ts";
import { support } from "./support.ts";
import { catalogModeration } from "./catalog_moderation.ts";
import { reports } from "./reports.ts";
import { settings } from "./settings.ts";

const MORE: Handler[] = [applications, storesExtra, support, catalogModeration, reports, settings];

serveFunction("platform-admin", async (req, route) => {
  const c = await getCaller(req);
  await requirePlatformAdmin(c);
  const admin = c.admin;
  const adminId = c.user.id;
  const [area, id] = route.segs;

  if (area === "stats" && route.method === "GET") {
    const count = async (table: string, filter?: [string, string]) => {
      let q = admin.from(table).select("*", { count: "exact", head: true });
      if (filter) q = q.eq(filter[0], filter[1]);
      const { count: n, error } = await q;
      if (error) throw new HttpError(error.message, 500);
      return n ?? 0;
    };
    const [stores, active, suspended, businessUsers, customers, products, orders] = await Promise.all([
      count("stores"), count("stores", ["status", "active"]), count("stores", ["status", "suspended"]),
      count("business_users"), count("customers"), count("products"), count("orders"),
    ]);
    return { stores, active_stores: active, suspended_stores: suspended, business_users: businessUsers, customers, catalog_products: products, orders };
  }

  if (area === "stores" && route.method === "GET" && !id) {
    const { data, error } = await admin.from("stores").select("store_id,name,address,phone,status,created_at")
      .order("created_at", { ascending: false }).limit(500);
    if (error) throw new HttpError(error.message, 500);
    // deno-lint-ignore no-explicit-any
    const stores = (data ?? []) as any[];
    const ids = stores.map((s) => s.store_id);
    const team = ids.length ? await admin.from("business_users").select("store_id,email,roles(name)").in("store_id", ids) : { data: [] };
    // deno-lint-ignore no-explicit-any
    const members = ((team.data ?? []) as any[]);
    return {
      stores: stores.map((s) => {
        const mine = members.filter((m) => m.store_id === s.store_id);
        return { ...s, member_count: mine.length, owners: mine.filter((m) => m.roles?.name === "owner").map((m) => m.email) };
      }),
    };
  }

  if (area === "stores" && route.method === "POST" && !id) {
    const body = await readBody(req);
    const name = reqString(body, "name", 120), ownerEmail = reqEmail(body, "owner_email");
    const { data: store, error } = await admin.from("stores")
      .insert({ name, address: optString(body, "address", 300) ?? null, phone: optString(body, "phone", 30) ?? null })
      .select("store_id,name,status").single();
    if (error || !store) throw new HttpError(error?.message ?? "Could not create the store", 400);
    try {
      const owner = await inviteToStore(admin, {
        storeId: store.store_id, email: ownerEmail, roleName: "owner", invitedBy: null, fullName: optString(body, "owner_name", 100),
      });
      await platformAudit(admin, { adminId, storeId: store.store_id, action: `create_store ${store.name} (owner ${ownerEmail})`, entity: "stores", entityId: store.store_id });
      return json({ store, owner: owner.status }, 201);
    } catch (e) {
      await admin.from("stores").delete().eq("store_id", store.store_id); // do not leave a store without an owner
      throw e;
    }
  }

  if (area === "stores" && id && isUuid(id) && route.method === "PATCH") {
    const body = await readBody(req);
    const patch: Record<string, unknown> = {};
    for (const k of ["name", "address", "phone"]) { const v = optString(body, k, 300); if (v !== undefined) patch[k] = v; }
    if (body.status !== undefined) {
      if (body.status !== "active" && body.status !== "suspended") throw new HttpError("status must be active or suspended");
      patch.status = body.status;
    }
    if (!Object.keys(patch).length) throw new HttpError("Nothing to update");
    const { data, error } = await admin.from("stores").update(patch).eq("store_id", id).select("store_id,name,address,phone,status");
    if (error) throw new HttpError(error.message, 400);
    if (!data?.length) throw new HttpError("Store not found", 404);
    await platformAudit(admin, { adminId, storeId: id, action: `edit_store ${data[0].name}: ${Object.entries(patch).map(([k, v]) => `${k}=${v}`).join(", ")}`, entity: "stores", entityId: id });
    return { store: data[0] };
  }

  if (area === "admins" && route.method === "POST" && !id) {
    const email = reqEmail(await readBody(req));
    const { data: uid } = await admin.rpc("auth_user_id_by_email", { p_email: email });
    if (!uid) throw new HttpError("No login with that email. Ask them to sign up first.", 404);
    const { error } = await admin.from("platform_admins").upsert({ auth_user_id: uid }, { onConflict: "auth_user_id" });
    if (error) throw new HttpError(error.message, 400);
    await platformAudit(admin, { adminId, action: `add_master_admin ${email}`, entity: "platform_admins" });
    return json({ added: email }, 201);
  }

  if (area === "maintenance" && id === "expire-orders" && route.method === "POST") {
    const { data, error } = await admin.rpc("expire_pending_orders", {});
    if (error) throw new HttpError(error.message, 500);
    await platformAudit(admin, { adminId, action: `expire_orders: ${data} cancelled`, entity: "orders" });
    return { expired_orders: data };
  }

  if (area === "catalog" && id === "products") {
    const pid = route.segs[2];
    if (route.method === "GET" && !pid) {
      const q = (route.query.get("q") ?? "").trim();
      if (q.length >= 2) {
        const { data, error } = await admin.rpc("catalog_search", { p_q: q, p_limit: 50 });
        if (error) throw new HttpError(error.message, 500);
        return { products: data ?? [] };
      }
      const { data, error } = await admin.from("products").select("product_id,name,barcode,category,unit,image_url,created_at").order("created_at", { ascending: false }).limit(50);
      if (error) throw new HttpError(error.message, 500);
      return { products: data ?? [] };
    }
    if (route.method === "PATCH" && pid && isUuid(pid)) {
      const body = await readBody(req);
      const patch: Record<string, unknown> = {};
      const name = optString(body, "name", 120), category = optString(body, "category", 60), unit = optUnit(body), image = optUrl(body, "image_url"), barcode = optBarcode(body);
      if (name !== undefined) patch.name = name;
      if (category !== undefined) patch.category = category;
      if (unit !== undefined) patch.unit = unit;
      if (image !== undefined) patch.image_url = image;
      if (barcode !== undefined) patch.barcode = barcode;
      if (!Object.keys(patch).length) throw new HttpError("Nothing to update");
      const { data, error } = await admin.from("products").update(patch).eq("product_id", pid).select("product_id,name,barcode,category,unit,image_url");
      if (error) throw new HttpError(error.code === "23505" ? "Another product already uses this barcode." : error.message, error.code === "23505" ? 409 : 400);
      if (!data?.length) throw new HttpError("Product not found", 404);
      await platformAudit(admin, { adminId, action: `edit_product ${data[0].name}: ${Object.keys(patch).join(", ")}`, entity: "products", entityId: pid });
      return { product: data[0] };
    }
  }

  for (const h of MORE) {
    const out = await h({ c, admin, adminId }, req, route);
    if (out !== undefined) return out;
  }
  throw new HttpError("Not found", 404);
});

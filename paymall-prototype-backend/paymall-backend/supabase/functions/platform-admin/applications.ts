// Store applications: GET /applications?status=, POST /applications/:id/approve, POST /applications/:id/reject
import { HttpError, readBody, optString, isUuid, json } from "../_shared/http.ts";
import { inviteToStore } from "../_shared/invites.ts";
import { platformAudit } from "../_shared/audit.ts";
import type { Handler } from "./context.ts";

export const applications: Handler = async ({ admin, adminId }, req, route) => {
  const [area, id, action] = route.segs;
  if (area !== "applications") return undefined;

  if (!id && route.method === "GET") {
    const status = route.query.get("status") ?? "pending";
    let q = admin.from("store_applications").select("application_id,applicant_email,store_name,address,phone,message,status,review_note,reviewed_at,store_id,created_at")
      .order("created_at", { ascending: false }).limit(200);
    if (status !== "any") {
      if (!["pending", "approved", "rejected"].includes(status)) throw new HttpError("status must be pending, approved, rejected or any");
      q = q.eq("status", status);
    }
    const { data, error } = await q;
    if (error) throw new HttpError(error.message, 500);
    return { applications: data ?? [] };
  }

  if (id && isUuid(id) && (action === "approve" || action === "reject") && route.method === "POST") {
    const note = optString(await readBody(req), "note", 300);
    const { data: app } = await admin.from("store_applications").select("*").eq("application_id", id).maybeSingle();
    if (!app) throw new HttpError("Application not found", 404);
    if (app.status !== "pending") throw new HttpError(`This application was already ${app.status}.`, 409);

    if (action === "reject") {
      await admin.from("store_applications").update({ status: "rejected", review_note: note ?? null, reviewed_by: adminId, reviewed_at: new Date().toISOString() }).eq("application_id", id);
      await platformAudit(admin, { adminId, action: `reject_application ${app.store_name}`, entity: "store_applications", entityId: id });
      return { status: "rejected" };
    }

    const { data: already } = await admin.from("business_users").select("business_user_id").eq("auth_user_id", app.applicant_auth_id).maybeSingle();
    if (already) throw new HttpError("The applicant already belongs to a store, so this application cannot be approved.", 409);
    const { data: store, error } = await admin.from("stores").insert({ name: app.store_name, address: app.address, phone: app.phone }).select("store_id,name,status").single();
    if (error || !store) throw new HttpError(error?.message ?? "Could not create the store", 400);
    try {
      await inviteToStore(admin, { storeId: store.store_id, email: String(app.applicant_email).toLowerCase(), roleName: "owner", invitedBy: null });
    } catch (e) {
      await admin.from("stores").delete().eq("store_id", store.store_id);   // never leave a store without an owner
      throw e;
    }
    await admin.from("store_applications").update({ status: "approved", store_id: store.store_id, review_note: note ?? null, reviewed_by: adminId, reviewed_at: new Date().toISOString() }).eq("application_id", id);
    await platformAudit(admin, { adminId, storeId: store.store_id, action: `approve_application ${store.name}`, entity: "store_applications", entityId: id });
    return json({ status: "approved", store }, 201);
  }
  return undefined;
};

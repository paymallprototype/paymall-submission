// Writes a row to the action log (audit_logs). A failure here never blocks the real action.
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";

export async function auditLog(admin: SupabaseClient, o: {
  storeId: string; businessUserId: string; action: string; entity: string; entityId: string | null;
  details?: unknown; batchId?: string;
}) {
  const { error } = await admin.from("audit_logs").insert({
    store_id: o.storeId, actor_type: "business_user", actor_id: o.businessUserId,
    action: o.action, entity: o.entity, entity_id: o.entityId, details: o.details ?? null, batch_id: o.batchId ?? null,
  });
  if (error) console.error("audit log failed:", error.message);
}

/** Master admin actions go in the same log (store_id is set when the action concerns one store). */
export async function platformAudit(admin: SupabaseClient, o: { adminId: string; storeId?: string | null; action: string; entity: string; entityId?: string | null; details?: unknown }) {
  const { error } = await admin.from("audit_logs").insert({
    store_id: o.storeId ?? null, actor_type: "platform_admin", actor_id: o.adminId,
    action: o.action, entity: o.entity, entity_id: o.entityId ?? null, details: o.details ?? null,
  });
  if (error) console.error("audit log failed:", error.message);
}

// Adds a person to a store as owner or staff. Used by store-admin and platform-admin.
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { HttpError } from "./http.ts";
import { roleIdByName } from "./auth.ts";

export async function inviteToStore(admin: SupabaseClient, o: {
  storeId: string; email: string; roleName: "owner" | "staff"; invitedBy: string | null; fullName?: string;
}): Promise<{ status: "invited" | "added_existing_user" }> {
  const roleId = await roleIdByName(admin, o.roleName);
  const { data: existingId } = await admin.rpc("auth_user_id_by_email", { p_email: o.email });

  if (existingId) {
    // this person already has a login: attach them to the store directly
    const { data: bu } = await admin.from("business_users").select("business_user_id").eq("auth_user_id", existingId).maybeSingle();
    if (bu) throw new HttpError("This person already belongs to a store.", 409);
    const ins = await admin.from("business_users").insert({
      auth_user_id: existingId, store_id: o.storeId, role_id: roleId, name: o.fullName ?? null, email: o.email,
    });
    if (ins.error) throw new HttpError(ins.error.message, 400);
    await admin.from("store_invites").insert({
      store_id: o.storeId, email: o.email, role_id: roleId, invited_by: o.invitedBy, accepted_at: new Date().toISOString(),
    });
    return { status: "added_existing_user" };
  }

  // new person: record the invite FIRST so the sign-up trigger links them to the store
  await admin.from("store_invites").delete().eq("store_id", o.storeId).eq("email", o.email).is("accepted_at", null);
  const rec = await admin.from("store_invites").insert({ store_id: o.storeId, email: o.email, role_id: roleId, invited_by: o.invitedBy });
  if (rec.error) throw new HttpError(rec.error.message, 400);

  const { error } = await admin.auth.admin.inviteUserByEmail(o.email, {
    data: o.fullName ? { full_name: o.fullName } : undefined,
    redirectTo: Deno.env.get("ADMIN_APP_URL") || undefined,
  });
  if (error) {
    await admin.from("store_invites").delete().eq("store_id", o.storeId).eq("email", o.email).is("accepted_at", null);
    throw new HttpError(`Could not send the invite: ${error.message}`, 400);
  }
  return { status: "invited" };
}

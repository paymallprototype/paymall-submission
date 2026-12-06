// Who is calling? Shared by the Edge Functions.
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";
import { HttpError } from "./http.ts";

export type Caller = {
  user: { id: string; email: string | null };
  db: SupabaseClient;     // acts as the logged-in person, so the security rules (RLS) apply
  admin: SupabaseClient;  // bypasses the security rules: use only after checking who is calling
};

export type Business = {
  businessUserId: string;
  storeId: string;
  storeName: string;
  storeStatus: string;
  roleId: number;
  role: string;
};

export async function getCaller(req: Request): Promise<Caller> {
  const auth = req.headers.get("Authorization") ?? "";
  if (!auth.startsWith("Bearer ")) throw new HttpError("Missing login token", 401);
  const url = Deno.env.get("SUPABASE_URL")!;
  const db = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: auth } },
    auth: { persistSession: false },
  });
  const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const { data, error } = await db.auth.getUser(auth.slice(7));
  if (error || !data.user) throw new HttpError("Invalid or expired login", 401);
  return { user: { id: data.user.id, email: data.user.email ?? null }, db, admin };
}

/** The caller's store membership, or null if they are not a business user. */
export async function findBusiness(c: Caller): Promise<Business | null> {
  const { data, error } = await c.admin.from("business_users")
    .select("business_user_id,store_id,role_id,roles(name),stores(name,status)")
    .eq("auth_user_id", c.user.id).maybeSingle();
  if (error) throw new HttpError(error.message, 500);
  if (!data) return null;
  // deno-lint-ignore no-explicit-any
  const row: any = data;
  return {
    businessUserId: row.business_user_id, storeId: row.store_id, roleId: row.role_id,
    role: row.roles?.name ?? "", storeName: row.stores?.name ?? "", storeStatus: row.stores?.status ?? "active",
  };
}

export async function requireBusiness(c: Caller): Promise<Business> {
  const b = await findBusiness(c);
  if (!b) throw new HttpError("This account is not a business user.", 403);
  if (b.storeStatus !== "active") throw new HttpError("Your store is suspended. Contact PayMall support.", 403);
  return b;
}

export async function need(c: Caller, resource: string, action: string) {
  const { data } = await c.db.rpc("has_permission", { p_resource: resource, p_action: action });
  if (!data) throw new HttpError(`You do not have permission to ${action} ${resource}.`, 403);
}

export async function requirePlatformAdmin(c: Caller) {
  const { data, error } = await c.admin.from("platform_admins").select("auth_user_id").eq("auth_user_id", c.user.id).maybeSingle();
  if (error) throw new HttpError(error.message, 500);
  if (!data) throw new HttpError("Master admin only.", 403);
}

export async function roleIdByName(admin: SupabaseClient, name: string): Promise<number> {
  const { data, error } = await admin.from("roles").select("role_id").eq("name", name).maybeSingle();
  if (error || !data) throw new HttpError(`Unknown role ${name}`, 400);
  return data.role_id as number;
}

export function adminClient(): SupabaseClient {
  return createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
}

/** The caller's customer profile. A login without one (for example a staff member who shops) gets one on first use. */
export async function ensureCustomer(c: Caller): Promise<string> {
  const { data, error } = await c.admin.from("customers").select("customer_id").eq("auth_user_id", c.user.id).maybeSingle();
  if (error) throw new HttpError(error.message, 500);
  if (data) return data.customer_id as string;
  const ins = await c.admin.from("customers").insert({ auth_user_id: c.user.id, email: c.user.email }).select("customer_id").single();
  if (ins.error || !ins.data) throw new HttpError("Could not create your customer profile.", 500);
  return ins.data.customer_id as string;
}

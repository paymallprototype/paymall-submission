// Keeping the shared catalog clean:
//   GET    /catalog/duplicates?threshold=0.7&limit=50
//   POST   /catalog/merge   { keep_product_id, remove_product_id }
//   DELETE /catalog/products/:id        (only a product nobody uses)
import { HttpError, readBody, reqString, isUuid, dbError } from "../_shared/http.ts";
import { platformAudit } from "../_shared/audit.ts";
import type { Handler } from "./context.ts";

export const catalogModeration: Handler = async ({ c, admin, adminId }, req, route) => {
  const [area, id, pid] = route.segs;
  if (area !== "catalog") return undefined;

  if (id === "duplicates" && route.method === "GET") {
    const threshold = Number(route.query.get("threshold") ?? 0.7), limit = Math.min(Math.max(Number(route.query.get("limit")) || 50, 1), 200);
    if (!Number.isFinite(threshold) || threshold < 0.3 || threshold > 1) throw new HttpError("threshold must be between 0.3 and 1");
    const { data, error } = await c.db.rpc("catalog_duplicates", { p_threshold: threshold, p_limit: limit });
    if (error) throw dbError(error);
    return { pairs: data };
  }

  if (id === "merge" && !pid && route.method === "POST") {
    const b = await readBody(req);
    const keep = reqString(b, "keep_product_id", 40), remove = reqString(b, "remove_product_id", 40);
    if (!isUuid(keep) || !isUuid(remove)) throw new HttpError("Both product ids must be valid");
    const { data: names } = await admin.from("products").select("product_id,name").in("product_id", [keep, remove]);
    const { data, error } = await c.db.rpc("merge_products", { p_keep: keep, p_remove: remove });
    if (error) throw dbError(error);
    // deno-lint-ignore no-explicit-any
    const nm = (x: string) => ((names ?? []) as any[]).find((n) => n.product_id === x)?.name ?? x;
    await platformAudit(admin, { adminId, action: `merge_products: ${nm(remove)} into ${nm(keep)}`, entity: "products", entityId: keep, details: data });
    return data;
  }

  if (id === "products" && pid && isUuid(pid) && route.method === "DELETE") {
    const { data: p } = await admin.from("products").select("name").eq("product_id", pid).maybeSingle();
    const { data, error } = await c.db.rpc("delete_unused_product", { p_product_id: pid });
    if (error) throw dbError(error);
    await platformAudit(admin, { adminId, action: `delete_product ${p?.name ?? pid}`, entity: "products", entityId: pid });
    return data;
  }
  return undefined;
};

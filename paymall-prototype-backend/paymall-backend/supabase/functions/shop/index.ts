// Customer shopping API (any logged-in person). Routes:
//   GET    /shop/stores                                     stores that are open
//   GET    /shop/stores/:store_id/products?q=&barcode=&limit=&offset=   products with price (never cost)
//   GET    /shop/cart?store_id=                              my cart in a store
//   PUT    /shop/cart/items   { store_id, product_id, quantity }   set a quantity (0 removes)
//   DELETE /shop/cart?store_id=                              empty my cart
//   POST   /shop/checkout     { store_id, fulfilment_type?, pickup_at?, idempotency_key? }
//   GET    /shop/orders?status=                              my orders
//   GET    /shop/orders/:order_id                            one of my orders with its lines
//   POST   /shop/orders/:order_id/cancel   { reason? }       cancel an unpaid order
import { serveFunction, HttpError, readBody, reqString, optString, isUuid, json, dbError } from "../_shared/http.ts";
import { getCaller, ensureCustomer, type Caller } from "../_shared/auth.ts";

const likeEscape = (s: string) => s.replace(/[\\%_]/g, (m) => "\\" + m);
const ORDER_COLS = "order_id,order_number,store_id,status,total_amount,fulfilment_type,pickup_at,expires_at,created_at,paid_at,cancel_reason";

function storeIdFrom(v: string | null | undefined): string {
  if (!v || !isUuid(v)) throw new HttpError("store_id is required");
  return v;
}

async function rpc(c: Caller, fn: string, args: Record<string, unknown>) {
  const { data, error } = await c.db.rpc(fn, args);
  if (error) throw dbError(error);
  return data;
}

serveFunction("shop", async (req, route) => {
  const c = await getCaller(req);
  const customerId = await ensureCustomer(c);
  const [area, id, sub] = route.segs;
  const m = route.method;

  if (area === "stores" && !id && m === "GET") {
    const { data, error } = await c.db.from("stores").select("store_id,name,address,phone,image_url").order("name");
    if (error) throw new HttpError(error.message, 500);
    return { stores: data ?? [] };
  }

  if (area === "stores" && id && isUuid(id) && sub === "products" && m === "GET") {
    const q = (route.query.get("q") ?? "").trim().slice(0, 100), barcode = (route.query.get("barcode") ?? "").trim();
    const limit = Math.min(Math.max(Number(route.query.get("limit")) || 50, 1), 200), offset = Math.max(Number(route.query.get("offset")) || 0, 0);
    let query = c.db.from("store_products").select("product_id,name,barcode,category,unit,image_url,price,in_stock", { count: "exact" })
      .eq("store_id", id).order("name").range(offset, offset + limit - 1);
    if (q) query = query.ilike("name", `%${likeEscape(q)}%`);
    if (barcode) query = query.eq("barcode", barcode);
    const { data, error, count } = await query;
    if (error) throw new HttpError(error.message, 500);
    return { products: data ?? [], total: count ?? 0, limit, offset };
  }

  if (area === "cart") {
    if (!id && m === "GET") return await rpc(c, "cart_get", { p_store_id: storeIdFrom(route.query.get("store_id")) });
    if (!id && m === "DELETE") return await rpc(c, "cart_clear", { p_store_id: storeIdFrom(route.query.get("store_id")) });
    if (id === "items" && m === "PUT") {
      const b = await readBody(req);
      const pid = reqString(b, "product_id", 40);
      if (!isUuid(pid)) throw new HttpError("product_id is not valid");
      const qty = Number(b.quantity);
      if (!Number.isFinite(qty)) throw new HttpError("quantity must be a number");
      return await rpc(c, "cart_set_item", { p_store_id: storeIdFrom(typeof b.store_id === "string" ? b.store_id : null), p_product_id: pid, p_quantity: qty });
    }
  }

  if (area === "checkout" && !id && m === "POST") {
    const b = await readBody(req);
    const fulfilment = optString(b, "fulfilment_type", 20) ?? "in_store";
    let pickup: string | null = null;
    if (b.pickup_at !== undefined && b.pickup_at !== null && b.pickup_at !== "") {
      const t = Date.parse(String(b.pickup_at));
      if (Number.isNaN(t)) throw new HttpError("pickup_at is not a valid date and time");
      pickup = new Date(t).toISOString();
    }
    const data = await rpc(c, "create_order_from_cart", {
      p_store_id: storeIdFrom(typeof b.store_id === "string" ? b.store_id : null), p_fulfilment: fulfilment,
      p_pickup_at: pickup, p_idempotency_key: optString(b, "idempotency_key", 100) ?? null,
    });
    if (data.ok === false) throw new HttpError("Some items in your cart are not available.", 409, { problems: data.problems });
    return json({ order: data.order, duplicate: data.duplicate }, data.duplicate ? 200 : 201);
  }

  if (area === "orders") {
    if (!id && m === "GET") {
      const status = route.query.get("status");
      let q = c.db.from("orders").select(ORDER_COLS + ",stores(name)").eq("customer_id", customerId).order("created_at", { ascending: false }).limit(50);
      if (status && ["pending", "paid", "completed", "cancelled", "refunded"].includes(status)) q = q.eq("status", status);
      const { data, error } = await q;
      if (error) throw new HttpError(error.message, 500);
      return { orders: data ?? [] };
    }
    if (id && isUuid(id) && !sub && m === "GET") {
      const { data: order, error } = await c.db.from("orders").select(ORDER_COLS + ",stores(name)").eq("order_id", id).eq("customer_id", customerId).maybeSingle();
      if (error) throw new HttpError(error.message, 500);
      if (!order) throw new HttpError("Order not found", 404);
      const { data: items } = await c.db.from("order_items").select("quantity,unit_price,products(name,unit)").eq("order_id", id);
      return { order, items: items ?? [] };
    }
    if (id && isUuid(id) && sub === "cancel" && m === "POST") {
      const { data: mine } = await c.db.from("orders").select("order_id").eq("order_id", id).eq("customer_id", customerId).maybeSingle();
      if (!mine) throw new HttpError("Order not found", 404);
      const data = await rpc(c, "cancel_order", { p_order_id: id, p_reason: optString(await readBody(req), "reason", 200) ?? null });
      return { order: data.order };
    }
  }
  throw new HttpError("Not found", 404);
});

// Customer support tools:
//   GET  /customers?q=  GET /customers/:id  POST /customers/:id/block {reason}  POST /customers/:id/unblock
//   GET  /orders?store_id=&status=&order_number=&customer_id=   GET /orders/:id
//   GET  /refunds-needed   POST /transactions/:id/resolve-refund {note}
import { HttpError, readBody, optString, isUuid, dbError } from "../_shared/http.ts";
import { platformAudit } from "../_shared/audit.ts";
import { refundThroughGateway } from "../_shared/gateways.ts";
import { likeEscape, type Handler } from "./context.ts";

// deno-lint-ignore no-explicit-any
type Row = Record<string, any>;
const ORDER_COLS = "order_id,order_number,status,total_amount,fulfilment_type,created_at,paid_at,store_id,customer_id,stores(name),customers(name)";

export const support: Handler = async ({ c, admin, adminId }, req, route) => {
  const [area, id, action] = route.segs;
  const m = route.method;

  if (area === "customers") {
    if (!id && m === "GET") {
      const q = (route.query.get("q") ?? "").trim().replace(/[,()"'\\]/g, "").slice(0, 60);
      let query = admin.from("customers").select("customer_id,name,email,phone,blocked_at,block_reason,created_at").order("created_at", { ascending: false }).limit(50);
      if (q) { const e = likeEscape(q); query = query.or(`name.ilike.%${e}%,email.ilike.%${e}%,phone.ilike.%${e}%`); }
      const { data, error } = await query;
      if (error) throw new HttpError(error.message, 500);
      return { customers: data ?? [] };
    }
    if (id && isUuid(id) && !action && m === "GET") {
      const { data: customer } = await admin.from("customers").select("customer_id,name,email,phone,blocked_at,block_reason,created_at").eq("customer_id", id).maybeSingle();
      if (!customer) throw new HttpError("Customer not found", 404);
      const [orders, spend] = await Promise.all([
        admin.from("orders").select("order_id,order_number,status,total_amount,created_at,stores(name)").eq("customer_id", id).order("created_at", { ascending: false }).limit(20),
        admin.from("orders").select("total_amount").eq("customer_id", id).in("status", ["paid", "completed"]).limit(5000),
      ]);
      const lifetime = ((spend.data ?? []) as Row[]).reduce((s, o) => s + Number(o.total_amount), 0);
      return { customer, recent_orders: orders.data ?? [], paid_orders: (spend.data ?? []).length, lifetime_spend: Math.round(lifetime * 100) / 100 };
    }
    if (id && isUuid(id) && (action === "block" || action === "unblock") && m === "POST") {
      const reason = optString(await readBody(req), "reason", 200);
      if (action === "block" && !reason) throw new HttpError("Give a reason for blocking.");
      const { data, error } = await admin.from("customers")
        .update(action === "block" ? { blocked_at: new Date().toISOString(), block_reason: reason } : { blocked_at: null, block_reason: null })
        .eq("customer_id", id).select("customer_id,name,blocked_at");
      if (error) throw new HttpError(error.message, 400);
      if (!data?.length) throw new HttpError("Customer not found", 404);
      await platformAudit(admin, { adminId, action: `${action}_customer ${(data[0] as Row).name ?? id}${reason ? `: ${reason}` : ""}`, entity: "customers", entityId: id });
      return { customer: data[0] };
    }
    return undefined;
  }

  if (area === "orders") {
    if (!id && m === "GET") {
      let q = admin.from("orders").select(ORDER_COLS).order("created_at", { ascending: false }).limit(100);
      const store = route.query.get("store_id"), cust = route.query.get("customer_id"), status = route.query.get("status"), num = route.query.get("order_number");
      if (store) { if (!isUuid(store)) throw new HttpError("store_id is not valid"); q = q.eq("store_id", store); }
      if (cust) { if (!isUuid(cust)) throw new HttpError("customer_id is not valid"); q = q.eq("customer_id", cust); }
      if (status) q = q.eq("status", status);
      if (num) { if (!/^\d{1,12}$/.test(num)) throw new HttpError("order_number must be a number"); q = q.eq("order_number", Number(num)); }
      const { data, error } = await q;
      if (error) throw new HttpError(error.message, 500);
      return { orders: data ?? [] };
    }
    if (id && isUuid(id) && !action && m === "GET") {
      const { data: order } = await admin.from("orders").select(ORDER_COLS + ",cancel_reason,refund_reason,refunded_at").eq("order_id", id).maybeSingle();
      if (!order) throw new HttpError("Order not found", 404);
      const [items, payments] = await Promise.all([   // cost prices are never selected here: they belong to the store
        admin.from("order_items").select("quantity,unit_price,products(name,unit)").eq("order_id", id),
        admin.from("transactions").select("transaction_id,gateway,method,amount,status,paid_at,needs_refund,note").eq("order_id", id).order("created_at"),
      ]);
      return { order, items: items.data ?? [], payments: payments.data ?? [] };
    }
    return undefined;
  }

  if (area === "refunds-needed" && !id && m === "GET") {
    const { data, error } = await admin.from("transactions").select("transaction_id,order_id,gateway,method,amount,note,created_at,orders(order_number,store_id,stores(name))")
      .eq("needs_refund", true).order("created_at");
    if (error) throw new HttpError(error.message, 500);
    return { payments: data ?? [] };
  }

  if (area === "transactions" && id && isUuid(id) && action === "resolve-refund" && m === "POST") {
    const { data: t } = await admin.from("transactions").select("transaction_id,gateway,amount,method,needs_refund,orders(store_id)").eq("transaction_id", id).maybeSingle();
    if (!t) throw new HttpError("Payment not found", 404);
    const how = t.needs_refund ? await refundThroughGateway(t) : "done";
    const { data, error } = await c.db.rpc("platform_resolve_refund", { p_transaction_id: id, p_note: optString(await readBody(req), "note", 200) ?? null });
    if (error) throw dbError(error);
    // deno-lint-ignore no-explicit-any
    await platformAudit(admin, { adminId, storeId: (t as any).orders?.store_id, action: `resolve_refund ${t.amount}`, entity: "transactions", entityId: id });
    return { ...data, return_money_by_hand: how === "manual" };
  }
  return undefined;
};

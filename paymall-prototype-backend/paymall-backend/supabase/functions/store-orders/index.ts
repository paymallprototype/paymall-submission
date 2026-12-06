// Orders for the store (owner and staff). Routes:
//   GET  /store-orders?status=&date=YYYY-MM-DD&limit=      orders of this store (newest first)
//   GET  /store-orders/:order_id                           one order with its lines and payments
//   POST /store-orders/:order_id/pay-counter  { method: "cash" | "upi_qr" | "card", reference? }
//   POST /store-orders/:order_id/complete                  hand over a paid order
//   POST /store-orders/:order_id/cancel       { reason? }  cancel an unpaid order (stock returns)
//   POST /store-orders/:order_id/refund       { reason?, restock? }   refund a paid order (owner by default)
//   GET  /store-orders/dues                                customers who owe something (unpaid orders and open carts)
//   GET  /store-orders/customers/:customer_id/bill         one customer's open cart and unpaid orders
//   POST /store-orders/customers/:customer_id/bill-cart    turn their cart into an order (stock is held), then take payment
//   GET  /store-orders/refunds-needed                      payments flagged for refund (wrong amount, paid twice, paid too late)
//   POST /store-orders/transactions/:transaction_id/resolve-refund   { note? }  the money has been returned
import { serveFunction, HttpError, readBody, optString, reqString, isUuid, dbError, json } from "../_shared/http.ts";
import { getCaller, requireBusiness, need } from "../_shared/auth.ts";
import { auditLog } from "../_shared/audit.ts";
import { refundThroughGateway } from "../_shared/gateways.ts";

const COLS = "order_id,order_number,customer_id,status,total_amount,fulfilment_type,pickup_at,expires_at,created_at,paid_at,completed_at,cancel_reason";
const IST = 5.5 * 3600e3;

serveFunction("store-orders", async (req, route) => {
  const c = await getCaller(req);
  const biz = await requireBusiness(c);
  const [id, action, sub] = route.segs;
  const m = route.method;
  const rpc = async (fn: string, args: Record<string, unknown>) => {
    const { data, error } = await c.db.rpc(fn, args);
    if (error) throw dbError(error);
    return data;
  };

  if (id === "dues" && !action && m === "GET") return { customers: await rpc("store_dues", {}) };

  if (id === "customers" && action && isUuid(action) && sub === "bill" && m === "GET") return await rpc("customer_bill", { p_customer_id: action });

  if (id === "customers" && action && isUuid(action) && sub === "bill-cart" && m === "POST") {
    const data = await rpc("create_order_for_customer", { p_customer_id: action });
    if (data.ok === false) throw new HttpError("Some items in the cart are not available.", 409, { problems: data.problems });
    await auditLog(c.admin, { storeId: biz.storeId, businessUserId: biz.businessUserId, entity: "orders", entityId: data.order.order_id,
      action: `bill_cart: order #${data.order.order_number} for ${data.order.total_amount}` });
    return json({ order: data.order }, 201);
  }

  if (id === "refunds-needed" && !action && m === "GET") {
    await need(c, "orders", "view");
    const { data, error } = await c.db.from("transactions").select("transaction_id,order_id,gateway,method,amount,status,note,created_at,orders(order_number)")
      .eq("needs_refund", true).order("created_at");
    if (error) throw new HttpError(error.message, 500);
    return { payments: data ?? [] };
  }

  if (id === "transactions" && action && isUuid(action) && sub === "resolve-refund" && m === "POST") {
    const { data: t } = await c.db.from("transactions").select("transaction_id,gateway,amount,method,needs_refund").eq("transaction_id", action).maybeSingle();
    if (!t) throw new HttpError("Payment not found", 404);
    const how = t.needs_refund ? await refundThroughGateway(t) : "done";
    const data = await rpc("resolve_refund", { p_transaction_id: action, p_note: optString(await readBody(req), "note", 200) ?? null });
    await auditLog(c.admin, { storeId: biz.storeId, businessUserId: biz.businessUserId, entity: "transactions", entityId: action, action: `resolve_refund ${t.amount}` });
    return { ...data, return_money_by_hand: how === "manual" };
  }

  if (!id && m === "GET") {
    await need(c, "orders", "view");
    const status = route.query.get("status") ?? "any", date = route.query.get("date");
    const limit = Math.min(Math.max(Number(route.query.get("limit")) || 50, 1), 100);
    let q = c.db.from("orders").select(COLS).eq("store_id", biz.storeId).order("created_at", { ascending: false }).limit(limit);
    if (status !== "any") {
      if (!["pending", "paid", "completed", "cancelled", "refunded"].includes(status)) throw new HttpError("status must be pending, paid, completed, cancelled, refunded or any");
      q = q.eq("status", status);
    }
    if (date) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(`${date}T00:00:00+05:30`))) throw new HttpError("date must be YYYY-MM-DD");
      const start = new Date(`${date}T00:00:00+05:30`);
      q = q.gte("created_at", start.toISOString()).lt("created_at", new Date(start.getTime() + 864e5).toISOString());
    }
    const { data, error } = await q;
    if (error) throw new HttpError(error.message, 500);
    // deno-lint-ignore no-explicit-any
    const rows = (data ?? []) as any[];
    const ids = [...new Set(rows.map((o) => o.customer_id))];
    // customer names are not readable by app logins, so they are looked up with the backend key for these orders only
    const names = new Map<string, string>();
    if (ids.length) {
      const { data: cs } = await c.admin.from("customers").select("customer_id,name,phone").in("customer_id", ids);
      // deno-lint-ignore no-explicit-any
      ((cs ?? []) as any[]).forEach((x) => names.set(x.customer_id, x.name ?? x.phone ?? "Customer"));
    }
    return { orders: rows.map((o) => ({ ...o, customer_name: names.get(o.customer_id) ?? "Customer" })), now_ist_hint: new Date(Date.now() + IST).toISOString().slice(0, 10) };
  }

  if (id && isUuid(id)) {
    if (!action && m === "GET") {
      await need(c, "orders", "view");
      const { data: order, error } = await c.db.from("orders").select(COLS).eq("order_id", id).eq("store_id", biz.storeId).maybeSingle();
      if (error) throw new HttpError(error.message, 500);
      if (!order) throw new HttpError("Order not found", 404);
      const [items, payments, cust] = await Promise.all([
        c.db.from("order_items").select("quantity,unit_price,products(name,unit)").eq("order_id", id),
        c.db.from("transactions").select("transaction_id,gateway,method,amount,status,paid_at,needs_refund,note").eq("order_id", id).order("created_at"),
        c.admin.from("customers").select("name,phone,email").eq("customer_id", order.customer_id).maybeSingle(),
      ]);
      return { order, customer: cust.data ?? null, items: items.data ?? [], payments: payments.data ?? [] };
    }
    const call = async (fn: string, args: Record<string, unknown>) => {
      const data = await rpc(fn, args);
      return { order: data.order, already: data.duplicate };
    };
    if (action === "pay-counter" && m === "POST") {
      const b = await readBody(req);
      return await call("record_counter_payment", { p_order_id: id, p_method: reqString(b, "method", 20), p_reference: optString(b, "reference", 100) ?? null });
    }
    if (action === "refund" && m === "POST") {
      const b = await readBody(req);
      await need(c, "refunds", "create");
      const { data: order } = await c.db.from("orders").select("order_id,status,order_number,total_amount").eq("order_id", id).eq("store_id", biz.storeId).maybeSingle();
      if (!order) throw new HttpError("Order not found", 404);
      const { data: paid } = await c.db.from("transactions").select("transaction_id,gateway,amount,method").eq("order_id", id).eq("status", "success");
      let manual = 0;
      for (const t of (paid ?? [])) if ((await refundThroughGateway(t)) === "manual") manual += Number(t.amount);   // gateway first: if it fails nothing changes
      const res = await call("refund_order", { p_order_id: id, p_reason: optString(b, "reason", 200) ?? null, p_restock: b.restock !== false });
      await auditLog(c.admin, { storeId: biz.storeId, businessUserId: biz.businessUserId, entity: "orders", entityId: id,
        action: `refund_order #${order.order_number}: ${order.total_amount}${b.restock === false ? " (not restocked)" : ""}` });
      return { ...res, return_by_hand: manual };   // money the store must hand back (cash or UPI taken at the counter)
    }
    if (action === "complete" && m === "POST") return await call("complete_order", { p_order_id: id });
    if (action === "cancel" && m === "POST") return await call("cancel_order", { p_order_id: id, p_reason: optString(await readBody(req), "reason", 200) ?? null });
  }
  throw new HttpError("Not found", 404);
});

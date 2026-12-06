// Payments for the customer. Routes:
//   POST /payments/start          { order_id }                         begin paying for an unpaid order
//   POST /payments/mock/complete  { transaction_id, outcome: "success" | "failed", amount? }   LOCAL TESTING ONLY
//   GET  /payments/status?order_id=                                    the order and its payment attempts
// Real gateways confirm payments through the payment-webhook function, which uses the same processing code.
import { serveFunction, HttpError, readBody, reqString, isUuid, json } from "../_shared/http.ts";
import { getCaller, ensureCustomer } from "../_shared/auth.ts";
import { processPaymentEvent } from "../_shared/payments.ts";

const GATEWAY = () => Deno.env.get("PAYMENT_GATEWAY") ?? "mock";
const TXN_COLS = "transaction_id,gateway,method,amount,currency,status,paid_at,created_at";

serveFunction("payments", async (req, route) => {
  const c = await getCaller(req);
  const customerId = await ensureCustomer(c);
  const [area, sub] = route.segs;

  if (area === "start" && route.method === "POST") {
    const orderId = reqString(await readBody(req), "order_id", 40);
    if (!isUuid(orderId)) throw new HttpError("order_id is not valid");
    const { data: order } = await c.db.from("orders").select("order_id,status,total_amount,expires_at")
      .eq("order_id", orderId).eq("customer_id", customerId).maybeSingle();
    if (!order) throw new HttpError("Order not found", 404);
    if (order.status !== "pending") throw new HttpError(`This order is ${order.status}, so it cannot be paid now.`, 409);
    if (order.expires_at && Date.parse(order.expires_at) < Date.now()) throw new HttpError("This order has expired. Please place it again.", 409);

    // one open attempt per order: starting twice returns the same attempt
    let { data: txn } = await c.admin.from("transactions").select(TXN_COLS).eq("order_id", orderId).eq("status", "initiated").maybeSingle();
    if (!txn) {
      const ins = await c.admin.from("transactions").insert({ order_id: orderId, gateway: GATEWAY(), amount: order.total_amount, status: "initiated" }).select(TXN_COLS).single();
      if (ins.error || !ins.data) throw new HttpError("Could not start the payment.", 500);
      txn = ins.data;
    }
    // give the customer time to finish paying (at least 10 more minutes)
    const keepUntil = new Date(Math.max(Date.parse(order.expires_at ?? ""), Date.now() + 10 * 60e3) || Date.now() + 10 * 60e3).toISOString();
    await c.admin.from("orders").update({ expires_at: keepUntil }).eq("order_id", orderId).eq("status", "pending");
    return json({
      transaction_id: txn.transaction_id, gateway: txn.gateway, amount: Number(txn.amount), currency: txn.currency ?? "INR",
      order_id: orderId, expires_at: keepUntil,
      next: GATEWAY() === "mock" ? "Local test mode: call POST /payments/mock/complete with this transaction_id." : "Open the gateway's payment screen.",
    }, 201);
  }

  if (area === "mock" && sub === "complete" && route.method === "POST") {
    if (GATEWAY() !== "mock") throw new HttpError("Not found", 404);
    const b = await readBody(req);
    const tid = reqString(b, "transaction_id", 40);
    if (!isUuid(tid)) throw new HttpError("transaction_id is not valid");
    const { data: txn } = await c.admin.from("transactions").select("transaction_id,gateway,amount,orders(customer_id)").eq("transaction_id", tid).maybeSingle();
    // deno-lint-ignore no-explicit-any
    if (!txn || (txn as any).orders?.customer_id !== customerId) throw new HttpError("Payment not found", 404);
    if (b.outcome !== "success" && b.outcome !== "failed") throw new HttpError("outcome must be success or failed");
    const result = await processPaymentEvent(c.admin, b.outcome === "success"
      ? { gateway: "mock", type: "payment.succeeded", transaction_id: tid, gateway_payment_id: "mock_" + crypto.randomUUID(), method: "upi", amount: typeof b.amount === "number" ? b.amount : Number(txn.amount) }
      : { gateway: "mock", type: "payment.failed", transaction_id: tid, reason: "declined in test mode" });
    return result;
  }

  if (area === "status" && route.method === "GET") {
    const orderId = route.query.get("order_id") ?? "";
    if (!isUuid(orderId)) throw new HttpError("order_id is required");
    const { data: order } = await c.db.from("orders").select("order_id,order_number,status,total_amount,expires_at,paid_at,cancel_reason")
      .eq("order_id", orderId).eq("customer_id", customerId).maybeSingle();
    if (!order) throw new HttpError("Order not found", 404);
    const { data: payments } = await c.admin.from("transactions").select(TXN_COLS).eq("order_id", orderId).order("created_at");
    return { order, payments: payments ?? [] };
  }
  throw new HttpError("Not found", 404);
});

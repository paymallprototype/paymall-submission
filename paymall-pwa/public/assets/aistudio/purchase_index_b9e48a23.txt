// Purchases from wholesalers (stock coming in). Routes:
//   POST /purchases        { supplier_name?, purchased_at?, bill_image_url?, note?, cost_method?: "average"|"latest"|"keep",
//                            items: [{ product_id, quantity, cost_price }] }
//   GET  /purchases?period=|from=&to=&supplier=&product_id=      bills, newest first (default: last 30 days)
//   GET  /purchases/:bill_id
//   POST /purchases/:bill_id/void                                 cancel a bill entered by mistake (stock is taken back)
//   GET  /purchases/reorder-suggestions                           low-stock items with the last supplier and cost
import { serveFunction, HttpError, readBody, optString, optUrl, isUuid, json, dbError, reqNumber } from "../_shared/http.ts";
import { getCaller, requireBusiness, need } from "../_shared/auth.ts";
import { auditLog } from "../_shared/audit.ts";
import { resolvePeriod } from "../_shared/dates.ts";

// deno-lint-ignore no-explicit-any
type Row = Record<string, any>;
const COLS = "purchase_id,bill_id,product_id,supplier_name,quantity,cost_price,purchased_at,note,bill_image_url,voided_at,products(name,unit)";
const r2 = (n: number) => Math.round(n * 100) / 100;

function groupBills(rows: Row[]) {
  const bills = new Map<string, Row>();
  for (const r of rows) {
    let b = bills.get(r.bill_id);
    if (!b) {
      b = { bill_id: r.bill_id, supplier: r.supplier_name, purchased_at: r.purchased_at, note: r.note, bill_image_url: r.bill_image_url, voided: !!r.voided_at, total_cost: 0, items: [] };
      bills.set(r.bill_id, b);
    }
    b.items.push({ product_id: r.product_id, name: r.products?.name, unit: r.products?.unit, quantity: Number(r.quantity), cost_price: Number(r.cost_price) });
    b.total_cost = r2(b.total_cost + Number(r.quantity) * Number(r.cost_price));
  }
  return [...bills.values()].sort((a, b) => String(b.purchased_at).localeCompare(String(a.purchased_at)));
}

serveFunction("purchases", async (req, route) => {
  const c = await getCaller(req);
  const biz = await requireBusiness(c);
  const [id, action] = route.segs;
  const m = route.method;

  if (!id && m === "POST") {
    await need(c, "purchase_history", "create");
    const b = await readBody(req);
    if (!Array.isArray(b.items) || !b.items.length) throw new HttpError("items must be a non-empty list");
    // deno-lint-ignore no-explicit-any
    const items = (b.items as any[]).map((x, i) => {
      const o = x && typeof x === "object" ? x as Record<string, unknown> : {};
      if (typeof o.product_id !== "string" || !isUuid(o.product_id)) throw new HttpError(`items[${i}].product_id is not valid`);
      return { product_id: o.product_id, quantity: reqNumber(o, "quantity", 0.01, 100000), cost_price: reqNumber(o, "cost_price", 0, 10_000_000) };
    });
    let at: string | null = null;
    if (b.purchased_at) { const t = Date.parse(String(b.purchased_at)); if (Number.isNaN(t)) throw new HttpError("purchased_at is not a valid date"); at = new Date(t).toISOString(); }
    const method = optString(b, "cost_method", 10) ?? "average";
    const supplier = optString(b, "supplier_name", 120);
    const { data, error } = await c.db.rpc("record_purchase", {
      p_items: items, p_supplier: supplier ?? null, p_purchased_at: at, p_bill_image_url: optUrl(b, "bill_image_url") ?? null,
      p_note: optString(b, "note", 300) ?? null, p_cost_method: method,
    });
    if (error) throw dbError(error);
    await auditLog(c.admin, { storeId: biz.storeId, businessUserId: biz.businessUserId, entity: "purchase_history", entityId: data.bill_id,
      action: `record_purchase: ${items.length} item(s), total ${data.total_cost}${supplier ? ` from ${supplier}` : ""}` });
    return json(data, 201);
  }

  if (!id && m === "GET") {
    await need(c, "purchase_history", "view");
    const { from, to, fromISO, toISO } = resolvePeriod(route.query, "30d");
    let q = c.db.from("purchase_history").select(COLS).eq("store_id", biz.storeId)
      .gte("purchased_at", fromISO).lt("purchased_at", toISO).order("purchased_at", { ascending: false }).limit(1000);
    const supplier = (route.query.get("supplier") ?? "").trim();
    if (supplier) q = q.ilike("supplier_name", `%${supplier.replace(/[\\%_]/g, (x) => "\\" + x)}%`);
    const pid = route.query.get("product_id");
    if (pid) { if (!isUuid(pid)) throw new HttpError("product_id is not valid"); q = q.eq("product_id", pid); }
    const { data, error } = await q;
    if (error) throw new HttpError(error.message, 500);
    const bills = groupBills((data ?? []) as Row[]).slice(0, 100);
    return { from, to, bills, total_spent: r2(bills.filter((x) => !x.voided).reduce((s, x) => s + x.total_cost, 0)) };
  }

  if (id === "reorder-suggestions" && m === "GET") {
    await need(c, "inventory", "view");
    await need(c, "purchase_history", "view");
    const { data: inv, error } = await c.db.from("inventory").select("product_id,quantity,low_stock_level,price,cost_price,products!inner(name,unit)").eq("store_id", biz.storeId).limit(2000);
    if (error) throw new HttpError(error.message, 500);
    const low = ((inv ?? []) as Row[]).filter((r) => Number(r.quantity) <= Number(r.low_stock_level));
    const last = new Map<string, Row>();
    if (low.length) {
      const { data: ph } = await c.db.from("purchase_history").select("product_id,supplier_name,cost_price,purchased_at")
        .eq("store_id", biz.storeId).is("voided_at", null).in("product_id", low.map((r) => r.product_id)).order("purchased_at", { ascending: false }).limit(2000);
      ((ph ?? []) as Row[]).forEach((r) => { if (!last.has(r.product_id)) last.set(r.product_id, r); });
    }
    const suggestions = low.map((r) => {
      const qty = Number(r.quantity), lowLevel = Number(r.low_stock_level), lp = last.get(r.product_id);
      return {
        product_id: r.product_id, name: r.products.name, unit: r.products.unit, quantity: qty, low_stock_level: lowLevel,
        suggested_quantity: Math.max(r2(lowLevel * 2 - qty), 1),   // enough to reach twice the low-stock level
        last_supplier: lp?.supplier_name ?? null, last_cost_price: lp ? Number(lp.cost_price) : null, last_purchased_at: lp?.purchased_at ?? null,
      };
    }).sort((a, b) => a.quantity - b.quantity);
    return { count: suggestions.length, suggestions };
  }

  if (id && isUuid(id)) {
    if (!action && m === "GET") {
      await need(c, "purchase_history", "view");
      const { data, error } = await c.db.from("purchase_history").select(COLS).eq("store_id", biz.storeId).eq("bill_id", id);
      if (error) throw new HttpError(error.message, 500);
      if (!data?.length) throw new HttpError("Bill not found", 404);
      return { bill: groupBills(data as Row[])[0] };
    }
    if (action === "void" && m === "POST") {
      const { data, error } = await c.db.rpc("void_purchase", { p_bill_id: id });
      if (error) throw dbError(error);
      await auditLog(c.admin, { storeId: biz.storeId, businessUserId: biz.businessUserId, entity: "purchase_history", entityId: id, action: `void_purchase: ${data.lines_cancelled} line(s) cancelled` });
      return { ...data, note: "Stock was taken back. The cost price of the products was not changed." };
    }
  }
  throw new HttpError("Not found", 404);
});

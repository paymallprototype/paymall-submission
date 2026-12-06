// Sales, stock and purchase reports for the store (owner only by default). Routes:
//   GET /reports/summary?period=today|yesterday|week|30d|month   (or ?from=2026-12-01&to=2026-12-31)
//   GET /reports/daily?period=...            revenue and profit per day
//   GET /reports/top-products?period=...&by=revenue|profit|quantity&limit=10
//   GET /reports/stock                       stock value, low and out-of-stock counts, items that are not selling
//   GET /reports/purchases?period=...        what was spent on wholesalers
import { serveFunction, HttpError, dbError } from "../_shared/http.ts";
import { getCaller, requireBusiness } from "../_shared/auth.ts";
import { resolvePeriod } from "../_shared/dates.ts";

serveFunction("reports", async (req, route) => {
  const c = await getCaller(req);
  await requireBusiness(c);
  const [area, extra] = route.segs;
  if (route.method !== "GET" || extra) throw new HttpError("Not found", 404);

  const call = async (fn: string, args: Record<string, unknown>) => {
    const { data, error } = await c.db.rpc(fn, args);
    if (error) throw dbError(error);
    return data;
  };

  if (area === "stock") return await call("report_stock", {});
  const p = resolvePeriod(route.query);
  const range = { p_from: p.fromISO, p_to: p.toISO };
  const period = { from_date: p.from, to_date: p.to };

  if (area === "summary") return { ...period, ...(await call("report_summary", range)) };
  if (area === "daily") return { ...period, days: await call("report_daily", range) };
  if (area === "top-products") {
    const limit = Math.min(Math.max(Number(route.query.get("limit")) || 10, 1), 50);
    return { ...period, products: await call("report_top_products", { ...range, p_by: route.query.get("by") ?? "revenue", p_limit: limit }) };
  }
  if (area === "purchases") return { ...period, ...(await call("report_purchases", range)) };
  throw new HttpError("Not found", 404);
});

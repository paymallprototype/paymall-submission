// Platform reports (no store cost or profit is shown here):
//   GET /reports/overview?period=   GET /reports/stores?period=   GET /reports/voice?period=30d
import { HttpError, dbError } from "../_shared/http.ts";
import { resolvePeriod } from "../_shared/dates.ts";
import type { Handler } from "./context.ts";

export const reports: Handler = async ({ c }, _req, route) => {
  const [area, which] = route.segs;
  if (area !== "reports" || route.method !== "GET") return undefined;
  const fn = { overview: "platform_overview", stores: "platform_store_report", voice: "platform_voice_report" }[which ?? ""];
  if (!fn) throw new HttpError("Not found", 404);
  const p = resolvePeriod(route.query, which === "voice" ? "30d" : "today");
  const { data, error } = await c.db.rpc(fn, { p_from: p.fromISO, p_to: p.toISO });
  if (error) throw dbError(error);
  return { from_date: p.from, to_date: p.to, ...(which === "stores" ? { stores: data } : data) };
};

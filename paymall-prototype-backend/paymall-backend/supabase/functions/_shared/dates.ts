// Dates in India time (IST). Reports and lists use whole IST days.
import { HttpError } from "./http.ts";

const IST = 5.5 * 3600e3;
export const istToday = () => new Date(Date.now() + IST).toISOString().slice(0, 10);
export const addDays = (d: string, n: number) => new Date(Date.parse(d + "T00:00:00Z") + n * 864e5).toISOString().slice(0, 10);
const startOf = (d: string) => new Date(`${d}T00:00:00+05:30`).toISOString();
const valid = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(`${d}T00:00:00+05:30`));

/** from/to (YYYY-MM-DD, inclusive) or period = today | yesterday | week | month | 30d. Returns the range as exact timestamps. */
export function resolvePeriod(q: URLSearchParams, fallback = "today") {
  const today = istToday();
  let from: string, to: string;
  if (q.get("from")) {
    from = q.get("from")!; to = q.get("to") ?? from;
    if (!valid(from) || !valid(to)) throw new HttpError("from and to must be dates like 2026-12-31");
    if (to < from) throw new HttpError("to cannot be before from");
  } else {
    switch (q.get("period") ?? fallback) {
      case "today": from = to = today; break;
      case "yesterday": from = to = addDays(today, -1); break;
      case "week": from = addDays(today, -6); to = today; break;
      case "30d": from = addDays(today, -29); to = today; break;
      case "month": from = today.slice(0, 8) + "01"; to = today; break;
      default: throw new HttpError("period must be today, yesterday, week, 30d or month");
    }
  }
  return { from, to, fromISO: startOf(from), toISO: startOf(addDays(to, 1)) };
}

// Small helpers shared by the Edge Functions: replies, errors, routing and input checks.

export const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
};

export const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

/** An error whose message is safe to show to the person using the app. */
export class HttpError extends Error {
  status: number;
  extra?: Record<string, unknown>; // extra fields returned next to the message (for example a list of matches)
  constructor(message: string, status = 400, extra?: Record<string, unknown>) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

export type Route = { method: string; segs: string[]; query: URLSearchParams };

/** Splits /functions/v1/<fn>/a/b into ["a","b"]. */
export function parseRoute(req: Request, fn: string): Route {
  const url = new URL(req.url);
  const marker = "/" + fn;
  const i = url.pathname.indexOf(marker);
  const rest = i >= 0 ? url.pathname.slice(i + marker.length) : url.pathname;
  return { method: req.method, segs: rest.split("/").filter(Boolean), query: url.searchParams };
}

export async function readBody(req: Request): Promise<Record<string, unknown>> {
  try {
    const b = await req.json();
    return b && typeof b === "object" && !Array.isArray(b) ? b as Record<string, unknown> : {};
  } catch {
    return {};
  }
}

/** Wraps a handler: CORS, JSON replies, and safe error messages. */
export function serveFunction(fn: string, handler: (req: Request, route: Route) => Promise<unknown>) {
  Deno.serve(async (req) => {
    if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
    try {
      const result = await handler(req, parseRoute(req, fn));
      return result instanceof Response ? result : json(result);
    } catch (e) {
      if (e instanceof HttpError) return json({ error: e.message, ...(e.extra ?? {}) }, e.status);
      console.error(fn, e);
      return json({ error: "Something went wrong on the server." }, 500);
    }
  });
}

// ---------- input checks ----------
export const isUuid = (s: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);

export function reqString(body: Record<string, unknown>, key: string, max = 200): string {
  const v = body[key];
  if (typeof v !== "string" || !v.trim()) throw new HttpError(`${key} is required`);
  if (v.length > max) throw new HttpError(`${key} is too long`);
  return v.trim();
}

export function optString(body: Record<string, unknown>, key: string, max = 200): string | undefined {
  const v = body[key];
  if (v === undefined || v === null || v === "") return undefined;
  if (typeof v !== "string") throw new HttpError(`${key} must be text`);
  if (v.length > max) throw new HttpError(`${key} is too long`);
  return v.trim();
}

export function reqEmail(body: Record<string, unknown>, key = "email"): string {
  const v = reqString(body, key, 254).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) throw new HttpError("Enter a valid email address");
  return v;
}

export const UNITS = ["pcs", "kg", "g", "ltr", "ml"];

export function optNumber(body: Record<string, unknown>, key: string, min = 0, max = 10_000_000): number | undefined {
  const v = body[key];
  if (v === undefined || v === null || v === "") return undefined;
  const n = typeof v === "number" ? v : Number(v);
  if (!Number.isFinite(n)) throw new HttpError(`${key} must be a number`);
  if (n < min || n > max) throw new HttpError(`${key} must be between ${min} and ${max}`);
  return Math.round(n * 100) / 100;
}

export function reqNumber(body: Record<string, unknown>, key: string, min = 0, max = 10_000_000): number {
  const n = optNumber(body, key, min, max);
  if (n === undefined) throw new HttpError(`${key} is required`);
  return n;
}

export function optUnit(body: Record<string, unknown>, key = "unit"): string | undefined {
  const v = optString(body, key, 10);
  if (v === undefined) return undefined;
  const u = v.toLowerCase();
  if (!UNITS.includes(u)) throw new HttpError(`${key} must be one of ${UNITS.join(", ")}`);
  return u;
}

export function optBarcode(body: Record<string, unknown>, key = "barcode"): string | undefined {
  const v = optString(body, key, 32);
  if (v === undefined) return undefined;
  if (!/^[A-Za-z0-9-]{4,32}$/.test(v)) throw new HttpError("barcode must be 4 to 32 letters, digits or dashes");
  return v;
}

export function optUrl(body: Record<string, unknown>, key: string): string | undefined {
  const v = optString(body, key, 500);
  if (v === undefined) return undefined;
  if (!/^https?:\/\/\S+$/i.test(v)) throw new HttpError(`${key} must be a web address starting with http:// or https://`);
  return v;
}

/** Turns a database error (for example from a SQL function) into a clear reply. */
export function dbError(error: { message: string; code?: string }): HttpError {
  const m = error.message;
  if (error.code === "42501") return new HttpError("You are not allowed to do that.", 403);
  if (error.code === "P0001") {
    if (/not found/i.test(m)) return new HttpError(m, 404);
    if (/^no permission|no active store|master admin only|account is blocked/i.test(m)) return new HttpError(m, 403);
    if (/cancelled|already|only unpaid|only a paid|expired|still in use|at least one/i.test(m)) return new HttpError(m, 409);
    return new HttpError(m, 400);
  }
  console.error("database error:", m);
  return new HttpError("Something went wrong on the server.", 500);
}

// agent-tools: PayMall owner/staff agent tools (Supabase Edge Function)
// Request:  POST { "tool": "find_products", "args": { "query": "maggi" } }
// Writes are two-step: 1st call returns a preview + confirmation_token,
// 2nd call (same args + confirmation_token) makes the change.
import { createClient } from "npm:@supabase/supabase-js@2";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

class ToolError extends Error {
  status: number;
  constructor(msg: string, status = 400) { super(msg); this.status = status; }
}

const r2 = (n: number) => Math.round(n * 100) / 100;
// deno-lint-ignore no-explicit-any
const must = (res: any): any => { if (res.error) throw new ToolError(res.error.message, 500); return res.data; };

// ---------- dates (India time) ----------
const IST = 5.5 * 3600e3;
const istDate = (offset = 0) => new Date(Date.now() + IST + offset * 864e5).toISOString().slice(0, 10);
const toIST = (iso: string | null) =>
  iso ? new Date(Date.parse(iso) + IST).toISOString().replace("T", " ").slice(0, 16) + " IST" : null;

function resolveDate(s: string): string {
  const v = String(s).trim().toLowerCase();
  if (v === "today") return istDate(0);
  if (v === "yesterday") return istDate(-1);
  if (v === "tomorrow") return istDate(1);
  if (/^\d{4}-\d{2}-\d{2}$/.test(v) && !isNaN(Date.parse(`${v}T00:00:00+05:30`))) return v;
  throw new ToolError(`Invalid date "${s}". Use today, yesterday, tomorrow or YYYY-MM-DD.`);
}
function dayRange(from: string, to?: string) {
  const f = resolveDate(from), t = resolveDate(to ?? from);
  const start = new Date(`${f}T00:00:00+05:30`);
  const end = new Date(new Date(`${t}T00:00:00+05:30`).getTime() + 864e5);
  return { from: f, to: t, startISO: start.toISOString(), endISO: end.toISOString() };
}

// ---------- fuzzy name matching ----------
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9\u0900-\u097f ]/g, " ").replace(/\s+/g, " ").trim();
function lev(a: string, b: string): number {
  const m = a.length, n = b.length;
  const d: number[][] = Array.from({ length: m + 1 }, (_, i) => [i, ...Array(n).fill(0)]);
  for (let j = 1; j <= n; j++) d[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[m][n];
}
const tokSim = (a: string, b: string) => {
  if (a === b) return 1;
  if (Math.min(a.length, b.length) >= 3 && (a.startsWith(b) || b.startsWith(a))) return 0.9;
  return 1 - lev(a, b) / Math.max(a.length, b.length);
};
function nameScore(query: string, name: string): number {
  const q = norm(query), n = norm(name ?? "");
  if (!q || !n) return 0;
  if (q === n) return 1.1;
  const nt = n.split(" ");
  let sum = 0;
  const qt = q.split(" ");
  for (const t of qt) sum += Math.max(...nt.map((x) => tokSim(t, x)));
  return sum / qt.length;
}

const PRICE_WORDS = new Set(["rs", "rupees", "rupee", "rupaye", "inr"]);
// deno-lint-ignore no-explicit-any
function searchProducts(products: any[], query: string): { p: any; score: number }[] {
  const toks = norm(query).split(" ").filter(Boolean);
  const hints = toks.filter((t) => /^\d+$/.test(t)).map(Number);
  const words = toks.filter((t) => !/^\d+$/.test(t) && !PRICE_WORDS.has(t));
  if (!words.length) return [];
  const q = words.join(" ");
  let scored = products.map((p) => ({ p, score: nameScore(q, p.name) })).filter((x) => x.score >= 0.7);
  if (hints.length) {
    const byPrice = scored.filter((x) => hints.includes(Number(x.p.price)));
    if (byPrice.length) scored = byPrice;
  }
  return scored.sort((a, b) => b.score - a.score);
}
// deno-lint-ignore no-explicit-any
function resolve(products: any[], query: string, priceHint?: number): any {
  let m = searchProducts(products, query);
  if (!m.length) return { notFound: true };
  if (priceHint != null && m.length > 1) {
    const f = m.filter((x) => Number(x.p.price) === Number(priceHint));
    if (f.length) m = f;
  }
  if (m.length === 1 || m[0].score - m[1].score >= 0.15) return { product: m[0].p };
  return { options: m.slice(0, 5).map((x) => x.p) };
}

// ---------- context, permissions, audit ----------
// deno-lint-ignore no-explicit-any
type Ctx = { db: any; admin: any; userId: string; businessUserId: string; storeId: string };

async function getCtx(req: Request): Promise<Ctx> {
  const auth = req.headers.get("Authorization") ?? "";
  if (!auth.startsWith("Bearer ")) throw new ToolError("Missing login token", 401);
  const url = Deno.env.get("SUPABASE_URL")!;
  // db: acts as the logged-in user, so row-level security applies
  const db = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: auth } } });
  // admin: bypasses security rules; only used for audit_logs and for customer/cart lookups, always filtered by store
  const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const { data: { user }, error } = await db.auth.getUser(auth.slice(7));
  if (error || !user) throw new ToolError("Invalid login", 401);
  const { data: bu } = await db.from("business_users").select("business_user_id,store_id").eq("auth_user_id", user.id).maybeSingle();
  if (!bu) throw new ToolError("This account is not a business user", 403);
  return { db, admin, userId: user.id, businessUserId: bu.business_user_id, storeId: bu.store_id };
}
async function need(ctx: Ctx, resource: string, action: string) {
  const { data } = await ctx.db.rpc("has_permission", { p_resource: resource, p_action: action });
  if (!data) throw new ToolError(`No permission to ${action} ${resource}`, 403);
}
async function audit(ctx: Ctx, action: string, entity: string, entityId: string, details?: unknown, batchId?: string) {
  await ctx.admin.from("audit_logs").insert({
    store_id: ctx.storeId, actor_type: "agent", actor_id: ctx.businessUserId, action, entity, entity_id: entityId,
    details: details ?? null, batch_id: batchId ?? null,
  });
}

// ---------- confirmation tokens (signed, expire in 2 minutes) ----------
async function hmac(data: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", enc.encode(Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(data));
  return btoa(String.fromCharCode(...new Uint8Array(sig)));
}
async function makeToken(ctx: Ctx, tool: string, plan: unknown) {
  const exp = Date.now() + 120000;
  return `${exp}.${await hmac(`${ctx.userId}|${tool}|${exp}|${JSON.stringify(plan)}`)}`;
}
async function checkToken(ctx: Ctx, tool: string, plan: unknown, token: string) {
  const i = token.indexOf(".");
  const exp = Number(token.slice(0, i)), sig = token.slice(i + 1);
  if (!exp || Date.now() > exp || sig !== await hmac(`${ctx.userId}|${tool}|${exp}|${JSON.stringify(plan)}`)) {
    throw new ToolError("Confirmation expired or details changed. Ask the owner again.", 409);
  }
}

// ---------- product helpers ----------
// deno-lint-ignore no-explicit-any
const stockOf = (p: any) => Number(p.quantity);
// deno-lint-ignore no-explicit-any
const lowOf = (p: any) => Number(p.low_stock_level);
// deno-lint-ignore no-explicit-any
const brief = (p: any) => ({ name: p.name, price: Number(p.price), unit: p.unit, stock: stockOf(p), category: p.category });

// A store's catalog = that store's inventory rows (price, cost, stock) joined to the shared products table.
async function loadProducts(ctx: Ctx) {
  const rows: any[] = must(await ctx.db.from("inventory") // deno-lint-ignore no-explicit-any
    .select("product_id,price,cost_price,quantity,low_stock_level,products(name,unit,category)")
    .eq("store_id", ctx.storeId).limit(2000));
  return rows.map((r) => ({
    product_id: r.product_id, name: r.products?.name ?? "", unit: r.products?.unit ?? "pcs", category: r.products?.category,
    price: Number(r.price), cost_price: r.cost_price == null ? null : Number(r.cost_price),
    quantity: Number(r.quantity), low_stock_level: Number(r.low_stock_level),
  })).sort((a, b) => a.name.localeCompare(b.name));
}

// ---------- READ TOOLS ----------
// deno-lint-ignore no-explicit-any
async function find_products(ctx: Ctx, a: any) {
  await need(ctx, "inventory", "view");
  const all = await loadProducts(ctx);
  if (a.query) {
    const m = searchProducts(all, String(a.query));
    return { count: m.length, matches: m.slice(0, 10).map((x) => brief(x.p)) };
  }
  const limit = Math.min(Number(a.limit) || 20, 50), offset = Number(a.offset) || 0;
  return {
    total: all.length, offset, has_more: offset + limit < all.length,
    products: all.slice(offset, offset + limit).map(brief),
  };
}

// deno-lint-ignore no-explicit-any
async function list_low_stock(ctx: Ctx, _a: any) {
  await need(ctx, "inventory", "view");
  const all = await loadProducts(ctx);
  const low = all.filter((p) => stockOf(p) <= lowOf(p)).sort((x, y) => stockOf(x) - stockOf(y));
  return { count: low.length, items: low.map((p) => ({ name: p.name, unit: p.unit, stock: stockOf(p), low_stock_level: lowOf(p) })) };
}

// deno-lint-ignore no-explicit-any
async function get_sales_summary(ctx: Ctx, a: any) {
  const r = dayRange(a.from ?? "today", a.to);
  // the same report the admin panel uses: counts orders by payment time, leaves out refunded orders, owner only
  const { data, error } = await ctx.db.rpc("report_summary", { p_from: r.startISO, p_to: r.endISO });
  if (error) throw new ToolError(/permission/i.test(error.message) ? "Only the owner can see sales and profit." : error.message, /permission/i.test(error.message) ? 403 : 500);
  return {
    from: r.from, to: r.to, orders: data.orders, revenue: data.revenue, profit: data.profit,
    average_order_value: data.average_order_value, items_without_cost_price: data.items_without_cost,
    refunded_amount: data.refunds.amount, pending_orders: data.pending.orders, pending_amount: data.pending.amount,
  };
}

// deno-lint-ignore no-explicit-any
async function list_orders(ctx: Ctx, a: any) {
  await need(ctx, "orders", "view");
  const status = a.status ?? "pending";
  const col = a.date_type === "pickup" ? "pickup_at" : "created_at";
  // deno-lint-ignore no-explicit-any
  let q: any = ctx.db.from("orders")
    .select("order_id,customer_id,status,total_amount,fulfilment_type,created_at,pickup_at")
    .eq("store_id", ctx.storeId).order(col, { ascending: false }).limit(50);
  if (status !== "any") q = q.eq("status", status);
  if (a.from) { const r = dayRange(a.from, a.to); q = q.gte(col, r.startISO).lt(col, r.endISO); }
  const rows: any[] = must(await q); // deno-lint-ignore no-explicit-any
  const ids = [...new Set(rows.map((o) => o.customer_id))];
  const cust: any[] = ids.length ? must(await ctx.admin.from("customers").select("customer_id,name").in("customer_id", ids)) : []; // deno-lint-ignore no-explicit-any
  const nameOf = new Map(cust.map((c) => [c.customer_id, c.name]));
  return {
    count: rows.length,
    orders: rows.map((o) => ({
      order_id: o.order_id, customer_name: nameOf.get(o.customer_id) ?? "Unknown", status: o.status,
      total: Number(o.total_amount), type: o.fulfilment_type, placed_at: toIST(o.created_at), pickup_at: toIST(o.pickup_at),
    })),
  };
}

// deno-lint-ignore no-explicit-any
async function get_customer_bill(ctx: Ctx, a: any) {
  await need(ctx, "orders", "view");
  await need(ctx, "carts", "view");
  const [carts, orders]: any[][] = await Promise.all([ // deno-lint-ignore no-explicit-any
    ctx.admin.from("carts").select("cart_id,customer_id").eq("store_id", ctx.storeId).eq("status", "open").then(must),
    ctx.admin.from("orders").select("order_id,customer_id,total_amount").eq("store_id", ctx.storeId).eq("status", "pending").then(must),
  ]);
  const ids = [...new Set([...carts.map((c) => c.customer_id), ...orders.map((o) => o.customer_id)])];
  if (!ids.length) return { found: false, message: "No unpaid cart or pending order at this store right now." };
  const custs: any[] = must(await ctx.admin.from("customers").select("customer_id,name,phone").in("customer_id", ids)); // deno-lint-ignore no-explicit-any
  const m = custs.map((c) => ({ c, score: nameScore(String(a.customer_name ?? ""), c.name) }))
    .filter((x) => x.score >= 0.7).sort((x, y) => y.score - x.score);
  if (!m.length) return { found: false, message: "No unpaid customer matches that name.", unpaid_customers: custs.slice(0, 10).map((c) => c.name) };
  if (m.length > 1 && m[0].score - m[1].score < 0.15) {
    return { found: false, needs_clarification: true, options: m.slice(0, 5).map((x) => ({ name: x.c.name, phone_last4: String(x.c.phone ?? "").slice(-4) })) };
  }
  const cid = m[0].c.customer_id;
  const bills = [];
  for (const o of orders.filter((x) => x.customer_id === cid)) {
    const items: any[] = must(await ctx.admin.from("order_items").select("quantity,unit_price,products(name,unit)").eq("order_id", o.order_id)); // deno-lint-ignore no-explicit-any
    bills.push({
      type: "pending_order", id: o.order_id, total: Number(o.total_amount),
      lines: items.map((i) => ({ name: i.products?.name, quantity: Number(i.quantity), unit: i.products?.unit, price: Number(i.unit_price), line_total: r2(i.quantity * i.unit_price) })),
    });
  }
  for (const c of carts.filter((x) => x.customer_id === cid)) {
    const items: any[] = must(await ctx.admin.from("cart_items").select("product_id,quantity,products(name,unit)").eq("cart_id", c.cart_id)); // deno-lint-ignore no-explicit-any
    const pids = items.map((i) => i.product_id);
    const prices: any[] = pids.length ? must(await ctx.admin.from("inventory").select("product_id,price").eq("store_id", ctx.storeId).in("product_id", pids)) : []; // deno-lint-ignore no-explicit-any
    const priceOf = new Map(prices.map((x) => [x.product_id, Number(x.price)]));
    const lines = items.map((i) => {
      const price = priceOf.get(i.product_id);
      return { name: i.products?.name, quantity: Number(i.quantity), unit: i.products?.unit, price: price ?? 0, line_total: r2(i.quantity * (price ?? 0)), ...(price === undefined ? { not_sold_in_this_store: true } : {}) };
    });
    bills.push({ type: "open_cart", id: c.cart_id, total: r2(lines.reduce((s, l) => s + l.line_total, 0)), lines });
  }
  return {
    found: true, customer: m[0].c.name, bills,
    amount_to_pay: bills.length === 1 ? bills[0].total : null,
    note: bills.length > 1 ? "Customer has more than one unpaid bill. Ask the owner which one to take." : undefined,
  };
}

// deno-lint-ignore no-explicit-any
async function calculate_total(_ctx: Ctx, a: any) {
  const nums = (Array.isArray(a.numbers) ? a.numbers : []).map(Number);
  if (!nums.length || nums.length > 200 || nums.some((n: number) => !Number.isFinite(n))) throw new ToolError("Give a list of numbers.");
  const cents = nums.reduce((s: number, n: number) => s + Math.round(n * 100), 0);
  return { count: nums.length, numbers: nums, total: cents / 100 };
}

const UNIT_ALIAS: Record<string, string> = {
  kg: "kg", kgs: "kg", kilo: "kg", kilogram: "kg", kilograms: "kg", g: "g", gm: "g", gram: "g", grams: "g",
  l: "ltr", ltr: "ltr", litre: "ltr", liter: "ltr", litres: "ltr", liters: "ltr", ml: "ml",
  pcs: "pcs", pc: "pcs", piece: "pcs", pieces: "pcs", packet: "pcs", packets: "pcs", pack: "pcs", packs: "pcs",
};
const normUnit = (u?: string) => (u ? UNIT_ALIAS[String(u).toLowerCase().replace(/\./g, "").trim()] ?? null : null);
function convert(q: number, from: string, to: string): number | null {
  if (from === to) return q;
  if (from === "g" && to === "kg") return q / 1000;
  if (from === "kg" && to === "g") return q * 1000;
  if (from === "ml" && to === "ltr") return q / 1000;
  if (from === "ltr" && to === "ml") return q * 1000;
  return null;
}

// deno-lint-ignore no-explicit-any
async function calculate_bill(ctx: Ctx, a: any) {
  await need(ctx, "inventory", "view");
  const items: any[] = Array.isArray(a.items) ? a.items : []; // deno-lint-ignore no-explicit-any
  if (!items.length) throw new ToolError("items is required");
  const all = await loadProducts(ctx);
  let cents = 0, complete = true;
  const lines = items.map((it) => {
    const requested = `${it.quantity ?? ""} ${it.unit ?? ""} ${it.product ?? ""}`.replace(/\s+/g, " ").trim();
    const r = resolve(all, String(it.product ?? ""));
    if (r.notFound) { complete = false; return { requested, error: "No product matched" }; }
    if (r.options) { complete = false; return { requested, needs_clarification: true, options: r.options.map(brief) }; }
    const p = r.product, pu = normUnit(p.unit) ?? "pcs";
    const iu = it.unit ? normUnit(it.unit) : pu;
    const qty = Number(it.quantity);
    const conv = iu && Number.isFinite(qty) && qty > 0 ? convert(qty, iu, pu) : null;
    if (conv == null) { complete = false; return { requested, product: p.name, error: `Cannot convert "${it.unit ?? ""}" to ${p.unit}` }; }
    const line = Math.round(Number(p.price) * conv * 100);
    cents += line;
    return { requested, product: p.name, quantity: r2(conv), unit: p.unit, price: Number(p.price), line_total: line / 100 };
  });
  return complete ? { complete, lines, total: cents / 100 } : { complete, lines, subtotal_of_resolved_lines: cents / 100, note: "Fix the unresolved lines before giving a final total." };
}

// ---------- WRITE TOOLS (two-step) ----------
// deno-lint-ignore no-explicit-any
async function update_price(ctx: Ctx, a: any, token?: string) {
  await need(ctx, "inventory", "update");
  const np = Number(a.new_price);
  if (!Number.isFinite(np) || np < 0) throw new ToolError("new_price must be a number, 0 or more");
  const all = await loadProducts(ctx);
  const r = resolve(all, String(a.product ?? ""), a.old_price);
  if (r.notFound) return { done: false, error: "No product matched that name" };
  if (r.options) return { done: false, needs_clarification: true, options: r.options.map(brief) };
  const p = r.product, cur = Number(p.price);
  if (a.old_price != null && r2(Number(a.old_price)) !== r2(cur)) {
    return { done: false, mismatch: true, current_price: cur, message: `Current price of ${p.name} is ${cur}, not ${a.old_price}.` };
  }
  const plan = { product_id: p.product_id, from: cur, to: r2(np) };
  if (plan.from === plan.to) return { done: false, message: `${p.name} is already ₹${cur}.` };
  if (!token) {
    return { done: false, needs_confirmation: true, preview: `Change price of ${p.name} from ₹${cur} to ₹${plan.to}?`, confirmation_token: await makeToken(ctx, "update_price", plan) };
  }
  await checkToken(ctx, "update_price", plan, token);
  const rows: any[] = must(await ctx.db.from("inventory").update({ price: plan.to, updated_at: new Date().toISOString() }) // deno-lint-ignore no-explicit-any
    .eq("product_id", p.product_id).eq("store_id", ctx.storeId).select("product_id"));
  if (!rows.length) throw new ToolError("Update was blocked by permissions", 403);
  await audit(ctx, `update_price ${p.name}: ${cur} -> ${plan.to}`, "inventory", p.product_id,
    { kind: "price", name: p.name, from: cur, to: plan.to }, crypto.randomUUID());
  return { done: true, message: `${p.name} price is now ₹${plan.to}.` };
}

// deno-lint-ignore no-explicit-any
async function update_stock(ctx: Ctx, a: any, token?: string) {
  await need(ctx, "inventory", "update");
  const items: any[] = Array.isArray(a.items) ? a.items : []; // deno-lint-ignore no-explicit-any
  if (!items.length) throw new ToolError("items is required");
  const all = await loadProducts(ctx);
  const plan: { product_id: string; name: string; from: number; to: number }[] = [];
  const problems: unknown[] = [];
  const seen = new Set<string>();
  for (const it of items) {
    const hasSet = it.set_quantity != null, hasAdd = it.add_quantity != null;
    if (hasSet === hasAdd) { problems.push({ product: it.product, error: "Give exactly one of set_quantity or add_quantity" }); continue; }
    const r = resolve(all, String(it.product ?? ""));
    if (r.notFound) { problems.push({ product: it.product, error: "No product matched" }); continue; }
    if (r.options) { problems.push({ product: it.product, needs_clarification: true, options: r.options.map(brief) }); continue; }
    const p = r.product, cur = stockOf(p);
    if (seen.has(p.product_id)) { problems.push({ product: p.name, error: "Listed twice" }); continue; }
    seen.add(p.product_id);
    if (it.old_quantity != null && Number(it.old_quantity) !== cur) {
      problems.push({ product: p.name, mismatch: true, current_stock: cur, message: `Current stock of ${p.name} is ${cur}, not ${it.old_quantity}.` });
      continue;
    }
    const next = hasSet ? Number(it.set_quantity) : cur + Number(it.add_quantity);
    if (!Number.isFinite(next) || next < 0) { problems.push({ product: p.name, error: "Resulting stock must be 0 or more" }); continue; }
    plan.push({ product_id: p.product_id, name: p.name, from: cur, to: r2(next) });
  }
  if (problems.length) return { done: false, problems, note: "Nothing was changed. Fix these and call again." };
  if (!token) {
    return {
      done: false, needs_confirmation: true,
      preview: "Update stock: " + plan.map((x) => `${x.name} ${x.from} → ${x.to}`).join("; ") + "?",
      confirmation_token: await makeToken(ctx, "update_stock", plan),
    };
  }
  await checkToken(ctx, "update_stock", plan, token);
  const now = new Date().toISOString();
  const failed: string[] = [];
  const batch = crypto.randomUUID();
  for (const x of plan) {
    const rows: any[] = must(await ctx.db.from("inventory").update({ quantity: x.to, updated_at: now }) // deno-lint-ignore no-explicit-any
      .eq("product_id", x.product_id).eq("store_id", ctx.storeId).select("product_id"));
    if (!rows.length) { failed.push(x.name); continue; }
    await audit(ctx, `update_stock ${x.name}: ${x.from} -> ${x.to}`, "inventory", x.product_id,
      { kind: "stock", name: x.name, from: x.from, to: x.to }, batch);
  }
  if (failed.length) throw new ToolError(`Could not update stock for: ${failed.join(", ")}. Other items may already be updated.`, 403);
  return { done: true, updated: plan.map((x) => ({ name: x.name, stock: x.to })) };
}

// deno-lint-ignore no-explicit-any
async function undo_last_action(ctx: Ctx, _a: any, token?: string) {
  await need(ctx, "inventory", "update");
  const since = new Date(Date.now() - 30 * 60e3).toISOString();
  // the latest price/stock change made by this user in the last 30 minutes that was not already undone
  const latest: any[] = must(await ctx.admin.from("audit_logs").select("log_id,batch_id") // deno-lint-ignore no-explicit-any
    .eq("store_id", ctx.storeId).eq("actor_id", ctx.businessUserId).is("undone_at", null).not("details", "is", null)
    .gte("created_at", since).order("created_at", { ascending: false }).limit(1));
  if (!latest.length) return { done: false, message: "Nothing to undo from the last 30 minutes." };
  // deno-lint-ignore no-explicit-any
  let q: any = ctx.admin.from("audit_logs").select("log_id,entity_id,details").eq("store_id", ctx.storeId).is("undone_at", null).not("details", "is", null);
  q = latest[0].batch_id ? q.eq("batch_id", latest[0].batch_id) : q.eq("log_id", latest[0].log_id);
  const rows: any[] = must(await q); // deno-lint-ignore no-explicit-any
  const inv: any[] = must(await ctx.db.from("inventory").select("product_id,price,quantity") // deno-lint-ignore no-explicit-any
    .eq("store_id", ctx.storeId).in("product_id", rows.map((r) => r.entity_id)));
  const nowOf = new Map(inv.map((x) => [x.product_id, x]));
  const plan: { log_id: string; product_id: string; kind: string; name: string; from: number; to: number }[] = [];
  const problems: unknown[] = [];
  for (const r of rows) {
    const d = r.details, cur = nowOf.get(r.entity_id);
    const current = cur ? Number(d.kind === "price" ? cur.price : cur.quantity) : null;
    if (current === null || r2(current) !== r2(Number(d.to))) {
      problems.push({ product: d.name, message: `${d.name} is now ${current}, not ${d.to}, so it was changed again after that action.` });
      continue;
    }
    plan.push({ log_id: r.log_id, product_id: r.entity_id, kind: d.kind, name: d.name, from: Number(d.to), to: Number(d.from) });
  }
  if (problems.length) return { done: false, problems, message: "Cannot undo safely because the values changed again." };
  if (!token) {
    const lines = plan.map((x) => x.kind === "price" ? `${x.name} price ₹${x.from} back to ₹${x.to}` : `${x.name} stock ${x.from} back to ${x.to}`);
    return { done: false, needs_confirmation: true, preview: "Undo: " + lines.join("; ") + "?", confirmation_token: await makeToken(ctx, "undo_last_action", plan) };
  }
  await checkToken(ctx, "undo_last_action", plan, token);
  const now = new Date().toISOString();
  for (const x of plan) {
    const rowsUpd: any[] = must(await ctx.db.from("inventory") // deno-lint-ignore no-explicit-any
      .update(x.kind === "price" ? { price: x.to, updated_at: now } : { quantity: x.to, updated_at: now })
      .eq("product_id", x.product_id).eq("store_id", ctx.storeId).select("product_id"));
    if (!rowsUpd.length) throw new ToolError(`Could not undo ${x.name}`, 403);
    await ctx.admin.from("audit_logs").update({ undone_at: now }).eq("log_id", x.log_id);
    await audit(ctx, `undo ${x.kind} ${x.name}: ${x.from} -> ${x.to}`, "inventory", x.product_id); // no details, so it cannot be undone again
  }
  return { done: true, message: "Undone: " + plan.map((x) => `${x.name} is back to ${x.kind === "price" ? "₹" : ""}${x.to}`).join(", ") };
}

// ---------- tool list for Gemini (GET returns this) ----------
const S = { type: "string" }, N = { type: "number" };
const TOKEN = { confirmation_token: { type: "string", description: "Only on the second call, after the owner says yes. Copy it from the first response." } };
const DECLARATIONS = [
  { name: "undo_last_action", description: "Undo the owner's latest price or stock change from the last 30 minutes. Two steps like update_price: the first call returns a preview to read back; after the owner confirms, confirm it.", parameters: { type: "object", properties: { ...TOKEN } } },
  { name: "find_products", description: "Price and stock of products. With query: match by name (may include price, e.g. 'Rs 15 Maggi'). Without query: list all products in pages.", parameters: { type: "object", properties: { query: S, limit: N, offset: N } } },
  { name: "list_low_stock", description: "Products at or below their low-stock level, with quantity left.", parameters: { type: "object", properties: {} } },
  { name: "get_sales_summary", description: "Revenue and profit of paid/completed orders. Dates: today, yesterday or YYYY-MM-DD (India time). Convert spoken dates like '10th Sept 2026' to 2026-09-10.", parameters: { type: "object", properties: { from: S, to: S }, required: ["from"] } },
  { name: "list_orders", description: "Orders by status (default pending) and date. date_type 'pickup' filters by pickup date (use for 'orders for tomorrow').", parameters: { type: "object", properties: { status: { type: "string", enum: ["pending", "paid", "completed", "cancelled", "any"] }, from: S, to: S, date_type: { type: "string", enum: ["created", "pickup"] } } } },
  { name: "get_customer_bill", description: "Amount a named customer must pay for their unpaid app cart or pending order at this store.", parameters: { type: "object", properties: { customer_name: S }, required: ["customer_name"] } },
  { name: "calculate_total", description: "Add a list of numbers exactly. Always use this instead of adding in your head.", parameters: { type: "object", properties: { numbers: { type: "array", items: N } }, required: ["numbers"] } },
  { name: "calculate_bill", description: "Price a list of products with quantity and unit (kg, g, ltr, ml, pcs). Does not save anything or change stock.", parameters: { type: "object", properties: { items: { type: "array", items: { type: "object", properties: { product: S, quantity: N, unit: S }, required: ["product", "quantity"] } } }, required: ["items"] } },
  { name: "update_price", description: "Change a product price. Two steps: first call returns a preview; after the owner confirms, call again with the same arguments plus confirmation_token. Pass old_price when the owner says 'from X to Y'.", parameters: { type: "object", properties: { product: S, old_price: N, new_price: N, ...TOKEN }, required: ["product", "new_price"] } },
  { name: "update_stock", description: "Set or increase stock of one or many products. Per item give set_quantity OR add_quantity (optionally old_quantity). Two steps like update_price.", parameters: { type: "object", properties: { items: { type: "array", items: { type: "object", properties: { product: S, set_quantity: N, add_quantity: N, old_quantity: N }, required: ["product"] } }, ...TOKEN }, required: ["items"] } },
];

// deno-lint-ignore no-explicit-any
const TOOLS: Record<string, (ctx: Ctx, a: any, token?: string) => Promise<unknown>> = {
  find_products, list_low_stock, get_sales_summary, list_orders, get_customer_bill,
  calculate_total, calculate_bill, update_price, update_stock, undo_last_action,
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  const t0 = performance.now();
  try {
    if (req.method === "GET") return json({ tools: DECLARATIONS });
    const body = await req.json();
    const fn = TOOLS[body.tool];
    if (!fn) throw new ToolError(`Unknown tool "${body.tool}"`);
    const ctx = await getCtx(req);
    const args = body.args ?? {};
    const result = await fn(ctx, args, body.confirmation_token ?? args.confirmation_token);
    return json({ ok: true, result, server_ms: Math.round(performance.now() - t0) });
  } catch (e) {
    const status = e instanceof ToolError ? e.status : 500;
    return json({ ok: false, error: (e as Error).message }, status);
  }
});

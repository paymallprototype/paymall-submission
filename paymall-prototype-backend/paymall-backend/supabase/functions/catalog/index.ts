// Catalog and inventory for a store. All routes need a business login (owner or staff).
//   GET    /catalog/items?q=&low_stock=true&limit=&offset=   this store's products with price, cost and stock
//   GET    /catalog/items/:product_id
//   POST   /catalog/items                  add an existing catalog product to this store
//   PATCH  /catalog/items/:product_id      change price, cost_price, low_stock_level, set_quantity or add_quantity
//   DELETE /catalog/items/:product_id      remove a product from this store
//   GET    /catalog/search?q=              search the shared catalog (to find a product to add)
//   GET    /catalog/lookup?barcode=        barcode lookup (catalog + this store's price and stock)
//   POST   /catalog/products               create a product (and optionally add it to this store)
//   PATCH  /catalog/products/:product_id   edit a product that only this store sells
//   POST   /catalog/import                 { rows: [...up to 500], dry_run? } bulk import
import {
  serveFunction, HttpError, readBody, reqString, optString, optNumber, reqNumber, optUnit, optBarcode, optUrl, isUuid, json,
} from "../_shared/http.ts";
import { getCaller, requireBusiness, need, type Caller, type Business } from "../_shared/auth.ts";
import { auditLog } from "../_shared/audit.ts";

// deno-lint-ignore no-explicit-any
type Row = Record<string, any>;
const ITEM_SELECT = "product_id,price,cost_price,quantity,low_stock_level,updated_at,products!inner(name,barcode,category,unit,image_url)";
const PRODUCT_COLS = "product_id,name,barcode,category,unit,image_url";
const likeEscape = (s: string) => s.replace(/[\\%_]/g, (m) => "\\" + m);
const r2 = (n: number) => Math.round(n * 100) / 100;

function itemOut(r: Row) {
  const qty = Number(r.quantity), low = Number(r.low_stock_level);
  return {
    product_id: r.product_id, name: r.products?.name, barcode: r.products?.barcode ?? null, category: r.products?.category ?? null,
    unit: r.products?.unit, image_url: r.products?.image_url ?? null,
    price: Number(r.price), cost_price: r.cost_price == null ? null : Number(r.cost_price),
    quantity: qty, low_stock_level: low, low_stock: qty <= low, updated_at: r.updated_at,
  };
}

async function getItem(c: Caller, biz: Business, pid: string) {
  const { data, error } = await c.db.from("inventory").select(ITEM_SELECT).eq("store_id", biz.storeId).eq("product_id", pid).maybeSingle();
  if (error) throw new HttpError(error.message, 500);
  return data as Row | null;
}

async function findByBarcode(c: Caller, barcode: string): Promise<Row | null> {
  const { data, error } = await c.db.from("products").select(PRODUCT_COLS).eq("barcode", barcode).maybeSingle();
  if (error) throw new HttpError(error.message, 500);
  return data as Row | null;
}

async function similarProducts(c: Caller, name: string, limit = 5) {
  const { data } = await c.db.rpc("catalog_search", { p_q: name, p_limit: limit });
  return ((data ?? []) as Row[]).filter((p) => Number(p.score) >= 0.6);
}

/** Price, cost, starting stock and low-stock level of a store item. */
function itemFields(body: Record<string, unknown>, priceRequired: boolean) {
  return {
    price: priceRequired ? reqNumber(body, "price") : optNumber(body, "price"),
    cost_price: optNumber(body, "cost_price"),
    quantity: optNumber(body, "quantity"),
    low_stock_level: optNumber(body, "low_stock_level"),
  };
}

async function insertItem(c: Caller, biz: Business, productId: string, f: { price?: number; cost_price?: number; quantity?: number; low_stock_level?: number }) {
  const { error } = await c.db.from("inventory").insert({
    product_id: productId, store_id: biz.storeId, price: f.price, cost_price: f.cost_price ?? null,
    quantity: f.quantity ?? 0, low_stock_level: f.low_stock_level ?? 5,
  });
  if (!error) return;
  if (error.code === "23505") throw new HttpError("This product is already in your store.", 409);
  if (error.code === "42501") throw new HttpError("You do not have permission to add products to the store.", 403);
  throw new HttpError(error.message, 400);
}

// ---------- items ----------
async function listItems(c: Caller, biz: Business, q: URLSearchParams) {
  await need(c, "inventory", "view");
  const search = (q.get("q") ?? "").trim().slice(0, 100);
  const lowOnly = q.get("low_stock") === "true";
  const limit = Math.min(Math.max(Number(q.get("limit")) || 50, 1), 200);
  const offset = Math.max(Number(q.get("offset")) || 0, 0);

  let query = c.db.from("inventory").select(ITEM_SELECT, { count: "exact" }).eq("store_id", biz.storeId)
    .order("name", { referencedTable: "products" });
  if (search) query = query.ilike("products.name", `%${likeEscape(search)}%`);
  query = lowOnly ? query.limit(2000) : query.range(offset, offset + limit - 1);
  const { data, error, count } = await query;
  if (error) throw new HttpError(error.message, 500);

  let items = ((data ?? []) as Row[]).map(itemOut);
  if (lowOnly) {
    items = items.filter((i) => i.low_stock);
    return { items: items.slice(offset, offset + limit), total: items.length, limit, offset };
  }
  return { items, total: count ?? items.length, limit, offset };
}

async function addItem(c: Caller, biz: Business, body: Record<string, unknown>) {
  await need(c, "inventory", "create");
  const pid = reqString(body, "product_id", 40);
  if (!isUuid(pid)) throw new HttpError("product_id is not valid");
  const f = itemFields(body, true);
  const { data: p } = await c.db.from("products").select("name").eq("product_id", pid).maybeSingle();
  if (!p) throw new HttpError("Product not found in the catalog", 404);
  await insertItem(c, biz, pid, f);
  await auditLog(c.admin, { storeId: biz.storeId, businessUserId: biz.businessUserId, action: `add_item ${p.name}: price ${f.price}`, entity: "inventory", entityId: pid });
  return json({ item: itemOut((await getItem(c, biz, pid))!) }, 201);
}

async function patchItem(c: Caller, biz: Business, pid: string, body: Record<string, unknown>) {
  await need(c, "inventory", "update");
  const cur = await getItem(c, biz, pid);
  if (!cur) throw new HttpError("This product is not in your store.", 404);

  const price = optNumber(body, "price"), low = optNumber(body, "low_stock_level");
  const hasCost = "cost_price" in body;
  const cost = body.cost_price === null ? null : optNumber(body, "cost_price");
  const setQ = optNumber(body, "set_quantity"), addQ = optNumber(body, "add_quantity", -10_000_000, 10_000_000);
  if (setQ !== undefined && addQ !== undefined) throw new HttpError("Give set_quantity or add_quantity, not both.");

  const patch: Row = {};
  if (price !== undefined) patch.price = price;
  if (low !== undefined) patch.low_stock_level = low;
  if (hasCost) patch.cost_price = cost ?? null;
  if (!Object.keys(patch).length && setQ === undefined && addQ === undefined) throw new HttpError("Nothing to update.");

  const curQty = Number(cur.quantity);
  const wantQty = setQ !== undefined ? setQ : addQ !== undefined ? r2(curQty + addQ) : undefined;
  if (wantQty !== undefined && wantQty < 0) throw new HttpError("Stock cannot go below zero.", 409);

  const name = cur.products?.name as string, batch = crypto.randomUUID();
  const log = (action: string, details?: unknown) =>
    auditLog(c.admin, { storeId: biz.storeId, businessUserId: biz.businessUserId, action, entity: "inventory", entityId: pid, details, batchId: batch });

  if (Object.keys(patch).length) {
    patch.updated_at = new Date().toISOString();
    const { data, error } = await c.db.from("inventory").update(patch).eq("store_id", biz.storeId).eq("product_id", pid).select("product_id");
    if (error) throw new HttpError(error.message, 400);
    if (!data?.length) throw new HttpError("You do not have permission to change this product.", 403);
    const oldPrice = Number(cur.price);
    if (price !== undefined && price !== oldPrice) await log(`update_price ${name}: ${oldPrice} -> ${price}`, { kind: "price", name, from: oldPrice, to: price });
    if (hasCost || low !== undefined) await log(`update_item ${name}: ${[hasCost ? "cost price" : "", low !== undefined ? "low stock level" : ""].filter(Boolean).join(", ")} changed`);
  }
  if (wantQty !== undefined) {
    const { data, error } = await c.db.rpc("change_stock", { p_product_id: pid, p_mode: setQ !== undefined ? "set" : "add", p_value: setQ ?? addQ });
    if (error) throw new HttpError(error.message, /below zero/i.test(error.message) ? 409 : /not stocked/i.test(error.message) ? 404 : 400);
    const { old, new: now } = data as { old: number; new: number };
    await log(`update_stock ${name}: ${old} -> ${now}`, { kind: "stock", name, from: Number(old), to: Number(now) });
  }
  return { item: itemOut((await getItem(c, biz, pid))!) };
}

async function removeItem(c: Caller, biz: Business, pid: string) {
  await need(c, "inventory", "delete");
  const cur = await getItem(c, biz, pid);
  if (!cur) throw new HttpError("This product is not in your store.", 404);
  const { data, error } = await c.db.from("inventory").delete().eq("store_id", biz.storeId).eq("product_id", pid).select("product_id");
  if (error) throw new HttpError(error.message, 400);
  if (!data?.length) throw new HttpError("You do not have permission to remove this product.", 403);
  await auditLog(c.admin, { storeId: biz.storeId, businessUserId: biz.businessUserId, action: `remove_item ${cur.products?.name}`, entity: "inventory", entityId: pid });
  return { removed: true };
}

// ---------- search and barcode ----------
async function searchCatalog(c: Caller, biz: Business, q: URLSearchParams) {
  await need(c, "products", "view");
  const term = (q.get("q") ?? "").trim();
  if (term.length < 2) throw new HttpError("Type at least 2 letters to search.");
  const { data, error } = await c.db.rpc("catalog_search", { p_q: term, p_limit: 20 });
  if (error) throw new HttpError(error.message, 500);
  const found = (data ?? []) as Row[];
  const mine = new Map<string, Row>();
  if (found.length) {
    const { data: inv } = await c.db.from("inventory").select("product_id,price").eq("store_id", biz.storeId).in("product_id", found.map((p) => p.product_id));
    ((inv ?? []) as Row[]).forEach((r) => mine.set(r.product_id, r));
  }
  return { results: found.map((p) => ({ ...p, score: Number(Number(p.score).toFixed(2)), in_store: mine.has(p.product_id), store_price: mine.has(p.product_id) ? Number(mine.get(p.product_id)!.price) : null })) };
}

async function lookup(c: Caller, biz: Business, q: URLSearchParams) {
  await need(c, "products", "view");
  const code = (q.get("barcode") ?? "").trim();
  if (!/^[A-Za-z0-9-]{4,32}$/.test(code)) throw new HttpError("barcode must be 4 to 32 letters, digits or dashes");
  const product = await findByBarcode(c, code);
  if (!product) return { product: null, in_store: null };
  const item = await getItem(c, biz, product.product_id);
  return { product, in_store: item ? itemOut(item) : null };
}

// ---------- products ----------
async function createProduct(c: Caller, biz: Business, body: Record<string, unknown>) {
  await need(c, "products", "create");
  const name = reqString(body, "name", 120), barcode = optBarcode(body), category = optString(body, "category", 60);
  const unit = optUnit(body) ?? "pcs", imageUrl = optUrl(body, "image_url");
  const addTo = body.add_to_store && typeof body.add_to_store === "object" ? body.add_to_store as Record<string, unknown> : null;
  const fields = addTo ? itemFields(addTo, true) : null;
  if (fields) await need(c, "inventory", "create");

  let product: Row | null = barcode ? await findByBarcode(c, barcode) : null;
  let created = false;
  if (!product) {
    if (!barcode && body.force !== true) {
      const similar = await similarProducts(c, name);
      if (similar.length) throw new HttpError("Similar products already exist. Use one of them, or send force: true to create a new one.", 409, { matches: similar });
    }
    const ins = await c.admin.from("products").insert({ name, barcode: barcode ?? null, category: category ?? null, unit, image_url: imageUrl ?? null }).select(PRODUCT_COLS).single();
    if (ins.error) {
      if (ins.error.code === "23505" && barcode) product = await findByBarcode(c, barcode); // someone created it a moment ago
      else throw new HttpError(ins.error.message, 400);
    } else { product = ins.data as Row; created = true; }
  }
  if (!product) throw new HttpError("Could not create the product", 500);

  let item: Row | null = null;
  if (fields) {
    try { await insertItem(c, biz, product.product_id, fields); }
    catch (e) { if (created) await c.admin.from("products").delete().eq("product_id", product.product_id); throw e; }
    item = await getItem(c, biz, product.product_id);
  }
  await auditLog(c.admin, {
    storeId: biz.storeId, businessUserId: biz.businessUserId, entity: "products", entityId: product.product_id,
    action: created ? `create_product ${name}${fields ? ` and add to store at ${fields.price}` : ""}` : `use_existing_product ${product.name}${fields ? ` and add to store at ${fields.price}` : ""}`,
  });
  return json({ product, created, item: item ? itemOut(item) : null }, created ? 201 : 200);
}

async function editProduct(c: Caller, biz: Business, pid: string, body: Record<string, unknown>) {
  await need(c, "products", "update");
  if (!(await getItem(c, biz, pid))) throw new HttpError("This product is not in your store.", 404);
  const { count } = await c.admin.from("inventory").select("*", { count: "exact", head: true }).eq("product_id", pid).neq("store_id", biz.storeId);
  if (count) throw new HttpError("This product is also sold by other stores, so only PayMall support can change it.", 403);

  const patch: Row = {};
  const name = optString(body, "name", 120), category = optString(body, "category", 60), unit = optUnit(body), image = optUrl(body, "image_url"), barcode = optBarcode(body);
  if (name !== undefined) patch.name = name;
  if (category !== undefined) patch.category = category;
  if (unit !== undefined) patch.unit = unit;
  if (image !== undefined) patch.image_url = image;
  if (barcode !== undefined) patch.barcode = barcode;
  if (!Object.keys(patch).length) throw new HttpError("Nothing to update.");

  const { data, error } = await c.admin.from("products").update(patch).eq("product_id", pid).select(PRODUCT_COLS);
  if (error) throw new HttpError(error.code === "23505" ? "Another product already uses this barcode." : error.message, error.code === "23505" ? 409 : 400);
  await auditLog(c.admin, { storeId: biz.storeId, businessUserId: biz.businessUserId, action: `edit_product ${(data as Row[])[0]?.name}: ${Object.keys(patch).join(", ")}`, entity: "products", entityId: pid });
  return { product: (data as Row[])[0] };
}

// ---------- bulk import ----------
async function importRows(c: Caller, biz: Business, body: Record<string, unknown>) {
  await need(c, "products", "create");
  await need(c, "inventory", "create");
  const rows = Array.isArray(body.rows) ? body.rows : null;
  if (!rows || !rows.length) throw new HttpError("rows must be a non-empty list.");
  if (rows.length > 500) throw new HttpError("Send at most 500 rows at a time.");
  const dry = body.dry_run === true;
  const key = (n: string, u: string) => `${n.trim().toLowerCase()}|${u}`;

  const { data: existing } = await c.db.from("inventory").select("product_id,products!inner(name,unit)").eq("store_id", biz.storeId).limit(5000);
  const inStoreIds = new Set<string>(), inStoreNames = new Set<string>(), seenBarcodes = new Set<string>();
  ((existing ?? []) as Row[]).forEach((r) => { inStoreIds.add(r.product_id); inStoreNames.add(key(r.products.name, r.products.unit)); });

  const results: { row: number; name: string | null; status: string; message?: string }[] = [];
  for (let i = 0; i < rows.length; i++) {
    const raw = rows[i], n = i + 1;
    const r = raw && typeof raw === "object" ? raw as Record<string, unknown> : {};
    const label = typeof r.name === "string" ? r.name : null;
    try {
      const name = reqString(r, "name", 120), barcode = optBarcode(r), unit = optUnit(r) ?? "pcs", category = optString(r, "category", 60);
      const f = itemFields(r, true);
      const nameKey = key(name, unit);
      let productId: string | null = null, isNew = false;

      if (barcode) {
        if (seenBarcodes.has(barcode)) { results.push({ row: n, name, status: "skipped", message: "This barcode appears twice in the file." }); continue; }
        const p = await findByBarcode(c, barcode);
        if (p) productId = p.product_id;
      } else {
        if (inStoreNames.has(nameKey)) { results.push({ row: n, name, status: "skipped", message: "Already in your store with the same name and unit. Add a barcode or change the name to add a separate product." }); continue; }
        const { data: m } = await c.db.from("products").select("product_id").ilike("name", likeEscape(name)).eq("unit", unit).order("created_at").limit(1);
        if (m && m.length) productId = (m[0] as Row).product_id;
      }
      if (productId && inStoreIds.has(productId)) { results.push({ row: n, name, status: "skipped", message: "Already in your store." }); continue; }

      if (!productId) {
        isNew = true;
        if (!dry) {
          const ins = await c.admin.from("products").insert({ name, barcode: barcode ?? null, category: category ?? null, unit }).select("product_id").single();
          if (ins.error) throw new HttpError(ins.error.message);
          productId = (ins.data as Row).product_id;
        }
      }
      if (!dry) {
        try { await insertItem(c, biz, productId!, f); }
        catch (e) { if (isNew) await c.admin.from("products").delete().eq("product_id", productId!); throw e; }
      }
      if (productId) inStoreIds.add(productId);
      inStoreNames.add(nameKey);
      if (barcode) seenBarcodes.add(barcode);
      results.push({ row: n, name, status: isNew ? "created" : "linked" });
    } catch (e) {
      results.push({ row: n, name: label, status: "error", message: (e as Error).message });
    }
  }
  const count = (s: string) => results.filter((x) => x.status === s).length;
  const summary = { created: count("created"), linked: count("linked"), skipped: count("skipped"), errors: count("error"), dry_run: dry };
  if (!dry) {
    await auditLog(c.admin, { storeId: biz.storeId, businessUserId: biz.businessUserId, entity: "inventory", entityId: null,
      action: `import_products: ${summary.created} created, ${summary.linked} linked, ${summary.skipped} skipped, ${summary.errors} errors` });
  }
  return { summary, results };
}

serveFunction("catalog", async (req, route) => {
  const c = await getCaller(req);
  const biz = await requireBusiness(c);
  const [area, id] = route.segs;
  const m = route.method;

  if (area === "items") {
    if (!id) {
      if (m === "GET") return await listItems(c, biz, route.query);
      if (m === "POST") return await addItem(c, biz, await readBody(req));
    } else if (isUuid(id)) {
      if (m === "GET") { await need(c, "inventory", "view"); const it = await getItem(c, biz, id); if (!it) throw new HttpError("This product is not in your store.", 404); return { item: itemOut(it) }; }
      if (m === "PATCH") return await patchItem(c, biz, id, await readBody(req));
      if (m === "DELETE") return await removeItem(c, biz, id);
    }
  }
  if (area === "search" && m === "GET" && !id) return await searchCatalog(c, biz, route.query);
  if (area === "lookup" && m === "GET" && !id) return await lookup(c, biz, route.query);
  if (area === "products") {
    if (!id && m === "POST") return await createProduct(c, biz, await readBody(req));
    if (id && isUuid(id) && m === "PATCH") return await editProduct(c, biz, id, await readBody(req));
  }
  if (area === "import" && m === "POST" && !id) return await importRows(c, biz, await readBody(req));
  throw new HttpError("Not found", 404);
});

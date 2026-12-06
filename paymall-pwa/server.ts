import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
dotenv.config();
import { randomUUID } from 'node:crypto';
import express from 'express';
import path from 'path';
import { GoogleGenAI, Type } from '@google/genai';
import {
  applyServerMutation,
  clearStoreCart,
  getStoreCart,
  loadDatabase,
  saveDatabase,
  StoredPaymentAttempt,
  toApiOrderLines,
  toApiOrderStatus,
  toApiShopOrder,
  toPublicDatabase,
  upsertStoreCartItem,
} from './server/database';
import {
  Category,
  FulfillmentType,
  Mart,
  OfferCoupon,
  Order,
  OrderItem,
  Product,
  ShoppingMode,
  SyncMutation,
} from './src/types/grocery';

const app = express();
const PORT = Number(process.env.PORT || 3000);

app.use(express.json({ limit: '15mb' }));

// Health check
app.get('/api/health', (_req, res) => {
  const db = loadDatabase();
  res.json({
    ok: true,
    version: db.version,
    lastSyncedAt: db.lastSyncedAt,
  });
});

// Same-origin proxy for Supabase Edge Functions (avoids browser CORS preflight blocks on PUT, etc.)
app.all('/api/supabase-fn/*', async (req, res) => {
  const baseUrl = (process.env.VITE_SUPABASE_URL || '').trim().replace(/\/+$/, '');
  if (!baseUrl) {
    return res.status(500).json({ error: 'VITE_SUPABASE_URL is not configured on the server.' });
  }
  const suffix = req.originalUrl.replace(/^\/api\/supabase-fn\/?/, '');
  const targetUrl = `${baseUrl}/functions/v1/${suffix}`;
  const headers: Record<string, string> = {};
  if (typeof req.headers.authorization === 'string') {
    headers['Authorization'] = req.headers.authorization;
  }
  if (typeof req.headers.apikey === 'string') {
    headers['apikey'] = req.headers.apikey;
  }
  if (typeof req.headers['content-type'] === 'string') {
    headers['Content-Type'] = req.headers['content-type'];
  }
  try {
    const upstream = await fetch(targetUrl, {
      method: req.method,
      headers,
      body:
        req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'DELETE' && req.body !== undefined
          ? JSON.stringify(req.body)
          : undefined,
    });
    const text = await upstream.text();
    const ct = upstream.headers.get('content-type');
    if (ct) res.setHeader('Content-Type', ct);
    return res.status(upstream.status).send(text);
  } catch (err: unknown) {
    return res.status(502).json({
      error: err instanceof Error ? err.message : 'Failed to proxy request to Supabase.',
    });
  }
});

// Bootstrap entire catalog, orders, and profile
app.get('/api/bootstrap', (_req, res) => {
  const db = loadDatabase();
  res.json(toPublicDatabase(db));
});

// Marts CRUD
app.post('/api/marts', (req, res) => {
  const db = loadDatabase();
  const mart = req.body as Mart;
  if (!mart?.id || !mart?.name) {
    return res.status(400).json({ error: 'Mart id and name are required' });
  }
  applyServerMutation(db, {
    mutationId: `srv-mart-${Date.now()}-${Math.random()}`,
    type: 'UPSERT_MART',
    payload: mart,
    createdAt: new Date().toISOString(),
    attempts: 0,
  });
  saveDatabase(db);
  return res.json({ mart, database: toPublicDatabase(db) });
});

app.delete('/api/marts/:id', (req, res) => {
  const db = loadDatabase();
  applyServerMutation(db, {
    mutationId: `srv-del-mart-${Date.now()}-${Math.random()}`,
    type: 'DELETE_MART',
    payload: { id: req.params.id },
    createdAt: new Date().toISOString(),
    attempts: 0,
  });
  saveDatabase(db);
  return res.json({ ok: true, database: toPublicDatabase(db) });
});

// Categories CRUD
app.post('/api/categories', (req, res) => {
  const db = loadDatabase();
  const category = req.body as Category;
  if (!category?.id || !category?.name) {
    return res.status(400).json({ error: 'Category id and name are required' });
  }
  applyServerMutation(db, {
    mutationId: `srv-cat-${Date.now()}-${Math.random()}`,
    type: 'UPSERT_CATEGORY',
    payload: category,
    createdAt: new Date().toISOString(),
    attempts: 0,
  });
  saveDatabase(db);
  return res.json({ category, database: toPublicDatabase(db) });
});

app.delete('/api/categories/:id', (req, res) => {
  const db = loadDatabase();
  applyServerMutation(db, {
    mutationId: `srv-del-cat-${Date.now()}-${Math.random()}`,
    type: 'DELETE_CATEGORY',
    payload: { id: req.params.id },
    createdAt: new Date().toISOString(),
    attempts: 0,
  });
  saveDatabase(db);
  return res.json({ ok: true, database: toPublicDatabase(db) });
});

// Products CRUD
app.post('/api/products', (req, res) => {
  const db = loadDatabase();
  const product = req.body as Product;
  if (!product?.id || !product?.name) {
    return res.status(400).json({ error: 'Product id and name are required' });
  }
  applyServerMutation(db, {
    mutationId: `srv-prod-${Date.now()}-${Math.random()}`,
    type: 'UPSERT_PRODUCT',
    payload: product,
    createdAt: new Date().toISOString(),
    attempts: 0,
  });
  saveDatabase(db);
  return res.json({ product, database: toPublicDatabase(db) });
});

app.delete('/api/products/:id', (req, res) => {
  const db = loadDatabase();
  applyServerMutation(db, {
    mutationId: `srv-del-prod-${Date.now()}-${Math.random()}`,
    type: 'DELETE_PRODUCT',
    payload: { id: req.params.id },
    createdAt: new Date().toISOString(),
    attempts: 0,
  });
  saveDatabase(db);
  return res.json({ ok: true, database: toPublicDatabase(db) });
});

// Offers CRUD
app.post('/api/offers', (req, res) => {
  const db = loadDatabase();
  const offer = req.body as OfferCoupon;
  if (!offer?.id || !offer?.code) {
    return res.status(400).json({ error: 'Offer id and code are required' });
  }
  applyServerMutation(db, {
    mutationId: `srv-offer-${Date.now()}-${Math.random()}`,
    type: 'UPSERT_OFFER',
    payload: offer,
    createdAt: new Date().toISOString(),
    attempts: 0,
  });
  saveDatabase(db);
  return res.json({ offer, database: toPublicDatabase(db) });
});

app.delete('/api/offers/:id', (req, res) => {
  const db = loadDatabase();
  applyServerMutation(db, {
    mutationId: `srv-del-offer-${Date.now()}-${Math.random()}`,
    type: 'DELETE_OFFER',
    payload: { id: req.params.id },
    createdAt: new Date().toISOString(),
    attempts: 0,
  });
  saveDatabase(db);
  return res.json({ ok: true, database: toPublicDatabase(db) });
});

// Orders
app.post('/api/orders', (req, res) => {
  const db = loadDatabase();
  const order = req.body as Order;
  if (!order?.id || !Array.isArray(order.items)) {
    return res.status(400).json({ error: 'Order id and items are required' });
  }
  applyServerMutation(db, {
    mutationId: `srv-ord-${order.id}`,
    type: 'PLACE_ORDER',
    payload: order,
    createdAt: new Date().toISOString(),
    attempts: 0,
  });
  saveDatabase(db);
  return res.json({ order, database: toPublicDatabase(db) });
});

// Shop Cart, Checkout, Orders & Payments (Express local backend replacing Edge Functions)
app.get('/api/shop/cart', (req, res) => {
  const db = loadDatabase();
  const storeId = typeof req.query.store_id === 'string' ? req.query.store_id.trim() : '';
  if (!storeId) {
    return res.json({ carts: db.carts ?? {} });
  }
  return res.json({ store_id: storeId, items: getStoreCart(db, storeId) });
});

app.put('/api/shop/cart/items', (req, res) => {
  const db = loadDatabase();
  const body = req.body as {
    store_id?: string;
    product_id?: string;
    quantity?: number;
    unit_price?: number;
    unit_mrp?: number;
    name?: string;
    weight?: string;
    image?: string;
  };
  const storeId = (body?.store_id ?? '').trim();
  const productId = (body?.product_id ?? '').trim();
  const quantity = Number(body?.quantity);
  if (!storeId || !productId || !Number.isFinite(quantity) || quantity < 0) {
    return res.status(400).json({ error: 'store_id, product_id, and non-negative quantity are required' });
  }
  const items = upsertStoreCartItem(db, {
    store_id: storeId,
    product_id: productId,
    quantity,
    unit_price: typeof body.unit_price === 'number' ? body.unit_price : undefined,
    unit_mrp: typeof body.unit_mrp === 'number' ? body.unit_mrp : undefined,
    name: typeof body.name === 'string' ? body.name : undefined,
    weight: typeof body.weight === 'string' ? body.weight : undefined,
    image: typeof body.image === 'string' ? body.image : undefined,
  });
  saveDatabase(db);
  return res.json({ ok: true, store_id: storeId, items });
});

app.delete('/api/shop/cart', (req, res) => {
  const db = loadDatabase();
  const storeId = typeof req.query.store_id === 'string' ? req.query.store_id.trim() : undefined;
  clearStoreCart(db, storeId || undefined);
  saveDatabase(db);
  return res.json({ ok: true, store_id: storeId ?? null, items: [] });
});

app.post('/api/shop/checkout', (req, res) => {
  const db = loadDatabase();
  const body = req.body as {
    store_id?: string;
    fulfilment_type?: 'in_store' | 'pickup' | 'delivery';
    pickup_at?: string;
    idempotency_key?: string;
    total_amount?: number;
    total_savings?: number;
    payment_method?: string;
    delivery_address?: string;
    items?: OrderItem[];
  };

  const storeId = (body?.store_id ?? '').trim();
  if (!storeId) {
    return res.status(400).json({ error: 'store_id is required for checkout' });
  }

  if (body.idempotency_key && db.idempotencyOrders?.[body.idempotency_key]) {
    const existingId = db.idempotencyOrders[body.idempotency_key];
    const existingOrder = db.orders.find((o) => o.id === existingId);
    if (existingOrder) {
      return res.json({ order: toApiShopOrder(existingOrder), duplicate: true });
    }
  }

  const cartEntries = getStoreCart(db, storeId);
  const resolvedItems: OrderItem[] =
    Array.isArray(body.items) && body.items.length > 0
      ? body.items
      : cartEntries.map((entry) => {
          const prod = db.products.find(
            (p) => p.id === entry.product_id && p.martId === entry.store_id
          ) ?? db.products.find((p) => p.id === entry.product_id);
          const unitPrice = entry.unit_price ?? prod?.price ?? 0;
          const unitMrp = entry.unit_mrp ?? prod?.mrp ?? unitPrice;
          return {
            productId: entry.product_id,
            name: entry.name ?? prod?.name ?? 'Store Item',
            image: entry.image ?? prod?.image ?? '/images/cat-snacks.svg',
            weight: entry.weight ?? prod?.weight ?? 'pcs',
            quantity: entry.quantity,
            unitPrice,
            unitMrp,
          };
        });

  if (resolvedItems.length === 0) {
    return res.status(400).json({ error: 'Your cart is empty for this store' });
  }

  const mart = db.marts.find((m) => m.id === storeId);
  const fulfilment = body.fulfilment_type ?? 'in_store';
  const mode: ShoppingMode = fulfilment === 'in_store' ? 'instore' : 'online';
  const appFulfillment: FulfillmentType =
    fulfilment === 'pickup' ? 'takeaway' : fulfilment === 'delivery' ? 'delivery' : 'instore';

  const computedItemsTotal = resolvedItems.reduce(
    (sum, item) => sum + item.unitPrice * item.quantity,
    0
  );
  const computedSavings = resolvedItems.reduce(
    (sum, item) => sum + Math.max(0, item.unitMrp - item.unitPrice) * item.quantity,
    0
  );

  const totalPaid =
    typeof body.total_amount === 'number' && Number.isFinite(body.total_amount) && body.total_amount >= 0
      ? body.total_amount
      : computedItemsTotal;
  const totalSavings =
    typeof body.total_savings === 'number' && Number.isFinite(body.total_savings) && body.total_savings >= 0
      ? body.total_savings
      : computedSavings;

  const now = new Date();
  const expiresAt = new Date(now.getTime() + 15 * 60e3).toISOString();
  const orderId = randomUUID();
  const orderCode =
    mode === 'instore'
      ? Math.random().toString(36).slice(2, 8).toUpperCase()
      : String(Math.floor(1000 + Math.random() * 9000));

  const defaultAddr =
    db.profile.addresses.find((a) => a.isDefault) ?? db.profile.addresses[0];

  const newOrder: Order = {
    id: orderId,
    orderCode,
    martId: storeId,
    martName: mart?.name ?? 'PayMall Partner Store',
    martImage: mart?.image ?? '/images/mart-fresh.svg',
    mode,
    fulfillment: appFulfillment,
    status: 'Pending',
    statusBadgePrimary: 'Pending',
    statusBadgeSecondary: 'Awaiting Payment',
    dateGroup: now.toLocaleDateString('en-US', {
      weekday: 'short',
      month: 'short',
      day: '2-digit',
      year: 'numeric',
    }),
    dateDisplay: now.toLocaleDateString('en-US', {
      month: 'short',
      day: '2-digit',
      year: 'numeric',
    }),
    timeDisplay: now.toLocaleTimeString('en-US', {
      hour: '2-digit',
      minute: '2-digit',
    }),
    deliveryAddress:
      appFulfillment === 'delivery'
        ? body.delivery_address || defaultAddr?.fullAddress
        : undefined,
    paymentMethod: body.payment_method || 'UPI',
    totalPaid,
    totalSavings,
    items: resolvedItems,
    createdAt: now.toISOString(),
    expiresAt,
    paidAt: null,
    cancelReason: null,
    isLive: true,
  };

  db.orders.unshift(newOrder);
  clearStoreCart(db, storeId);
  if (body.idempotency_key) {
    if (!db.idempotencyOrders || typeof db.idempotencyOrders !== 'object') {
      db.idempotencyOrders = {};
    }
    db.idempotencyOrders[body.idempotency_key] = newOrder.id;
  }
  db.version += 1;
  db.lastSyncedAt = now.toISOString();
  saveDatabase(db);

  return res.json({ order: toApiShopOrder(newOrder), duplicate: false });
});

app.get('/api/shop/orders', (req, res) => {
  const db = loadDatabase();
  const statusFilter = typeof req.query.status === 'string' ? req.query.status.trim().toLowerCase() : '';
  const orders = statusFilter
    ? db.orders.filter((o) => toApiOrderStatus(o.status) === statusFilter)
    : db.orders;
  return res.json({ orders: orders.map(toApiShopOrder) });
});

app.get('/api/shop/orders/:orderId', (req, res) => {
  const db = loadDatabase();
  const order = db.orders.find((o) => o.id === req.params.orderId);
  if (!order) {
    return res.status(404).json({ error: 'Order not found' });
  }
  return res.json({
    order: toApiShopOrder(order),
    items: toApiOrderLines(order),
  });
});

app.post('/api/shop/orders/:orderId/cancel', (req, res) => {
  const db = loadDatabase();
  const order = db.orders.find((o) => o.id === req.params.orderId);
  if (!order) {
    return res.status(404).json({ error: 'Order not found' });
  }
  if (order.status === 'Cancelled' || order.status === 'Refunded') {
    return res.json({ order: toApiShopOrder(order) });
  }
  const reason =
    typeof req.body?.reason === 'string' && req.body.reason.trim()
      ? req.body.reason.trim()
      : 'Cancelled by customer';
  order.status = 'Cancelled';
  order.statusBadgePrimary = 'Cancelled';
  order.statusBadgeSecondary = 'Order Void';
  order.cancelReason = reason;
  db.version += 1;
  db.lastSyncedAt = new Date().toISOString();
  saveDatabase(db);
  return res.json({ order: toApiShopOrder(order) });
});

app.post('/api/payments/start', (req, res) => {
  const db = loadDatabase();
  const orderId = typeof req.body?.order_id === 'string' ? req.body.order_id.trim() : '';
  const order = db.orders.find((o) => o.id === orderId);
  if (!order) {
    return res.status(404).json({ error: 'Order not found for payment' });
  }
  if (order.status === 'Cancelled' || order.status === 'Refunded') {
    return res.status(400).json({ error: 'Cannot start payment for a cancelled order' });
  }

  const now = new Date();
  const expiresAt = order.expiresAt || new Date(now.getTime() + 15 * 60e3).toISOString();
  const transactionId = `TXN_${now.getTime().toString(36).toUpperCase()}_${randomUUID().slice(0, 6).toUpperCase()}`;

  if (!db.paymentAttempts || typeof db.paymentAttempts !== 'object') {
    db.paymentAttempts = {};
  }
  const attempt: StoredPaymentAttempt = {
    transaction_id: transactionId,
    order_id: order.id,
    gateway: 'mock',
    method: 'upi',
    amount: order.totalPaid,
    currency: 'INR',
    status: 'pending',
    paid_at: null,
    created_at: now.toISOString(),
  };
  db.paymentAttempts[order.id] = [...(db.paymentAttempts[order.id] ?? []), attempt];
  db.version += 1;
  db.lastSyncedAt = now.toISOString();
  saveDatabase(db);

  return res.json({
    transaction_id: transactionId,
    gateway: 'mock',
    amount: order.totalPaid,
    currency: 'INR',
    order_id: order.id,
    expires_at: expiresAt,
    next: 'upi_qr',
  });
});

app.post('/api/payments/mock/complete', (req, res) => {
  const db = loadDatabase();
  const body = req.body as {
    transaction_id?: string;
    outcome?: 'success' | 'failed';
    amount?: number;
  };
  const txnId = (body?.transaction_id ?? '').trim();
  const outcome = body?.outcome;
  if (!txnId || (outcome !== 'success' && outcome !== 'failed')) {
    return res.status(400).json({ error: 'transaction_id and valid outcome are required' });
  }

  if (!db.paymentAttempts || typeof db.paymentAttempts !== 'object') {
    db.paymentAttempts = {};
  }

  let matchedOrderId: string | null = null;
  let matchedAttempt: StoredPaymentAttempt | null = null;
  for (const [ordId, attempts] of Object.entries(db.paymentAttempts)) {
    const found = attempts.find((a) => a.transaction_id === txnId);
    if (found) {
      matchedOrderId = ordId;
      matchedAttempt = found;
      break;
    }
  }

  if (!matchedOrderId || !matchedAttempt) {
    return res.status(404).json({ error: 'Payment transaction not found' });
  }

  const order = db.orders.find((o) => o.id === matchedOrderId);
  if (!order) {
    return res.status(404).json({ error: 'Order not found for transaction' });
  }

  const nowIso = new Date().toISOString();
  if (outcome === 'success') {
    matchedAttempt.status = 'succeeded';
    matchedAttempt.paid_at = nowIso;
    const wasPending = order.status === 'Pending';
    order.status = 'Paid';
    order.statusBadgePrimary = 'Paid';
    order.statusBadgeSecondary =
      order.fulfillment === 'takeaway'
        ? 'Ready for Pickup'
        : order.mode === 'instore'
          ? 'Verified'
          : 'Confirmed';
    order.paidAt = nowIso;
    order.transactionId = txnId;
    if (wasPending) {
      for (const item of order.items) {
        const prod = db.products.find((p) => p.id === item.productId);
        if (prod) {
          prod.stockCount = Math.max(0, prod.stockCount - item.quantity);
          prod.inStock = prod.stockCount > 0;
        }
      }
    }
  } else {
    matchedAttempt.status = 'failed';
  }

  db.version += 1;
  db.lastSyncedAt = nowIso;
  saveDatabase(db);

  return res.json({
    ok: true,
    transaction_id: txnId,
    outcome,
    order: toApiShopOrder(order),
  });
});

app.get('/api/payments/status', (req, res) => {
  const db = loadDatabase();
  const orderId = typeof req.query.order_id === 'string' ? req.query.order_id.trim() : '';
  const order = db.orders.find((o) => o.id === orderId);
  if (!order) {
    return res.status(404).json({ error: 'Order not found' });
  }
  const attempts = db.paymentAttempts?.[order.id] ?? [];
  return res.json({
    order: {
      order_id: order.id,
      order_number: order.orderCode,
      status: toApiOrderStatus(order.status),
      total_amount: order.totalPaid,
      expires_at: order.expiresAt ?? null,
      paid_at: order.paidAt ?? null,
      cancel_reason: order.cancelReason ?? null,
    },
    payments: attempts,
  });
});

// Offline sync queue batch endpoint
app.post('/api/sync', (req, res) => {
  const db = loadDatabase();
  const { mutations } = req.body as { mutations?: SyncMutation[] };
  if (!Array.isArray(mutations)) {
    return res.status(400).json({ error: 'mutations array is required' });
  }

  const syncedIds: string[] = [];
  for (const mutation of mutations) {
    if (mutation && mutation.mutationId && mutation.type) {
      applyServerMutation(db, mutation);
      syncedIds.push(mutation.mutationId);
    }
  }
  saveDatabase(db);
  return res.json({
    syncedIds,
    database: toPublicDatabase(db),
  });
});

// Gemini Image Analysis endpoint (gemini-4-neon)
app.post('/api/analyze-image', async (req, res) => {
  try {
    const { imageBase64, mimeType } = req.body as {
      imageBase64?: string;
      mimeType?: string;
    };

    if (!imageBase64 || !mimeType) {
      return res.status(400).json({ error: 'imageBase64 and mimeType are required' });
    }

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
      return res.status(400).json({
        error:
          'Gemini API key is not configured. Add a paid-tier GEMINI_API_KEY in Settings > Secrets to use gemini-4-neon image analysis.',
      });
    }

    const db = loadDatabase();
    const catalogSummary = db.products
      .map((p) => `${p.id}: ${p.name} (${p.brand}, ${p.weight}, barcode ${p.barcode}, ₹${p.price})`)
      .join('\n');

        const ai = new GoogleGenAI({
      vertexai: true,
      project: 'gen-lang-client-0712628229',
      location: 'global',
    });


    const cleanBase64 = imageBase64.includes(',')
      ? imageBase64.split(',')[1]
      : imageBase64;

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: {
        parts: [
          {
            inlineData: {
              mimeType,
              data: cleanBase64,
            },
          },
          {
            text: `Analyze this grocery product, shelf tag, or barcode photo for PayMall. Identify the product details and check if it matches any item in our current inventory list:\n${catalogSummary}\n\nReturn structured JSON with accurate estimates in INR.`,
          },
        ],
      },
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            productName: { type: Type.STRING, description: 'Detected product name' },
            brand: { type: Type.STRING, description: 'Brand name or Generic' },
            categorySuggestion: {
              type: Type.STRING,
              description: 'Best matching category (Fruits, Snacks, Dairy, Drinks, Care)',
            },
            estimatedWeight: { type: Type.STRING, description: 'Pack weight or quantity e.g. 60g or 1 kg' },
            estimatedPriceInr: { type: Type.NUMBER, description: 'Selling price in INR' },
            estimatedMrpInr: { type: Type.NUMBER, description: 'MRP price in INR' },
            detectedBarcode: { type: Type.STRING, description: 'Barcode digits if visible, else empty string' },
            description: { type: Type.STRING, description: 'Short 1-sentence description of what is in the photo' },
            nutritionOrIngredients: {
              type: Type.STRING,
              description: 'Visible ingredients, flavor, or freshness notes',
            },
            confidence: { type: Type.STRING, description: 'high, medium, or low' },
            matchedProductId: {
              type: Type.STRING,
              description: 'Exact matching product id from inventory list if matched, else empty string',
            },
          },
        },
      },
    });

    const jsonText = (response.text ?? '{}').trim();
    const parsed = JSON.parse(jsonText);
    return res.json({ result: parsed });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    const status =
      message.includes('RESOURCE_EXHAUSTED') || message.includes('429')
        ? 429
        : message.includes('PERMISSION_DENIED') || message.includes('403')
          ? 403
          : message.includes('API_KEY_INVALID') || message.includes('400')
            ? 400
            : 500;
    return res.status(status).json({ error: message });
  }
});

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`PayMall server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();

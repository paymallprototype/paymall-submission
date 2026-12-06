import fs from 'fs';
import path from 'path';
import { INITIAL_DATABASE, IMG } from '../src/data/seedData';
import {
  Category,
  GroceryDatabase,
  Mart,
  OfferCoupon,
  Order,
  Product,
  SyncMutation,
  UserProfile,
} from '../src/types/grocery';

export interface StoredCartItem {
  store_id: string;
  product_id: string;
  quantity: number;
  unit_price?: number;
  unit_mrp?: number;
  name?: string;
  weight?: string;
  image?: string;
}

export interface StoredPaymentAttempt {
  transaction_id: string;
  order_id: string;
  gateway: string;
  method: string | null;
  amount: number;
  currency: string;
  status: 'pending' | 'succeeded' | 'failed';
  paid_at: string | null;
  created_at: string;
}

interface StoredDbFile extends GroceryDatabase {
  processedMutationIds: string[];
  carts?: Record<string, StoredCartItem[]>;
  paymentAttempts?: Record<string, StoredPaymentAttempt[]>;
  idempotencyOrders?: Record<string, string>;
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_PATH = path.join(DATA_DIR, 'db.json');

const LEGACY_IMAGE_UPGRADES: Record<string, string> = {
  '/images/splash-hero.svg': IMG.splashHero,
  '/images/banner-instore.svg': IMG.homeBannerInstore,
  '/images/banner-online.svg': IMG.homeBannerOnline,
  '/images/banner-express.svg': IMG.expressBannerOnline,
  '/images/mart-fresh.svg': IMG.freshMart,
  '/images/mart-daily.svg': IMG.dailyMart,
  '/images/mart-quickbasket.svg': IMG.quickBasket,
  '/images/prod-apples.svg': IMG.apples,
  '/images/prod-bananas.svg': IMG.bananas,
  '/images/prod-oranges.svg': IMG.oranges,
  '/images/prod-eggs.svg': IMG.eggs,
  '/images/prod-maggi.svg': IMG.maggi,
  '/images/prod-kurkure.svg': IMG.kurkure,
};

function upgradeImageUrl(url: string): string {
  return LEGACY_IMAGE_UPGRADES[url] ?? url;
}

let memoryDb: StoredDbFile | null = null;

function cloneInitial(): StoredDbFile {
  return {
    ...structuredClone(INITIAL_DATABASE),
    processedMutationIds: [],
  };
}

export function loadDatabase(): StoredDbFile {
  if (memoryDb) {
    return memoryDb;
  }
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    if (fs.existsSync(DB_PATH)) {
      const raw = fs.readFileSync(DB_PATH, 'utf-8');
      if (!raw.includes('lh3.googleusercontent.com/aida/')) {
        const parsed = JSON.parse(raw) as StoredDbFile;
        if (parsed && Array.isArray(parsed.marts) && Array.isArray(parsed.products)) {
          const needsImageUpgrade = (parsed.version ?? 1) < INITIAL_DATABASE.version;
          const existingOffers = parsed.offers ?? INITIAL_DATABASE.offers;
          const hasPaymall50 = existingOffers.some((o) => o.code === 'PAYMALL50');
          const paymall50Seed = INITIAL_DATABASE.offers.find((o) => o.code === 'PAYMALL50');
          const upgradedOffers =
            needsImageUpgrade && !hasPaymall50 && paymall50Seed
              ? [paymall50Seed, ...existingOffers]
              : existingOffers;

          const existingBanners = (parsed.banners ?? INITIAL_DATABASE.banners).map((b) =>
            needsImageUpgrade ? { ...b, image: upgradeImageUrl(b.image) } : b
          );
          const hasAdBanner = existingBanners.some((b) => b.placement === 'ad');
          const adBannerSeed = INITIAL_DATABASE.banners.find((b) => b.placement === 'ad');
          const upgradedBanners =
            needsImageUpgrade && !hasAdBanner && adBannerSeed
              ? [...existingBanners, adBannerSeed]
              : existingBanners;

          const upgradedProductsRaw = needsImageUpgrade
            ? parsed.products.map((p) => ({ ...p, image: upgradeImageUrl(p.image) }))
            : parsed.products;
          const existingProductIds = new Set(upgradedProductsRaw.map((p) => p.id));
          const missingSeedProducts = INITIAL_DATABASE.products.filter(
            (p) => !existingProductIds.has(p.id)
          );
          const upgradedProducts =
            missingSeedProducts.length > 0
              ? [...upgradedProductsRaw, ...missingSeedProducts]
              : upgradedProductsRaw;

          const loaded: StoredDbFile = {
            ...parsed,
            version: needsImageUpgrade ? INITIAL_DATABASE.version : parsed.version,
            marts: needsImageUpgrade
              ? parsed.marts.map((m) => ({ ...m, image: upgradeImageUrl(m.image) }))
              : parsed.marts,
            products: upgradedProducts,
            offers: upgradedOffers,
            banners: upgradedBanners,
            orders: needsImageUpgrade
              ? (parsed.orders ?? []).map((o) => ({
                  ...o,
                  martImage: upgradeImageUrl(o.martImage),
                  items: o.items.map((item) => ({
                    ...item,
                    image: upgradeImageUrl(item.image),
                  })),
                }))
              : parsed.orders,
            processedMutationIds: Array.isArray(parsed.processedMutationIds)
              ? parsed.processedMutationIds
              : [],
            carts: parsed.carts && typeof parsed.carts === 'object' ? parsed.carts : {},
            paymentAttempts:
              parsed.paymentAttempts && typeof parsed.paymentAttempts === 'object'
                ? parsed.paymentAttempts
                : {},
            idempotencyOrders:
              parsed.idempotencyOrders && typeof parsed.idempotencyOrders === 'object'
                ? parsed.idempotencyOrders
                : {},
          };
          memoryDb = loaded;
          if (needsImageUpgrade || missingSeedProducts.length > 0) {
            saveDatabase(memoryDb);
          }
          return memoryDb;
        }
      }
    }
  } catch (err) {
    console.warn('Failed to load db.json, initializing fresh seed database:', err);
  }
  memoryDb = cloneInitial();
  saveDatabase(memoryDb);
  return memoryDb;
}

export function saveDatabase(db: StoredDbFile): void {
  memoryDb = db;
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const tmpPath = `${DB_PATH}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(db, null, 2), 'utf-8');
  fs.renameSync(tmpPath, DB_PATH);
}

export function toPublicDatabase(db: StoredDbFile): GroceryDatabase {
  return {
    marts: db.marts,
    categories: db.categories,
    products: db.products,
    offers: db.offers,
    banners: db.banners,
    orders: db.orders,
    profile: db.profile,
    version: db.version,
    lastSyncedAt: db.lastSyncedAt,
  };
}

export function applyServerMutation(db: StoredDbFile, mutation: SyncMutation): void {
  if (db.processedMutationIds.includes(mutation.mutationId)) {
    return;
  }

  switch (mutation.type) {
    case 'UPSERT_MART': {
      const mart = mutation.payload as Mart;
      const idx = db.marts.findIndex((m) => m.id === mart.id);
      if (idx >= 0) db.marts[idx] = mart;
      else db.marts.unshift(mart);
      break;
    }
    case 'DELETE_MART': {
      const { id } = mutation.payload as { id: string };
      db.marts = db.marts.filter((m) => m.id !== id);
      break;
    }
    case 'UPSERT_CATEGORY': {
      const cat = mutation.payload as Category;
      const idx = db.categories.findIndex((c) => c.id === cat.id);
      if (idx >= 0) db.categories[idx] = cat;
      else db.categories.push(cat);
      break;
    }
    case 'DELETE_CATEGORY': {
      const { id } = mutation.payload as { id: string };
      db.categories = db.categories.filter((c) => c.id !== id);
      break;
    }
    case 'UPSERT_PRODUCT': {
      const product = mutation.payload as Product;
      const idx = db.products.findIndex((p) => p.id === product.id);
      if (idx >= 0) db.products[idx] = product;
      else db.products.unshift(product);
      break;
    }
    case 'DELETE_PRODUCT': {
      const { id } = mutation.payload as { id: string };
      db.products = db.products.filter((p) => p.id !== id);
      break;
    }
    case 'UPSERT_OFFER': {
      const offer = mutation.payload as OfferCoupon;
      const idx = db.offers.findIndex((o) => o.id === offer.id);
      if (idx >= 0) db.offers[idx] = offer;
      else db.offers.unshift(offer);
      break;
    }
    case 'DELETE_OFFER': {
      const { id } = mutation.payload as { id: string };
      db.offers = db.offers.filter((o) => o.id !== id);
      break;
    }
    case 'PLACE_ORDER': {
      const order = mutation.payload as Order;
      if (!db.orders.some((o) => o.id === order.id)) {
        db.orders.unshift(order);
        for (const item of order.items) {
          const prod = db.products.find((p) => p.id === item.productId);
          if (prod) {
            prod.stockCount = Math.max(0, prod.stockCount - item.quantity);
            prod.inStock = prod.stockCount > 0;
          }
        }
      }
      break;
    }
    case 'UPDATE_PROFILE': {
      db.profile = mutation.payload as UserProfile;
      break;
    }
  }

  db.processedMutationIds.push(mutation.mutationId);
  if (db.processedMutationIds.length > 500) {
    db.processedMutationIds = db.processedMutationIds.slice(-500);
  }
  db.version += 1;
  db.lastSyncedAt = new Date().toISOString();
}

export function getStoreCart(db: StoredDbFile, storeId: string): StoredCartItem[] {
  if (!db.carts || typeof db.carts !== 'object') {
    db.carts = {};
  }
  return db.carts[storeId] ?? [];
}

export function upsertStoreCartItem(db: StoredDbFile, item: StoredCartItem): StoredCartItem[] {
  if (!db.carts || typeof db.carts !== 'object') {
    db.carts = {};
  }
  const existingList = [...(db.carts[item.store_id] ?? [])];
  const idx = existingList.findIndex(
    (entry) => entry.product_id === item.product_id && entry.store_id === item.store_id
  );
  if (item.quantity <= 0) {
    if (idx >= 0) {
      existingList.splice(idx, 1);
    }
  } else if (idx >= 0) {
    existingList[idx] = { ...existingList[idx], ...item };
  } else {
    existingList.push(item);
  }
  if (existingList.length === 0) {
    delete db.carts[item.store_id];
  } else {
    db.carts[item.store_id] = existingList;
  }
  db.version += 1;
  db.lastSyncedAt = new Date().toISOString();
  return existingList;
}

export function clearStoreCart(db: StoredDbFile, storeId?: string): void {
  if (!db.carts || typeof db.carts !== 'object') {
    db.carts = {};
    return;
  }
  if (storeId) {
    delete db.carts[storeId];
  } else {
    db.carts = {};
  }
  db.version += 1;
  db.lastSyncedAt = new Date().toISOString();
}

export function toApiOrderStatus(
  status: Order['status']
): 'pending' | 'paid' | 'completed' | 'cancelled' | 'refunded' {
  switch (status) {
    case 'Pending':
      return 'pending';
    case 'Paid':
      return 'paid';
    case 'Completed':
    case 'Picked Up':
      return 'completed';
    case 'Cancelled':
      return 'cancelled';
    case 'Refunded':
      return 'refunded';
    default:
      return 'paid';
  }
}

export function toApiFulfilmentType(order: Order): 'in_store' | 'pickup' | 'delivery' {
  if (order.mode === 'instore' || order.fulfillment === 'instore') return 'in_store';
  if (order.fulfillment === 'takeaway') return 'pickup';
  return 'delivery';
}

export function toApiShopOrder(order: Order) {
  return {
    order_id: order.id,
    order_number: order.orderCode,
    store_id: order.martId,
    status: toApiOrderStatus(order.status),
    total_amount: order.totalPaid,
    total_savings: order.totalSavings,
    fulfilment_type: toApiFulfilmentType(order),
    pickup_at: null,
    expires_at: order.expiresAt ?? null,
    created_at: order.createdAt ?? new Date().toISOString(),
    paid_at: order.paidAt ?? null,
    cancel_reason: order.cancelReason ?? null,
    payment_method: order.paymentMethod,
    transaction_id: order.transactionId ?? null,
    delivery_address: order.deliveryAddress ?? null,
    stores: { name: order.martName },
    items: order.items,
  };
}

export function toApiOrderLines(order: Order) {
  return order.items.map((item) => ({
    quantity: item.quantity,
    unit_price: item.unitPrice,
    products: {
      name: item.name,
      unit: item.weight,
    },
  }));
}


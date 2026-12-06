import {
  CartItem,
  FulfillmentType,
  GroceryDatabase,
  ShoppingMode,
  SyncMutation,
} from '../types/grocery';

import { ModeCarts } from '../utils/cartRules';

const DB_NAME = 'paymall_offline_db';
const DB_VERSION = 1;
const STORE_NAME = 'kv';

export type ModeCoupons = {
  instore: string | null;
  online: string | null;
};

export interface PersistedAppState {
  database?: GroceryDatabase;
  cart: CartItem[];
  cartsByMode: ModeCarts;
  syncQueue: SyncMutation[];
  appliedCouponCode: string | null;
  appliedCouponByMode: ModeCoupons;
  mode: ShoppingMode;
  fulfillment: FulfillmentType;
  selectedMartId: string;
  favorites: string[];
  claimedVouchers: string[];
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB not supported'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open IndexedDB'));
  });
}

export async function idbGet<T>(key: string): Promise<T | undefined> {
  try {
    const db = await openDb();
    return await new Promise<T | undefined>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(key);
      req.onsuccess = () => resolve(req.result as T | undefined);
      req.onerror = () => reject(req.error);
    });
  } catch {
    try {
      const raw = localStorage.getItem(`paymall_${key}`);
      return raw ? (JSON.parse(raw) as T) : undefined;
    } catch {
      return undefined;
    }
  }
}

export async function idbSet<T>(key: string, value: T): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.put(value, key);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  } catch {
    try {
      localStorage.setItem(`paymall_${key}`, JSON.stringify(value));
    } catch {
      // Ignore quota errors on fallback
    }
  }
}

export async function loadOfflineState(): Promise<Partial<PersistedAppState>> {
  const [
    database,
    legacyCart,
    cartsByMode,
    syncQueue,
    legacyCoupon,
    appliedCouponByMode,
    mode,
    fulfillment,
    selectedMartId,
    favorites,
    claimedVouchers,
  ] = await Promise.all([
    idbGet<GroceryDatabase>('database'),
    idbGet<CartItem[]>('cart'),
    idbGet<ModeCarts>('cartsByMode'),
    idbGet<SyncMutation[]>('syncQueue'),
    idbGet<string | null>('appliedCouponCode'),
    idbGet<ModeCoupons>('appliedCouponByMode'),
    idbGet<ShoppingMode>('mode'),
    idbGet<FulfillmentType>('fulfillment'),
    idbGet<string>('selectedMartId'),
    idbGet<string[]>('favorites'),
    idbGet<string[]>('claimedVouchers'),
  ]);

  const initialMode: ShoppingMode = mode ?? 'instore';
  const legacyList = Array.isArray(legacyCart) ? legacyCart : [];
  const normalizedCarts: ModeCarts = cartsByMode
    ? {
        instore: Array.isArray(cartsByMode.instore) ? cartsByMode.instore : [],
        online: Array.isArray(cartsByMode.online) ? cartsByMode.online : [],
      }
    : {
        instore: initialMode === 'instore' ? legacyList : [],
        online: initialMode === 'online' ? legacyList : [],
      };

  const normalizedCoupons: ModeCoupons = appliedCouponByMode
    ? {
        instore: appliedCouponByMode.instore ?? null,
        online: appliedCouponByMode.online ?? null,
      }
    : {
        instore: initialMode === 'instore' ? legacyCoupon ?? null : null,
        online: initialMode === 'online' ? legacyCoupon ?? null : null,
      };

  return {
    database,
    cart: normalizedCarts[initialMode],
    cartsByMode: normalizedCarts,
    syncQueue: Array.isArray(syncQueue) ? syncQueue : [],
    appliedCouponCode: normalizedCoupons[initialMode],
    appliedCouponByMode: normalizedCoupons,
    mode: initialMode,
    fulfillment: fulfillment ?? 'instore',
    selectedMartId: selectedMartId ?? 'mart-fresh',
    favorites: Array.isArray(favorites) ? favorites : [],
    claimedVouchers: Array.isArray(claimedVouchers) ? claimedVouchers : [],
  };
}

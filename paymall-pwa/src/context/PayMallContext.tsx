import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { INITIAL_DATABASE } from '../data/seedData';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import {
  canAccessAdminPanel,
  fetchMe,
  getBusinessStoreId,
  getRoleBadgeLabel,
  hasOwnerOrStaffRole,
  isMasterAdminUser,
  MeResponse,
  resolvePostLoginRoute,
} from '../lib/edgeApi';
import { getCachedImageCount, prefetchInventoryImages } from '../lib/imageCache';
import { idbGet, idbSet, loadOfflineState } from '../lib/offlineDb';
import {
  cancelShopOrder,
  checkoutShopCart,
  clearShopCart,
  completeMockPayment,
  fetchPaymentStatus,
  fetchShopOrderDetail,
  fetchShopOrders,
  isUuid,
  mapApiOrderLinesToOrderItems,
  mapApiOrderToOrder,
  mapAppFulfilmentToApi,
  PaymentStartResponse,
  PaymentStatusResponse,
  setShopCartItem,
  startOrderPayment,
} from '../lib/checkoutApi';
import {
  deriveCategoriesFromProducts,
  fetchCatalogItems,
  fetchShopStores,
  fetchStoreProducts,
  mapCatalogItemToProduct,
  mapShopProductToProduct,
  mapShopStoreToMart,
} from '../lib/shopApi';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import {
  AnalyzedImageResult,
  CartItem,
  Category,
  FulfillmentType,
  GroceryDatabase,
  Mart,
  OfferCoupon,
  Order,
  Product,
  ShoppingMode,
  SyncMutation,
  UserProfile,
} from '../types/grocery';
import { BillSummary, calculateCartSummary } from '../utils/commerce';
import { generateTransactionRefId } from '../utils/upiPayment';
import {
  AddCartSource,
  adjustCartItemQuantity,
  evaluateAddToCart,
  evaluateMartSwitch,
  ModeCarts,
  upsertCartItem,
} from '../utils/cartRules';
import {
  applyOptimisticMutation,
  createMutation,
  enqueueMutation,
  reconcileWithServer,
} from '../utils/syncQueue';
import type { ModeCoupons } from '../lib/offlineDb';

export type AppRoute =
  | 'splash'
  | 'home'
  | 'mart'
  | 'product'
  | 'scan'
  | 'offers'
  | 'cart'
  | 'orders'
  | 'order-details'
  | 'accounts'
  | 'admin';

export type SyncStatus = 'idle' | 'syncing' | 'synced' | 'offline' | 'error';

export type AuthStatus = 'loading' | 'authenticated' | 'guest' | 'unconfigured';

export interface AuthUserSummary {
  id: string;
  email: string;
}

export interface AuthActionResult {
  ok: boolean;
  error?: string;
  route?: 'admin' | 'home';
  needsEmailConfirmation?: boolean;
}

export interface LiveCheckoutSession {
  order: Order;
  payment: PaymentStartResponse;
  checkedOutStoreId: string;
}

export interface CheckoutActionResult {
  ok: boolean;
  error?: string;
  order?: Order;
  liveSession?: LiveCheckoutSession;
}

export type AddToCartOutcome = 'added' | 'conflict' | 'blocked';

export interface PendingCartSwitch {
  kind: 'add_product' | 'switch_mart';
  product?: Product;
  packOverride?: { label: string; price: number; mrp: number };
  source?: AddCartSource;
  mode: ShoppingMode;
  existingMartId: string;
  existingMartName: string;
  existingItemCount: number;
  newMartId: string;
  newMartName: string;
  navigateToCartAfter?: boolean;
}

interface PayMallContextValue {
  route: AppRoute;
  navigate: (to: AppRoute, options?: { martId?: string; productId?: string; orderId?: string }) => void;
  selectMart: (martId: string) => void;
  hasChosenMart: boolean;
  pendingScanMartSelection: boolean;
  confirmMartForScan: (martId: string) => void;
  dismissMartSelectorForScan: () => void;
  goBack: () => void;
  mode: ShoppingMode;
  setMode: (mode: ShoppingMode) => void;
  fulfillment: FulfillmentType;
  setFulfillment: (f: FulfillmentType) => void;
  database: GroceryDatabase;
  selectedMartId: string;
  setSelectedMartId: (id: string) => void;
  selectedProductId: string;
  setSelectedProductId: (id: string) => void;
  selectedOrderId: string;
  setSelectedOrderId: (id: string) => void;
  cart: CartItem[];
  cartsByMode: ModeCarts;
  addToCart: (
    product: Product,
    packOverride?: { label: string; price: number; mrp: number },
    options?: { source?: AddCartSource; navigateToCartAfter?: boolean }
  ) => AddToCartOutcome;
  updateCartQuantity: (productId: string, delta: number, source?: AddCartSource) => void;
  clearCart: () => void;
  pendingCartConflict: PendingCartSwitch | null;
  confirmCartSwitch: () => void;
  cancelCartSwitch: () => void;
  appliedCoupon: OfferCoupon | null;
  applyCouponCode: (code: string | null) => { ok: boolean; message: string };
  billSummary: BillSummary;
  placeOrder: (
    paymentMethod?: string,
    options?: { transactionId?: string }
  ) => Promise<CheckoutActionResult>;
  startLiveOrderPayment: (
    orderId: string
  ) => Promise<{ ok: boolean; data?: PaymentStartResponse; error?: string }>;
  completeLiveMockPayment: (
    transactionId: string,
    orderId: string,
    outcome: 'success' | 'failed',
    amount?: number
  ) => Promise<{ ok: boolean; statusData?: PaymentStatusResponse; error?: string }>;
  checkLivePaymentStatus: (
    orderId: string
  ) => Promise<{ ok: boolean; data?: PaymentStatusResponse; error?: string }>;
  cancelLiveOrder: (orderId: string, reason?: string) => Promise<{ ok: boolean; error?: string }>;
  refreshLiveOrders: () => Promise<void>;
  loadLiveOrderDetails: (orderId: string) => Promise<{
    ok: boolean;
    order?: Order;
    paymentStatus?: PaymentStatusResponse;
    error?: string;
  }>;
  favorites: string[];
  toggleFavorite: (id: string) => void;
  claimedVouchers: string[];
  claimVoucher: (id: string) => void;
  // Admin & profile CRUD (offline-first + sync queue)
  upsertMart: (mart: Mart) => void;
  deleteMart: (id: string) => void;
  upsertCategory: (cat: Category) => void;
  deleteCategory: (id: string) => void;
  upsertProduct: (product: Product) => void;
  deleteProduct: (id: string) => void;
  upsertOffer: (offer: OfferCoupon) => void;
  deleteOffer: (id: string) => void;
  updateProfile: (profile: UserProfile) => void;
  // Connectivity & Sync
  isOnline: boolean;
  simulatedOffline: boolean;
  setSimulatedOffline: (v: boolean) => void;
  syncQueue: SyncMutation[];
  syncStatus: SyncStatus;
  lastSyncError: string | null;
  cachedImageCount: number;
  syncNow: () => Promise<void>;
  refreshImageCache: () => Promise<void>;
  // Gemini Photo Prefill into Admin
  geminiPrefill: (AnalyzedImageResult & { imageDataUrl?: string }) | null;
  setGeminiPrefill: (data: (AnalyzedImageResult & { imageDataUrl?: string }) | null) => void;
  // Supabase Auth & Role Identity
  isSupabaseReady: boolean;
  authStatus: AuthStatus;
  authUser: AuthUserSummary | null;
  meProfile: MeResponse | null;
  roleLabel: string;
  authLoading: boolean;
  authError: string | null;
  clearAuthError: () => void;
  signInWithEmail: (email: string, password: string) => Promise<AuthActionResult>;
  signUpWithEmail: (
    email: string,
    password: string,
    fullName?: string
  ) => Promise<AuthActionResult>;
  signOut: () => Promise<void>;
  refreshIdentity: () => Promise<MeResponse | null>;
  // Live Edge Function Catalog (/shop/* & /catalog/*)
  isUsingLiveCatalog: boolean;
  liveCatalogStatus: 'idle' | 'loading' | 'ready' | 'error';
  liveCatalogError: string | null;
  canAccessAdmin: boolean;
  isVerifyingAdminAccess: boolean;
  isMasterAdmin: boolean;
  isBusinessUser: boolean;
  businessStoreId: string | null;
  refreshLiveCatalog: () => Promise<void>;
  searchLiveStoreProducts: (
    storeId: string,
    query: string,
    barcode?: string
  ) => Promise<Product[] | null>;
  // Toast notification
  toast: string | null;
  showToast: (msg: string) => void;
  hydrated: boolean;
}

const PayMallContext = createContext<PayMallContextValue | null>(null);

function reconcileSeedMedia(savedDb: GroceryDatabase): GroceryDatabase {
  const needsUpgrade = (savedDb.version ?? 1) < INITIAL_DATABASE.version;
  const seedMartMap = new Map(INITIAL_DATABASE.marts.map((m) => [m.id, m.image]));
  const seedProdMap = new Map(INITIAL_DATABASE.products.map((p) => [p.id, p.image]));
  const seedBannerMap = new Map(INITIAL_DATABASE.banners.map((b) => [b.id, b.image]));

  const isLegacyUrl = (url: string) =>
    !url ||
    url.includes('lh3.googleusercontent.com/aida/') ||
    (needsUpgrade && url.startsWith('/images/'));

  const marts = (savedDb.marts ?? INITIAL_DATABASE.marts).map((m) =>
    isLegacyUrl(m.image) && seedMartMap.has(m.id)
      ? { ...m, image: seedMartMap.get(m.id)! }
      : m
  );

  const existingProducts = (savedDb.products ?? INITIAL_DATABASE.products).map((p) =>
    isLegacyUrl(p.image) && seedProdMap.has(p.id)
      ? { ...p, image: seedProdMap.get(p.id)! }
      : p
  );
  const existingProductIds = new Set(existingProducts.map((p) => p.id));
  const products = needsUpgrade
    ? [
        ...existingProducts,
        ...INITIAL_DATABASE.products.filter((p) => !existingProductIds.has(p.id)),
      ]
    : existingProducts;

  let banners = (savedDb.banners ?? INITIAL_DATABASE.banners).map((b) =>
    isLegacyUrl(b.image) && seedBannerMap.has(b.id)
      ? { ...b, image: seedBannerMap.get(b.id)! }
      : b
  );
  if (!banners.some((b) => b.placement === 'ad')) {
    const adSeed = INITIAL_DATABASE.banners.find((b) => b.placement === 'ad');
    if (adSeed) banners = [...banners, adSeed];
  }

  let offers = savedDb.offers ?? INITIAL_DATABASE.offers;
  if (!offers.some((o) => o.code === 'PAYMALL50')) {
    const paymall50Seed = INITIAL_DATABASE.offers.find((o) => o.code === 'PAYMALL50');
    if (paymall50Seed) offers = [paymall50Seed, ...offers];
  }

  return {
    ...savedDb,
    version: Math.max(savedDb.version ?? 1, INITIAL_DATABASE.version),
    marts,
    products,
    banners,
    offers,
  };
}

function getInitialRoute(): AppRoute {
  if (typeof window !== 'undefined') {
    const pathname = window.location.pathname.replace(/\/+$/, '');
    if (pathname === '/admin') {
      return 'admin';
    }
    const params = new URLSearchParams(window.location.search);
    if (params.get('autostart') === '1') {
      return 'home';
    }
    const page = params.get('page') as AppRoute | null;
    if (page) return page;
  }
  return 'splash';
}

export const PayMallProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { isOnline, simulatedOffline, setSimulatedOffline } = useOnlineStatus();

  const [route, setRoute] = useState<AppRoute>(getInitialRoute);
  const [history, setHistory] = useState<AppRoute[]>([]);
  const [hydrated, setHydrated] = useState(false);

  const [database, setDatabase] = useState<GroceryDatabase>(INITIAL_DATABASE);
  const [cartsByMode, setCartsByMode] = useState<ModeCarts>({ instore: [], online: [] });
  const [syncQueue, setSyncQueue] = useState<SyncMutation[]>([]);
  const [appliedCouponByMode, setAppliedCouponByMode] = useState<ModeCoupons>({
    instore: null,
    online: null,
  });
  const [pendingCartConflict, setPendingCartConflict] = useState<PendingCartSwitch | null>(null);
  const [hasChosenMart, setHasChosenMart] = useState<boolean>(() => {
    const initial = getInitialRoute();
    return initial === 'mart' || initial === 'product';
  });
  const [pendingScanMartSelection, setPendingScanMartSelection] = useState<boolean>(false);
  const [mode, setModeState] = useState<ShoppingMode>('instore');
  const [fulfillment, setFulfillmentState] = useState<FulfillmentType>('instore');
  const [selectedMartId, setSelectedMartIdState] = useState<string>('mart-fresh');
  const [selectedProductId, setSelectedProductId] = useState<string>('prod-kurkure');
  const [selectedOrderId, setSelectedOrderId] = useState<string>(INITIAL_DATABASE.orders[0]?.id ?? '');
  const [favorites, setFavorites] = useState<string[]>([]);
  const [claimedVouchers, setClaimedVouchers] = useState<string[]>([]);

  const [syncStatus, setSyncStatus] = useState<SyncStatus>('idle');
  const [lastSyncError, setLastSyncError] = useState<string | null>(null);
  const [cachedImageCount, setCachedImageCount] = useState<number>(0);
  const [toast, setToast] = useState<string | null>(null);
  const [geminiPrefill, setGeminiPrefill] = useState<(AnalyzedImageResult & { imageDataUrl?: string }) | null>(null);

  const [authStatus, setAuthStatus] = useState<AuthStatus>(
    isSupabaseConfigured ? 'loading' : 'unconfigured'
  );
  const [identityChecking, setIdentityChecking] = useState<boolean>(isSupabaseConfigured);
  const [authUser, setAuthUser] = useState<AuthUserSummary | null>(null);
  const [meProfile, setMeProfile] = useState<MeResponse | null>(null);
  const [authLoading, setAuthLoading] = useState<boolean>(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [liveCatalogStatus, setLiveCatalogStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [liveCatalogError, setLiveCatalogError] = useState<string | null>(null);

  const syncQueueRef = useRef<SyncMutation[]>(syncQueue);
  syncQueueRef.current = syncQueue;

  const isSyncingRef = useRef(false);
  const isLiveFetchingRef = useRef(false);
  const pendingLiveRefetchRef = useRef(false);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 3200);
  }, []);

  const persistQueue = useCallback((nextQueue: SyncMutation[]) => {
    setSyncQueue(nextQueue);
    syncQueueRef.current = nextQueue;
    void idbSet('syncQueue', nextQueue);
  }, []);

  const persistDb = useCallback((nextDb: GroceryDatabase) => {
    setDatabase(nextDb);
    void idbSet('database', nextDb);
  }, []);

  const isUsingLiveCatalog = authStatus === 'authenticated' && isSupabaseConfigured;
  const isVerifyingAdminAccess = authStatus === 'loading' || identityChecking;
  const isMasterAdmin = authStatus === 'authenticated' && isMasterAdminUser(meProfile);
  const canAccessAdmin = authStatus === 'authenticated' && canAccessAdminPanel(meProfile);
  const isBusinessUser = authStatus === 'authenticated' && hasOwnerOrStaffRole(meProfile);
  const businessStoreId = getBusinessStoreId(meProfile);

  const businessStoreIdRef = useRef<string | null>(businessStoreId);
  businessStoreIdRef.current = businessStoreId;
  const refreshLiveCatalogRef = useRef<(() => Promise<void>) | null>(null);

  const applyLiveSnapshot = useCallback(
    (liveMarts: Mart[], liveCategories: Category[], liveProducts: Product[]) => {
      setDatabase((prev) => {
        const nextDb: GroceryDatabase = {
          ...prev,
          marts: liveMarts,
          categories: liveCategories,
          products: liveProducts,
          lastSyncedAt: new Date().toISOString(),
        };
        if (authUser?.id) {
          void idbSet(`liveCatalog_${authUser.id}`, {
            marts: liveMarts,
            categories: liveCategories,
            products: liveProducts,
            updatedAt: nextDb.lastSyncedAt,
          });
        }
        void prefetchInventoryImages(nextDb).then((cnt) => setCachedImageCount(cnt));
        return nextDb;
      });

      setSelectedMartIdState((prevMartId) => {
        if (businessStoreId && liveMarts.some((m) => m.id === businessStoreId)) {
          return businessStoreId;
        }
        if (liveMarts.some((m) => m.id === prevMartId)) {
          return prevMartId;
        }
        return liveMarts[0]?.id ?? '';
      });

      setSelectedProductId((prevProdId) => {
        if (liveProducts.some((p) => p.id === prevProdId)) {
          return prevProdId;
        }
        return liveProducts[0]?.id ?? '';
      });
    },
    [authUser?.id, businessStoreId]
  );

  const refreshLiveCatalog = useCallback(async () => {
    if (!isSupabaseConfigured || authStatus !== 'authenticated') return;
    if (isLiveFetchingRef.current) {
      pendingLiveRefetchRef.current = true;
      return;
    }

    const cacheKey = authUser?.id ? `liveCatalog_${authUser.id}` : null;

    if (!isOnline) {
      if (cacheKey) {
        const cached = await idbGet<{
          marts: Mart[];
          categories: Category[];
          products: Product[];
        }>(cacheKey);
        if (cached) {
          applyLiveSnapshot(cached.marts, cached.categories, cached.products);
          setLiveCatalogStatus('ready');
          setLiveCatalogError(null);
          return;
        }
      }
      setLiveCatalogStatus('error');
      setLiveCatalogError('Offline — cached store inventory will sync once connected.');
      return;
    }

    isLiveFetchingRef.current = true;
    setLiveCatalogStatus((prev) => (prev === 'ready' ? 'ready' : 'loading'));
    setLiveCatalogError(null);

    try {
      const storesRes = await fetchShopStores();
      if (!storesRes.ok || !storesRes.data) {
        const bootResp = await fetch('/api/bootstrap');
        if (bootResp.ok) {
          const bootDb = (await bootResp.json()) as GroceryDatabase;
          setDatabase((prev) => ({
            ...prev,
            marts: bootDb.marts ?? prev.marts,
            categories: bootDb.categories ?? prev.categories,
            products: bootDb.products ?? prev.products,
            offers: bootDb.offers ?? prev.offers,
            banners: bootDb.banners ?? prev.banners,
            lastSyncedAt: new Date().toISOString(),
          }));
          applyLiveSnapshot(
            bootDb.marts ?? [],
            bootDb.categories ?? [],
            bootDb.products ?? []
          );
          setLiveCatalogStatus('ready');
          setLiveCatalogError(null);
          setSyncStatus('synced');
          return;
        }
        throw new Error(storesRes.error || 'Could not load stores from /api/bootstrap');
      }

      const rawStores = storesRes.data.stores ?? [];
      const liveMarts = rawStores.map((s, idx) => mapShopStoreToMart(s, idx));

      const targetStores = rawStores.slice(0, 6);
      const productResponses = await Promise.all(
        targetStores.map(async (s) => ({
          storeId: s.store_id,
          res: await fetchStoreProducts(s.store_id, { limit: 100 }),
        }))
      );

      const mergedProducts: Product[] = [];
      const prodKeySet = new Set<string>();

      for (const { storeId, res } of productResponses) {
        if (res.ok && res.data?.products) {
          for (const sp of res.data.products) {
            const mapped = mapShopProductToProduct(sp, storeId);
            const key = `${storeId}:${mapped.id}`;
            if (!prodKeySet.has(key)) {
              prodKeySet.add(key);
              mergedProducts.push(mapped);
            }
          }
        }
      }

      // Enrich business user's store with exact stock, low-stock threshold, and cost price from /catalog/items
      const activeBusinessStoreId = businessStoreIdRef.current;
      if (activeBusinessStoreId) {
        const allCatalogItems: import('../lib/shopApi').CatalogItem[] = [];
        let offset = 0;
        const pageSize = 200;
        while (true) {
          const catRes = await fetchCatalogItems({ limit: pageSize, offset });
          if (!catRes.ok || !catRes.data?.items) break;
          allCatalogItems.push(...catRes.data.items);
          if (
            catRes.data.items.length < pageSize ||
            allCatalogItems.length >= (catRes.data.total ?? 0)
          ) {
            break;
          }
          offset += pageSize;
        }
        if (allCatalogItems.length > 0) {
          const catalogById = new Map(allCatalogItems.map((it) => [it.product_id, it]));
          for (let i = 0; i < mergedProducts.length; i++) {
            const existing = mergedProducts[i];
            if (existing.martId === activeBusinessStoreId && catalogById.has(existing.id)) {
              mergedProducts[i] = mapCatalogItemToProduct(
                catalogById.get(existing.id)!,
                activeBusinessStoreId
              );
              catalogById.delete(existing.id);
            }
          }
          for (const remainingItem of catalogById.values()) {
            mergedProducts.push(mapCatalogItemToProduct(remainingItem, activeBusinessStoreId));
          }
        }
      }

      const liveCategories = deriveCategoriesFromProducts(mergedProducts);
      applyLiveSnapshot(liveMarts, liveCategories, mergedProducts);
      setLiveCatalogStatus('ready');
      setSyncStatus('synced');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unable to load live store catalog';
      if (cacheKey) {
        const cached = await idbGet<{
          marts: Mart[];
          categories: Category[];
          products: Product[];
        }>(cacheKey);
        if (cached) {
          applyLiveSnapshot(cached.marts, cached.categories, cached.products);
          setLiveCatalogStatus('ready');
          setLiveCatalogError(msg);
          return;
        }
      }
      setLiveCatalogStatus('error');
      setLiveCatalogError(msg);
    } finally {
      isLiveFetchingRef.current = false;
      if (pendingLiveRefetchRef.current) {
        pendingLiveRefetchRef.current = false;
        void refreshLiveCatalogRef.current?.();
      }
    }
  }, [applyLiveSnapshot, authStatus, authUser?.id, businessStoreId, isOnline]);

  refreshLiveCatalogRef.current = refreshLiveCatalog;

  const searchLiveStoreProducts = useCallback(
    async (storeId: string, q: string, barcode?: string): Promise<Product[] | null> => {
      if (!isUsingLiveCatalog || !isOnline || !storeId) return null;
      const res = await fetchStoreProducts(storeId, { q, barcode, limit: 60 });
      if (!res.ok || !res.data) return null;
      const mapped = res.data.products.map((sp) => mapShopProductToProduct(sp, storeId));
      const activeBusinessStoreId = businessStoreIdRef.current;
      if (activeBusinessStoreId && storeId === activeBusinessStoreId) {
        const catRes = await fetchCatalogItems({ q: q || undefined, limit: 200 });
        if (catRes.ok && catRes.data?.items) {
          const byId = new Map(catRes.data.items.map((it) => [it.product_id, it]));
          return mapped.map((p) =>
            byId.has(p.id) ? mapCatalogItemToProduct(byId.get(p.id)!, storeId) : p
          );
        }
      }
      return mapped;
    },
    [isOnline, isUsingLiveCatalog]
  );

  const refreshLiveOrders = useCallback(async () => {
    if (!isSupabaseConfigured || authStatus !== 'authenticated') return;
    const cacheKey = authUser?.id ? `liveOrders_${authUser.id}` : null;

    if (!isOnline) {
      if (cacheKey) {
        const cached = await idbGet<Order[]>(cacheKey);
        if (cached) {
          setDatabase((prev) => ({ ...prev, orders: cached }));
        }
      }
      return;
    }

    const res = await fetchShopOrders();
    if (!res.ok || !res.data?.orders) return;

    setDatabase((prev) => {
      const martMap = new Map(prev.marts.map((m) => [m.id, m]));
      const existingOrderMap = new Map(prev.orders.map((o) => [o.id, o]));
      const mapped = res.data!.orders.map((apiOrd) => {
        const mart = martMap.get(apiOrd.store_id);
        const existing = existingOrderMap.get(apiOrd.order_id);
        return mapApiOrderToOrder(apiOrd, {
          storeName: mart?.name ?? apiOrd.stores?.name,
          storeImage: mart?.image,
          items: existing?.items?.length ? existing.items : apiOrd.items,
          paymentMethod: existing?.paymentMethod ?? apiOrd.payment_method ?? undefined,
        });
      });

      if (cacheKey) {
        void idbSet(cacheKey, mapped);
      }
      return {
        ...prev,
        orders: mapped,
      };
    });
  }, [authStatus, authUser?.id, isOnline]);

  const syncWithServer = useCallback(
    async (queueOverride?: SyncMutation[]) => {
      if (authStatus === 'authenticated' && isSupabaseConfigured) {
        await refreshLiveCatalog();
        await refreshLiveOrders();
        return;
      }

      if (!isOnline || isSyncingRef.current) {
        if (!isOnline) setSyncStatus('offline');
        return;
      }

      const pending = queueOverride ?? syncQueueRef.current;
      isSyncingRef.current = true;
      setSyncStatus('syncing');
      setLastSyncError(null);

      try {
        let serverDb: GroceryDatabase | null = null;

        if (pending.length > 0) {
          const resp = await fetch('/api/sync', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ mutations: pending }),
          });
          if (!resp.ok) {
            throw new Error(`Sync failed (${resp.status})`);
          }
          const data = (await resp.json()) as {
            syncedIds: string[];
            database: GroceryDatabase;
          };
          const syncedSet = new Set(data.syncedIds ?? []);
          const remaining = syncQueueRef.current.filter((m) => !syncedSet.has(m.mutationId));
          persistQueue(remaining);
          serverDb = data.database;
        } else {
          const resp = await fetch('/api/bootstrap');
          if (!resp.ok) {
            throw new Error(`Bootstrap failed (${resp.status})`);
          }
          serverDb = (await resp.json()) as GroceryDatabase;
        }

        if (serverDb) {
          const reconciled = reconcileWithServer(serverDb, syncQueueRef.current);
          persistDb(reconciled);
          void prefetchInventoryImages(reconciled).then((cnt) => setCachedImageCount(cnt));
        }
        setSyncStatus('synced');
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Unable to reach server';
        setLastSyncError(msg);
        setSyncStatus(isOnline ? 'error' : 'offline');
      } finally {
        isSyncingRef.current = false;
      }
    },
    [authStatus, isOnline, persistDb, persistQueue, refreshLiveCatalog]
  );

  // Hydrate offline IndexedDB state on mount, then sync with server
  useEffect(() => {
    let active = true;
    (async () => {
      const saved = await loadOfflineState();
      if (!active) return;

      const initialDb = saved.database ? reconcileSeedMedia(saved.database) : INITIAL_DATABASE;
      setDatabase(initialDb);
      if (saved.database && initialDb.version !== saved.database.version) {
        void idbSet('database', initialDb);
      }
      const restoredMode = saved.mode ?? 'instore';
      const restoredCarts = saved.cartsByMode ?? { instore: [], online: [] };
      const restoredActiveCart = restoredCarts[restoredMode] ?? [];
      setCartsByMode(restoredCarts);
      setSyncQueue(saved.syncQueue ?? []);
      syncQueueRef.current = saved.syncQueue ?? [];
      setAppliedCouponByMode(saved.appliedCouponByMode ?? { instore: null, online: null });
      setModeState(restoredMode);
      setFulfillmentState(saved.fulfillment ?? 'instore');
      if (restoredActiveCart.length > 0 && restoredActiveCart[0]?.martId) {
        setSelectedMartIdState(restoredActiveCart[0].martId);
        setHasChosenMart(true);
      } else {
        setSelectedMartIdState(saved.selectedMartId ?? 'mart-fresh');
      }
      setFavorites(saved.favorites ?? []);
      setClaimedVouchers(saved.claimedVouchers ?? []);
      setHydrated(true);

      const count = await getCachedImageCount();
      if (active) setCachedImageCount(count);
      void prefetchInventoryImages(initialDb).then((c) => {
        if (active) setCachedImageCount(c);
      });
    })();

    return () => {
      active = false;
    };
  }, []);

  // Trigger sync once hydrated and whenever connectivity recovers
  useEffect(() => {
    if (!hydrated) return;
    if (isOnline) {
      void syncWithServer();
    } else {
      setSyncStatus('offline');
    }
  }, [hydrated, isOnline, syncWithServer]);

  const refreshIdentity = useCallback(async (accessTokenOverride?: string): Promise<MeResponse | null> => {
    if (!isSupabaseConfigured || !supabase) return null;
    setIdentityChecking(true);
    try {
      const res = await fetchMe(accessTokenOverride);
      if (res.ok && res.data) {
        setMeProfile(res.data);
        return res.data;
      }
      return null;
    } finally {
      setIdentityChecking(false);
    }
  }, []);

  // Restore Supabase Auth session & listen to auth state changes
  useEffect(() => {
    if (!isSupabaseConfigured || !supabase) {
      setAuthStatus('unconfigured');
      setIdentityChecking(false);
      return;
    }

    let active = true;

    (async () => {
      try {
        const { data } = await supabase.auth.getSession();
        if (!active) return;

        const session = data.session;
        if (session?.user) {
          setAuthUser({
            id: session.user.id,
            email: session.user.email ?? '',
          });
          setAuthStatus('authenticated');
          const me = await refreshIdentity(session.access_token);
          if (!active) return;

          if (typeof window !== 'undefined') {
            const params = new URLSearchParams(window.location.search);
            if (!params.has('page') && !params.has('autostart')) {
              const target = resolvePostLoginRoute(me);
              setRoute((current) => (current === 'splash' ? target : current));
            }
          }
        } else {
          setAuthStatus('guest');
          setIdentityChecking(false);
        }
      } catch {
        if (!active) return;
        setAuthStatus('guest');
        setIdentityChecking(false);
      }
    })();

    const { data: listener } = supabase.auth.onAuthStateChange((event, session) => {
      if (!active) return;
      if (event === 'SIGNED_OUT' || !session?.user) {
        setAuthUser(null);
        setMeProfile(null);
        setAuthStatus('guest');
        setIdentityChecking(false);
        return;
      }
      setAuthUser({
        id: session.user.id,
        email: session.user.email ?? '',
      });
      setAuthStatus('authenticated');
      if (event === 'TOKEN_REFRESHED') {
        void refreshIdentity(session.access_token);
      }
    });

    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, [refreshIdentity]);

  // Redirect away from admin route if signed-in user does not have owner or staff role
  useEffect(() => {
    if (
      route === 'admin' &&
      !isVerifyingAdminAccess &&
      authStatus === 'authenticated' &&
      !canAccessAdmin
    ) {
      setRoute('home');
      if (typeof window !== 'undefined' && window.location.pathname.replace(/\/+$/, '') === '/admin') {
        window.history.replaceState({}, '', '/');
      }
      showToast('Admin panel is restricted to store owners and staff.');
    }
  }, [authStatus, canAccessAdmin, isVerifyingAdminAccess, route, showToast]);

  // Keep browser URL in sync with /admin and support browser back/forward
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onPopState = () => {
      const pathname = window.location.pathname.replace(/\/+$/, '');
      if (pathname === '/admin') {
        setRoute('admin');
      } else {
        setRoute((prev) => (prev === 'admin' ? 'home' : prev));
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // Whenever signed in with Supabase, clear dummy marts/products/orders immediately and sync live Edge Function data
  useEffect(() => {
    if (authStatus !== 'authenticated' || !authUser?.id || !isSupabaseConfigured || identityChecking) {
      return;
    }
    let active = true;
    (async () => {
      const [cachedCatalog, cachedOrders] = await Promise.all([
        idbGet<{
          marts: Mart[];
          categories: Category[];
          products: Product[];
        }>(`liveCatalog_${authUser.id}`),
        idbGet<Order[]>(`liveOrders_${authUser.id}`),
      ]);
      if (!active) return;

      if (cachedCatalog) {
        applyLiveSnapshot(cachedCatalog.marts, cachedCatalog.categories, cachedCatalog.products);
        setLiveCatalogStatus('ready');
      } else {
        // Never leave dummy seed marts/products visible while loading live backend data
        setDatabase((prev) => ({
          ...prev,
          marts: [],
          categories: [],
          products: [],
        }));
        setLiveCatalogStatus('loading');
      }

      if (cachedOrders) {
        setDatabase((prev) => ({ ...prev, orders: cachedOrders }));
      } else {
        setDatabase((prev) => ({ ...prev, orders: [] }));
      }

      await refreshLiveCatalog();
      await refreshLiveOrders();
    })();
    return () => {
      active = false;
    };
  }, [applyLiveSnapshot, authStatus, authUser?.id, businessStoreId, identityChecking, refreshLiveCatalog, refreshLiveOrders]);

  const navigate = useCallback(
    (to: AppRoute, options?: { martId?: string; productId?: string; orderId?: string }) => {
      if (to === 'admin' && !canAccessAdmin) {
        showToast('Admin panel is restricted to store owners and staff.');
        return;
      }

      if (to === 'scan' && !options?.martId && !hasChosenMart && cartsByMode.instore.length === 0) {
        setPendingScanMartSelection(true);
        return;
      }

      if (options?.martId) {
        setSelectedMartIdState(options.martId);
        void idbSet('selectedMartId', options.martId);
        if (to === 'mart' || to === 'scan' || to === 'product') {
          setHasChosenMart(true);
        }
      } else if (to === 'mart') {
        setHasChosenMart(true);
      }

      if (options?.productId) {
        setSelectedProductId(options.productId);
      }
      if (options?.orderId) {
        setSelectedOrderId(options.orderId);
      }
      setHistory((prev) => (prev[prev.length - 1] === route ? prev : [...prev.slice(-10), route]));
      setRoute(to);
      if (typeof window !== 'undefined') {
        const currentPath = window.location.pathname.replace(/\/+$/, '');
        if (to === 'admin' && currentPath !== '/admin') {
          window.history.pushState({}, '', '/admin');
        } else if (to !== 'admin' && currentPath === '/admin') {
          window.history.pushState({}, '', '/');
        }
      }
      window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
    },
    [canAccessAdmin, cartsByMode.instore.length, hasChosenMart, route, showToast]
  );

  const selectMart = useCallback(
    (martId: string) => {
      const activeCart = cartsByMode[mode];
      const switchEval = evaluateMartSwitch(activeCart, martId);

      if (switchEval.status === 'mart_conflict' && switchEval.existingMartId) {
        const existingMartName =
          database.marts.find((m) => m.id === switchEval.existingMartId)?.name ?? 'another mart';
        const newMartName =
          database.marts.find((m) => m.id === martId)?.name ?? 'this mart';
        setPendingCartConflict({
          kind: 'switch_mart',
          mode,
          existingMartId: switchEval.existingMartId,
          existingMartName,
          existingItemCount: switchEval.existingItemCount ?? activeCart.length,
          newMartId: martId,
          newMartName,
        });
        return;
      }

      setHasChosenMart(true);
      navigate('mart', { martId });
    },
    [cartsByMode, database.marts, mode, navigate]
  );

  const confirmMartForScan = useCallback(
    (martId: string) => {
      setPendingScanMartSelection(false);
      setHasChosenMart(true);
      navigate('scan', { martId });
    },
    [navigate]
  );

  const dismissMartSelectorForScan = useCallback(() => {
    setPendingScanMartSelection(false);
    if (route !== 'home') {
      navigate('home');
    }
  }, [navigate, route]);

  const goBack = useCallback(() => {
    setHistory((prev) => {
      if (prev.length === 0) {
        setRoute('home');
        if (typeof window !== 'undefined' && window.location.pathname.replace(/\/+$/, '') === '/admin') {
          window.history.pushState({}, '', '/');
        }
        return prev;
      }
      const next = [...prev];
      const last = next.pop() ?? 'home';
      const target = last === 'splash' || (last === 'admin' && !canAccessAdmin) ? 'home' : last;
      setRoute(target);
      if (typeof window !== 'undefined') {
        const currentPath = window.location.pathname.replace(/\/+$/, '');
        if (target === 'admin' && currentPath !== '/admin') {
          window.history.pushState({}, '', '/admin');
        } else if (target !== 'admin' && currentPath === '/admin') {
          window.history.pushState({}, '', '/');
        }
      }
      return next;
    });
  }, [canAccessAdmin]);

  const setMode = useCallback(
    (nextMode: ShoppingMode) => {
      setPendingCartConflict(null);
      setPendingScanMartSelection(false);
      setModeState(nextMode);
      void idbSet('mode', nextMode);
      const nextFulfillment: FulfillmentType = nextMode === 'instore' ? 'instore' : 'delivery';
      setFulfillmentState(nextFulfillment);
      void idbSet('fulfillment', nextFulfillment);
      const activeCartForNextMode = cartsByMode[nextMode] ?? [];
      if (activeCartForNextMode.length > 0 && activeCartForNextMode[0]?.martId) {
        setHasChosenMart(true);
        setSelectedMartIdState(activeCartForNextMode[0].martId);
        void idbSet('selectedMartId', activeCartForNextMode[0].martId);
      } else {
        setHasChosenMart(false);
        const matchingMart = database.marts.find((m) => m.mode === nextMode);
        if (matchingMart) {
          setSelectedMartIdState(matchingMart.id);
          void idbSet('selectedMartId', matchingMart.id);
        }
      }
    },
    [cartsByMode, database.marts]
  );

  const setFulfillment = useCallback((nextFulfillment: FulfillmentType) => {
    setFulfillmentState(nextFulfillment);
    void idbSet('fulfillment', nextFulfillment);
  }, []);

  const setSelectedMartId = useCallback((id: string) => {
    setSelectedMartIdState(id);
    void idbSet('selectedMartId', id);
  }, []);

  const commitMutation = useCallback(
    (type: SyncMutation['type'], payload: unknown, toastMsg?: string) => {
      const mutation = createMutation(type, payload);
      const nextDb = applyOptimisticMutation(database, mutation);
      const nextQueue = enqueueMutation(syncQueueRef.current, mutation);
      persistDb(nextDb);
      persistQueue(nextQueue);
      if (toastMsg) {
        showToast(isOnline ? toastMsg : `${toastMsg} (saved offline, will sync)`);
      }
      if (isOnline) {
        void syncWithServer(nextQueue);
      } else {
        setSyncStatus('offline');
      }
    },
    [database, isOnline, persistDb, persistQueue, showToast, syncWithServer]
  );

  const cart = cartsByMode[mode];
  const appliedCouponCode = appliedCouponByMode[mode];

  const persistModeCarts = useCallback(
    (nextCarts: ModeCarts, activeMode: ShoppingMode) => {
      setCartsByMode(nextCarts);
      void idbSet('cartsByMode', nextCarts);
      void idbSet('cart', nextCarts[activeMode]);
    },
    []
  );

  const persistModeCoupons = useCallback(
    (nextCoupons: ModeCoupons, activeMode: ShoppingMode) => {
      setAppliedCouponByMode(nextCoupons);
      void idbSet('appliedCouponByMode', nextCoupons);
      void idbSet('appliedCouponCode', nextCoupons[activeMode]);
    },
    []
  );

  const addToCart = useCallback(
    (
      product: Product,
      packOverride?: { label: string; price: number; mrp: number },
      options?: { source?: AddCartSource; navigateToCartAfter?: boolean }
    ): AddToCartOutcome => {
      const source: AddCartSource = options?.source ?? 'browse';
      const activeCart = cartsByMode[mode];
      const evaluation = evaluateAddToCart(activeCart, product, mode, source);

      if (evaluation.status === 'out_of_stock') {
        showToast(`${product.name} is currently out of stock`);
        return 'blocked';
      }

      if (evaluation.status === 'blocked_instore') {
        showToast('Scan or enter the barcode to add items in In-store mode');
        return 'blocked';
      }

      if (evaluation.status === 'mart_conflict' && evaluation.existingMartId) {
        const existingMartName =
          database.marts.find((m) => m.id === evaluation.existingMartId)?.name ?? 'another mart';
        const newMartName =
          database.marts.find((m) => m.id === product.martId)?.name ?? 'this mart';
        setPendingCartConflict({
          kind: 'add_product',
          product,
          packOverride,
          source,
          mode,
          existingMartId: evaluation.existingMartId,
          existingMartName,
          existingItemCount: evaluation.existingItemCount ?? activeCart.length,
          newMartId: product.martId,
          newMartName,
          navigateToCartAfter: options?.navigateToCartAfter,
        });
        return 'conflict';
      }

      const nextActiveCart = upsertCartItem(activeCart, product, packOverride);
      const nextCartsByMode: ModeCarts = {
        ...cartsByMode,
        [mode]: nextActiveCart,
      };
      persistModeCarts(nextCartsByMode, mode);
      setHasChosenMart(true);

      const nextTotalForProduct = nextActiveCart
        .filter((i) => i.productId === product.id && i.martId === product.martId)
        .reduce((s, i) => s + i.quantity, 0);

      if (isUsingLiveCatalog && isOnline && isUuid(product.martId) && isUuid(product.id)) {
        void setShopCartItem({
          store_id: product.martId,
          product_id: product.id,
          quantity: nextTotalForProduct,
          unit_price: packOverride?.price ?? product.price,
          unit_mrp: packOverride?.mrp ?? product.mrp,
          name: product.name,
          weight: packOverride?.label ?? product.weight,
          image: product.image,
        }).catch(() => undefined);
      }

      showToast(`${product.name} added to ${mode === 'instore' ? 'in-store' : 'online'} cart`);
      return 'added';
    },
    [
      cartsByMode,
      database.marts,
      isOnline,
      mode,
      persistModeCarts,
      showToast,
    ]
  );

  const confirmCartSwitch = useCallback(() => {
    const conflict = pendingCartConflict;
    if (!conflict) return;

    const targetMode = conflict.mode;

    if (conflict.kind === 'switch_mart' || !conflict.product) {
      const nextCartsByMode: ModeCarts = {
        ...cartsByMode,
        [targetMode]: [],
      };
      persistModeCarts(nextCartsByMode, targetMode);

      const nextCoupons: ModeCoupons = {
        ...appliedCouponByMode,
        [targetMode]: null,
      };
      persistModeCoupons(nextCoupons, targetMode);

      if (isOnline && conflict.existingMartId) {
        void clearShopCart(conflict.existingMartId).catch(() => undefined);
      }

      setPendingCartConflict(null);
      setHasChosenMart(true);
      setSelectedMartIdState(conflict.newMartId);
      void idbSet('selectedMartId', conflict.newMartId);
      showToast(`Cleared previous cart and switched to ${conflict.newMartName}`);
      setHistory((prev) => (prev[prev.length - 1] === route ? prev : [...prev.slice(-10), route]));
      setRoute('mart');
      window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
      return;
    }

    const nextActiveCart = upsertCartItem([], conflict.product, conflict.packOverride);
    const nextCartsByMode: ModeCarts = {
      ...cartsByMode,
      [targetMode]: nextActiveCart,
    };
    persistModeCarts(nextCartsByMode, targetMode);

    const nextCoupons: ModeCoupons = {
      ...appliedCouponByMode,
      [targetMode]: null,
    };
    persistModeCoupons(nextCoupons, targetMode);

    if (isOnline) {
      if (conflict.existingMartId) {
        void clearShopCart(conflict.existingMartId).catch(() => undefined);
      }
      void setShopCartItem({
        store_id: conflict.product.martId,
        product_id: conflict.product.id,
        quantity: 1,
        unit_price: conflict.packOverride?.price ?? conflict.product.price,
        unit_mrp: conflict.packOverride?.mrp ?? conflict.product.mrp,
        name: conflict.product.name,
        weight: conflict.packOverride?.label ?? conflict.product.weight,
        image: conflict.product.image,
      }).catch(() => undefined);
    }

    setPendingCartConflict(null);
    setHasChosenMart(true);
    setSelectedMartIdState(conflict.product.martId);
    void idbSet('selectedMartId', conflict.product.martId);
    showToast(`Cleared previous cart and added ${conflict.product.name}`);

    if (conflict.navigateToCartAfter) {
      setHistory((prev) => (prev[prev.length - 1] === route ? prev : [...prev.slice(-10), route]));
      setRoute('cart');
      window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
    }
  }, [
    appliedCouponByMode,
    cartsByMode,
    isOnline,
    pendingCartConflict,
    persistModeCarts,
    persistModeCoupons,
    route,
    showToast,
  ]);

  const cancelCartSwitch = useCallback(() => {
    setPendingCartConflict(null);
  }, []);

  const updateCartQuantity = useCallback(
    (productId: string, delta: number, source: AddCartSource = 'browse') => {
      const activeCart = cartsByMode[mode];
      const { next: nextActiveCart, blockedInstore } = adjustCartItemQuantity(
        activeCart,
        productId,
        delta,
        mode,
        source
      );

      if (blockedInstore) {
        showToast('Scan or enter the barcode to add more units in In-store mode');
        return;
      }

      const matchingItem = activeCart.find((i) => i.productId === productId);
      const targetStoreId = matchingItem?.martId ?? null;
      const nextQtyForProduct = targetStoreId
        ? nextActiveCart
            .filter((i) => i.productId === productId && i.martId === targetStoreId)
            .reduce((s, i) => s + i.quantity, 0)
        : 0;

      const nextCartsByMode: ModeCarts = {
        ...cartsByMode,
        [mode]: nextActiveCart,
      };
      persistModeCarts(nextCartsByMode, mode);

      if (isUsingLiveCatalog && isOnline && targetStoreId && isUuid(targetStoreId) && isUuid(productId)) {
        void setShopCartItem({
          store_id: targetStoreId,
          product_id: productId,
          quantity: nextQtyForProduct,
          unit_price: matchingItem?.price,
          unit_mrp: matchingItem?.mrp,
          name: matchingItem?.name,
          weight: matchingItem?.weight,
          image: matchingItem?.image,
        }).catch(() => undefined);
      }
    },
    [cartsByMode, isOnline, mode, persistModeCarts, showToast]
  );

  const clearCart = useCallback(() => {
    const activeCart = cartsByMode[mode];
    const storeIds = new Set(activeCart.map((i) => i.martId).filter(Boolean));
    persistModeCarts(
      {
        ...cartsByMode,
        [mode]: [],
      },
      mode
    );
    persistModeCoupons(
      {
        ...appliedCouponByMode,
        [mode]: null,
      },
      mode
    );

    if (isUsingLiveCatalog && isOnline && storeIds.size > 0) {
      for (const sid of storeIds) {
        if (isUuid(sid)) {
          void clearShopCart(sid).catch(() => undefined);
        }
      }
    }
  }, [
    appliedCouponByMode,
    cartsByMode,
    isOnline,
    mode,
    persistModeCarts,
    persistModeCoupons,
  ]);

  const appliedCoupon = useMemo(
    () => database.offers.find((o) => o.code === appliedCouponCode) ?? null,
    [appliedCouponCode, database.offers]
  );

  const billSummary = useMemo(
    () => calculateCartSummary(cart, mode, fulfillment, appliedCoupon),
    [appliedCoupon, cart, fulfillment, mode]
  );

  const applyCouponCode = useCallback(
    (code: string | null) => {
      if (!code) {
        persistModeCoupons(
          {
            ...appliedCouponByMode,
            [mode]: null,
          },
          mode
        );
        return { ok: true, message: 'Coupon removed' };
      }
      const offer = database.offers.find(
        (o) => o.code.toUpperCase() === code.trim().toUpperCase()
      );
      if (!offer) {
        return { ok: false, message: 'Invalid coupon code' };
      }
      persistModeCoupons(
        {
          ...appliedCouponByMode,
          [mode]: offer.code,
        },
        mode
      );
      showToast(`Coupon ${offer.code} applied`);
      return { ok: true, message: `Coupon ${offer.code} applied` };
    },
    [appliedCouponByMode, database.offers, mode, persistModeCoupons, showToast]
  );

  const upsertLiveOrderInState = useCallback(
    (order: Order) => {
      setDatabase((prev) => {
        const exists = prev.orders.some((o) => o.id === order.id);
        const nextOrders = exists
          ? prev.orders.map((o) => (o.id === order.id ? { ...o, ...order } : o))
          : [order, ...prev.orders];
        if (authUser?.id) {
          void idbSet(`liveOrders_${authUser.id}`, nextOrders);
        }
        return { ...prev, orders: nextOrders };
      });
    },
    [authUser?.id]
  );

  const placeOrder = useCallback(
    async (
      paymentMethod = 'UPI',
      options?: { transactionId?: string }
    ): Promise<CheckoutActionResult> => {
      if (cart.length === 0) {
        return { ok: false, error: 'Your cart is empty.' };
      }

      if (isUsingLiveCatalog) {
        if (!isOnline) {
          const msg = 'Connect to the internet to check out and complete payment.';
          showToast(msg);
          return { ok: false, error: msg };
        }

        const primaryStoreId = cart[0].martId;
        const storeItems = cart.filter((i) => i.martId === primaryStoreId);
        if (!primaryStoreId || storeItems.length === 0) {
          const msg = 'No valid store items in your cart.';
          showToast(msg);
          return { ok: false, error: msg };
        }

        try {
          // Sync Express backend cart to match local cart cleanly before checkout
          const clearRes = await clearShopCart(primaryStoreId);
          if (!clearRes.ok && clearRes.status === 0) {
            const msg = clearRes.error || 'Unable to reach store checkout server.';
            showToast(msg);
            return { ok: false, error: msg };
          }

          const qtyByProduct = new Map<string, { qty: number; sample: CartItem }>();
          for (const item of storeItems) {
            const existing = qtyByProduct.get(item.productId);
            qtyByProduct.set(item.productId, {
              qty: (existing?.qty ?? 0) + item.quantity,
              sample: existing?.sample ?? item,
            });
          }

          for (const [productId, { qty, sample }] of qtyByProduct.entries()) {
            const putRes = await setShopCartItem({
              store_id: primaryStoreId,
              product_id: productId,
              quantity: qty,
              unit_price: sample.price,
              unit_mrp: sample.mrp,
              name: sample.name,
              weight: sample.weight,
              image: sample.image,
            });
            if (!putRes.ok) {
              const msg = putRes.error || 'Unable to sync cart item with store.';
              showToast(msg);
              return { ok: false, error: msg };
            }
          }

          const apiFulfilment = mapAppFulfilmentToApi(mode, fulfillment);
          const pickupAt =
            apiFulfilment === 'pickup' ? new Date(Date.now() + 20 * 60e3).toISOString() : undefined;
          const idempotencyKey =
            typeof crypto !== 'undefined' && crypto.randomUUID
              ? crypto.randomUUID()
              : `chk-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
          const defaultAddr =
            database.profile.addresses.find((a) => a.isDefault) ?? database.profile.addresses[0];
          const mappedItems = storeItems.map((c) => ({
            productId: c.productId,
            name: c.name,
            image: c.image,
            weight: c.weight,
            quantity: c.quantity,
            unitPrice: c.price,
            unitMrp: c.mrp,
          }));

          const checkoutRes = await checkoutShopCart({
            store_id: primaryStoreId,
            fulfilment_type: apiFulfilment,
            pickup_at: pickupAt,
            idempotency_key: idempotencyKey,
            total_amount: billSummary.toPay,
            total_savings: billSummary.totalSavings,
            payment_method: paymentMethod,
            delivery_address: fulfillment === 'delivery' ? defaultAddr?.fullAddress : undefined,
            items: mappedItems,
          });

          if (!checkoutRes.ok || !checkoutRes.data?.order) {
            const msg = checkoutRes.error || 'Checkout failed. Please check item availability.';
            showToast(msg);
            return { ok: false, error: msg };
          }

          const apiOrder = checkoutRes.data.order;
          const primaryMart = database.marts.find((m) => m.id === primaryStoreId);
          const mappedOrder = mapApiOrderToOrder(apiOrder, {
            storeName: primaryMart?.name ?? apiOrder.stores?.name,
            storeImage: primaryMart?.image,
            paymentMethod,
            items: mappedItems,
          });

          upsertLiveOrderInState(mappedOrder);
          setSelectedOrderId(mappedOrder.id);

          // Remove checked-out store items ONLY from the active mode cart
          const remaining = cartsByMode[mode].filter((item) => item.martId !== primaryStoreId);
          persistModeCarts(
            {
              ...cartsByMode,
              [mode]: remaining,
            },
            mode
          );
          persistModeCoupons(
            {
              ...appliedCouponByMode,
              [mode]: null,
            },
            mode
          );

          // Start payment attempt for the pending order
          void refreshLiveCatalog();
          const payRes = await startOrderPayment(apiOrder.order_id);
          if (!payRes.ok || !payRes.data) {
            const msg = payRes.error || 'Order created! Open Order Details to start payment.';
            showToast(msg);
            setRoute('order-details');
            return { ok: true, order: mappedOrder, error: msg };
          }

          return {
            ok: true,
            order: mappedOrder,
            liveSession: {
              order: mappedOrder,
              payment: payRes.data,
              checkedOutStoreId: primaryStoreId,
            },
          };
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : 'Checkout request failed.';
          showToast(msg);
          return { ok: false, error: msg };
        }
      }

      // Guest / offline demo fallback
      const primaryMart =
        database.marts.find((m) => m.id === cart[0].martId) ??
        database.marts.find((m) => m.id === selectedMartId) ??
        database.marts[0];

      const now = new Date();
      const randomHex = Math.random().toString(16).slice(2, 10).toUpperCase();
      const prefix = mode === 'instore' ? 'ORD' : fulfillment === 'takeaway' ? 'TKW' : 'ONL';
      const orderId = `${prefix}-${randomHex}`;
      const orderCode =
        mode === 'instore'
          ? Math.random().toString(36).slice(2, 8).toUpperCase()
          : String(Math.floor(1000 + Math.random() * 9000));

      const defaultAddr =
        database.profile.addresses.find((a) => a.isDefault) ?? database.profile.addresses[0];
      const txnRef = options?.transactionId ?? generateTransactionRefId();

      const newOrder: Order = {
        id: orderId,
        orderCode,
        martId: primaryMart?.id ?? 'mart-fresh',
        martName: primaryMart?.name ?? 'Fresh Mart',
        martImage: primaryMart?.image ?? database.marts[0]?.image ?? '',
        mode,
        fulfillment,
        status: 'Paid',
        statusBadgePrimary: 'Paid',
        statusBadgeSecondary:
          mode === 'instore'
            ? 'Verified'
            : fulfillment === 'takeaway'
              ? 'Ready in 15m'
              : 'Confirmed',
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
        deliveryAddress: fulfillment === 'delivery' ? defaultAddr?.fullAddress : undefined,
        paymentMethod,
        transactionId: txnRef,
        paidAt: now.toISOString(),
        totalPaid: billSummary.toPay,
        totalSavings: billSummary.totalSavings,
        items: cart.map((c) => ({
          productId: c.productId,
          name: c.name,
          image: c.image,
          weight: c.weight,
          quantity: c.quantity,
          unitPrice: c.price,
          unitMrp: c.mrp,
        })),
        createdAt: now.toISOString(),
      };

      commitMutation('PLACE_ORDER', newOrder, `Payment verified! Ref: ${txnRef}`);
      clearCart();
      setSelectedOrderId(newOrder.id);
      setRoute('order-details');
      return { ok: true, order: newOrder };
    },
    [
      appliedCouponByMode,
      billSummary.toPay,
      billSummary.totalSavings,
      cart,
      cartsByMode,
      clearCart,
      commitMutation,
      database.marts,
      database.profile.addresses,
      fulfillment,
      isOnline,
      isUsingLiveCatalog,
      mode,
      persistModeCarts,
      persistModeCoupons,
      selectedMartId,
      showToast,
      upsertLiveOrderInState,
    ]
  );

  const startLiveOrderPayment = useCallback(
    async (orderId: string) => {
      const res = await startOrderPayment(orderId);
      if (!res.ok || !res.data) {
        return { ok: false, error: res.error || 'Could not start payment.' };
      }
      return { ok: true, data: res.data };
    },
    []
  );

  const completeLiveMockPayment = useCallback(
    async (
      transactionId: string,
      orderId: string,
      outcome: 'success' | 'failed',
      amount?: number
    ) => {
      const res = await completeMockPayment({
        transaction_id: transactionId,
        outcome,
        amount,
      });
      if (!res.ok) {
        return { ok: false, error: res.error || 'Payment request failed.' };
      }
      const statusRes = await fetchPaymentStatus(orderId);
      await refreshLiveOrders();
      if (outcome === 'success') {
        await refreshLiveCatalog();
        showToast('Payment completed! Order confirmed.');
      } else {
        showToast('Payment declined in test mode. You can retry or cancel.');
      }
      return {
        ok: true,
        statusData: statusRes.ok && statusRes.data ? statusRes.data : undefined,
      };
    },
    [refreshLiveCatalog, refreshLiveOrders, showToast]
  );

  const checkLivePaymentStatus = useCallback(
    async (orderId: string) => {
      const statusRes = await fetchPaymentStatus(orderId);
      if (!statusRes.ok || !statusRes.data) {
        return { ok: false, error: statusRes.error || 'Could not check payment status.' };
      }
      await refreshLiveOrders();
      if (statusRes.data.order.status === 'paid' || statusRes.data.order.status === 'completed') {
        await refreshLiveCatalog();
      }
      return { ok: true, data: statusRes.data };
    },
    [refreshLiveCatalog, refreshLiveOrders]
  );

  const cancelLiveOrder = useCallback(
    async (orderId: string, reason?: string) => {
      const res = await cancelShopOrder(orderId, reason);
      if (!res.ok || !res.data?.order) {
        return { ok: false, error: res.error || 'Could not cancel order.' };
      }
      const existing = database.orders.find((o) => o.id === orderId);
      const mart = database.marts.find((m) => m.id === res.data!.order.store_id);
      const updated = mapApiOrderToOrder(res.data.order, {
        storeName: mart?.name ?? existing?.martName,
        storeImage: mart?.image ?? existing?.martImage,
        items: existing?.items ?? [],
        paymentMethod: existing?.paymentMethod,
      });
      upsertLiveOrderInState(updated);
      await refreshLiveCatalog();
      showToast('Order cancelled');
      return { ok: true };
    },
    [database.marts, database.orders, refreshLiveCatalog, showToast, upsertLiveOrderInState]
  );

  const loadLiveOrderDetails = useCallback(
    async (orderId: string) => {
      if (!isOnline || !orderId) {
        return { ok: false, error: 'Live order details unavailable offline.' };
      }
      const [detailRes, statusRes] = await Promise.all([
        fetchShopOrderDetail(orderId),
        fetchPaymentStatus(orderId),
      ]);
      if (!detailRes.ok || !detailRes.data?.order) {
        return { ok: false, error: detailRes.error || 'Order not found.' };
      }

      const mart = database.marts.find((m) => m.id === detailRes.data!.order.store_id);
      const richOrderItems = detailRes.data.order.items;
      const items =
        Array.isArray(richOrderItems) && richOrderItems.length > 0
          ? richOrderItems
          : mapApiOrderLinesToOrderItems(detailRes.data.items ?? []).map((item) => {
              const matchedProd = database.products.find(
                (p) => p.name.toLowerCase() === item.name.toLowerCase()
              );
              return matchedProd ? { ...item, image: matchedProd.image } : item;
            });
      const latestTxn = statusRes.ok && statusRes.data?.payments?.length
        ? statusRes.data.payments[statusRes.data.payments.length - 1]
        : null;

      const updatedOrder = mapApiOrderToOrder(detailRes.data.order, {
        storeName: mart?.name ?? detailRes.data.order.stores?.name,
        storeImage: mart?.image,
        items,
        paymentMethod: latestTxn?.method
          ? latestTxn.method.toUpperCase()
          : latestTxn?.gateway
            ? latestTxn.gateway.toUpperCase()
            : undefined,
      });
      upsertLiveOrderInState(updatedOrder);
      return {
        ok: true,
        order: updatedOrder,
        paymentStatus: statusRes.ok && statusRes.data ? statusRes.data : undefined,
      };
    },
    [database.marts, database.products, isOnline, upsertLiveOrderInState]
  );

  const toggleFavorite = useCallback((id: string) => {
    setFavorites((prev) => {
      const next = prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id];
      void idbSet('favorites', next);
      return next;
    });
  }, []);

  const claimVoucher = useCallback(
    (id: string) => {
      setClaimedVouchers((prev) => {
        if (prev.includes(id)) return prev;
        const next = [...prev, id];
        void idbSet('claimedVouchers', next);
        return next;
      });
      showToast('Voucher claimed to your account');
    },
    [showToast]
  );

  const upsertMart = useCallback(
    (mart: Mart) => {
      if (!isMasterAdmin) {
        showToast('Only Master Admins can create or edit marts.');
        return;
      }
      commitMutation('UPSERT_MART', mart, `${mart.name} saved`);
    },
    [commitMutation, isMasterAdmin, showToast]
  );
  const deleteMart = useCallback(
    (id: string) => {
      if (!isMasterAdmin) {
        showToast('Only Master Admins can delete marts.');
        return;
      }
      commitMutation('DELETE_MART', { id }, 'Mart removed');
    },
    [commitMutation, isMasterAdmin, showToast]
  );
  const upsertCategory = useCallback(
    (cat: Category) => {
      if (!isMasterAdmin) {
        showToast('Only Master Admins can modify global categories.');
        return;
      }
      commitMutation('UPSERT_CATEGORY', cat, `${cat.name} saved`);
    },
    [commitMutation, isMasterAdmin, showToast]
  );
  const deleteCategory = useCallback(
    (id: string) => {
      if (!isMasterAdmin) {
        showToast('Only Master Admins can delete global categories.');
        return;
      }
      commitMutation('DELETE_CATEGORY', { id }, 'Category removed');
    },
    [commitMutation, isMasterAdmin, showToast]
  );
  const upsertProduct = useCallback(
    (product: Product) => {
      if (!isMasterAdmin && businessStoreId && product.martId !== businessStoreId) {
        showToast('You can only edit products belonging to your assigned store.');
        return;
      }
      commitMutation('UPSERT_PRODUCT', product, `${product.name} saved`);
    },
    [businessStoreId, commitMutation, isMasterAdmin, showToast]
  );
  const deleteProduct = useCallback(
    (id: string) => {
      if (!isMasterAdmin && businessStoreId) {
        const existing = database.products.find((p) => p.id === id);
        if (existing && existing.martId !== businessStoreId) {
          showToast('You can only delete products belonging to your assigned store.');
          return;
        }
      }
      commitMutation('DELETE_PRODUCT', { id }, 'Product removed');
    },
    [businessStoreId, commitMutation, database.products, isMasterAdmin, showToast]
  );
  const upsertOffer = useCallback(
    (offer: OfferCoupon) => {
      if (!isMasterAdmin) {
        showToast('Only Master Admins can modify global offers.');
        return;
      }
      commitMutation('UPSERT_OFFER', offer, `Offer ${offer.code} saved`);
    },
    [commitMutation, isMasterAdmin, showToast]
  );
  const deleteOffer = useCallback(
    (id: string) => {
      if (!isMasterAdmin) {
        showToast('Only Master Admins can delete global offers.');
        return;
      }
      commitMutation('DELETE_OFFER', { id }, 'Offer removed');
    },
    [commitMutation, isMasterAdmin, showToast]
  );
  const updateProfile = useCallback(
    (profile: UserProfile) => commitMutation('UPDATE_PROFILE', profile, 'Profile updated'),
    [commitMutation]
  );

  const refreshImageCache = useCallback(async () => {
    const cnt = await prefetchInventoryImages(database);
    setCachedImageCount(cnt);
    showToast(`Cached ${cnt} inventory images for offline viewing`);
  }, [database, showToast]);

  const syncNow = useCallback(async () => {
    await syncWithServer();
  }, [syncWithServer]);

  const clearAuthError = useCallback(() => {
    setAuthError(null);
  }, []);

  const signInWithEmail = useCallback(
    async (email: string, password: string): Promise<AuthActionResult> => {
      setAuthError(null);
      if (!isSupabaseConfigured || !supabase) {
        const msg = 'Supabase URL and Anon Key are not configured in environment variables yet.';
        setAuthError(msg);
        return { ok: false, error: msg };
      }

      const trimmedEmail = email.trim();
      if (!trimmedEmail || !password) {
        const msg = 'Please enter both email and password.';
        setAuthError(msg);
        return { ok: false, error: msg };
      }

      setAuthLoading(true);
      try {
        const { data, error } = await supabase.auth.signInWithPassword({
          email: trimmedEmail,
          password,
        });

        if (error || !data.session) {
          const msg = error?.message || 'Sign-in failed. Check your email and password.';
          setAuthError(msg);
          return { ok: false, error: msg };
        }

        setAuthUser({
          id: data.user.id,
          email: data.user.email ?? trimmedEmail,
        });
        setAuthStatus('authenticated');

        const meRes = await fetchMe(data.session.access_token);
        const me = meRes.ok ? meRes.data : null;
        if (me) {
          setMeProfile(me);
        }

        const targetRoute = resolvePostLoginRoute(me);
        const roleBadge = me ? getRoleBadgeLabel(me) : 'Signed in';
        const storeSuffix = me?.business?.store?.name ? ` • ${me.business.store.name}` : '';
        setHistory([]);
        setRoute(targetRoute);
        window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });

        if (!meRes.ok) {
          showToast('Signed in. Could not reach /me role check; opened Home.');
        } else {
          showToast(`Welcome! Signed in as ${roleBadge}${storeSuffix}`);
        }

        return { ok: true, route: targetRoute };
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Unable to complete sign-in.';
        setAuthError(msg);
        return { ok: false, error: msg };
      } finally {
        setAuthLoading(false);
      }
    },
    [showToast]
  );

  const signUpWithEmail = useCallback(
    async (
      email: string,
      password: string,
      fullName?: string
    ): Promise<AuthActionResult> => {
      setAuthError(null);
      if (!isSupabaseConfigured || !supabase) {
        const msg = 'Supabase URL and Anon Key are not configured in environment variables yet.';
        setAuthError(msg);
        return { ok: false, error: msg };
      }

      const trimmedEmail = email.trim();
      const trimmedName = fullName?.trim();
      if (!trimmedEmail || password.length < 6) {
        const msg = 'Enter a valid email and a password of at least 6 characters.';
        setAuthError(msg);
        return { ok: false, error: msg };
      }

      setAuthLoading(true);
      try {
        const { data, error } = await supabase.auth.signUp({
          email: trimmedEmail,
          password,
          options: trimmedName ? { data: { full_name: trimmedName } } : undefined,
        });

        if (error) {
          setAuthError(error.message);
          return { ok: false, error: error.message };
        }

        if (!data.session) {
          showToast('Account created! Check your email to confirm, then sign in.');
          return { ok: true, needsEmailConfirmation: true };
        }

        setAuthUser({
          id: data.user?.id ?? '',
          email: data.user?.email ?? trimmedEmail,
        });
        setAuthStatus('authenticated');

        const meRes = await fetchMe(data.session.access_token);
        const me = meRes.ok ? meRes.data : null;
        if (me) {
          setMeProfile(me);
        }

        const targetRoute = resolvePostLoginRoute(me);
        setHistory([]);
        setRoute(targetRoute);
        window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
        showToast('Account created & signed in!');
        return { ok: true, route: targetRoute };
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Unable to create account.';
        setAuthError(msg);
        return { ok: false, error: msg };
      } finally {
        setAuthLoading(false);
      }
    },
    [showToast]
  );

  const signOut = useCallback(async () => {
    setAuthError(null);
    if (supabase) {
      try {
        await supabase.auth.signOut();
      } catch {
        // Ignore network errors while clearing local session
      }
    }
    setAuthUser(null);
    setMeProfile(null);
    setLiveCatalogStatus('idle');
    setLiveCatalogError(null);
    setAuthStatus(isSupabaseConfigured ? 'guest' : 'unconfigured');
    const saved = await loadOfflineState();
    setDatabase(saved.database ? reconcileSeedMedia(saved.database) : INITIAL_DATABASE);
    setHistory([]);
    setRoute('splash');
    showToast('Signed out');
  }, [showToast]);

  const roleLabel = useMemo(() => {
    if (authStatus === 'authenticated') {
      return getRoleBadgeLabel(meProfile);
    }
    return 'Guest';
  }, [authStatus, meProfile]);

  const value = useMemo<PayMallContextValue>(
    () => ({
      route,
      navigate,
      selectMart,
      hasChosenMart,
      pendingScanMartSelection,
      confirmMartForScan,
      dismissMartSelectorForScan,
      goBack,
      mode,
      setMode,
      fulfillment,
      setFulfillment,
      database,
      selectedMartId,
      setSelectedMartId,
      selectedProductId,
      setSelectedProductId,
      selectedOrderId,
      setSelectedOrderId,
      cart,
      cartsByMode,
      addToCart,
      updateCartQuantity,
      clearCart,
      pendingCartConflict,
      confirmCartSwitch,
      cancelCartSwitch,
      appliedCoupon,
      applyCouponCode,
      billSummary,
      placeOrder,
      startLiveOrderPayment,
      completeLiveMockPayment,
      checkLivePaymentStatus,
      cancelLiveOrder,
      refreshLiveOrders,
      loadLiveOrderDetails,
      favorites,
      toggleFavorite,
      claimedVouchers,
      claimVoucher,
      upsertMart,
      deleteMart,
      upsertCategory,
      deleteCategory,
      upsertProduct,
      deleteProduct,
      upsertOffer,
      deleteOffer,
      updateProfile,
      isOnline,
      simulatedOffline,
      setSimulatedOffline,
      syncQueue,
      syncStatus,
      lastSyncError,
      cachedImageCount,
      syncNow,
      refreshImageCache,
      geminiPrefill,
      setGeminiPrefill,
      isSupabaseReady: isSupabaseConfigured,
      authStatus,
      authUser,
      meProfile,
      roleLabel,
      authLoading,
      authError,
      clearAuthError,
      signInWithEmail,
      signUpWithEmail,
      signOut,
      refreshIdentity,
      isUsingLiveCatalog,
      liveCatalogStatus,
      liveCatalogError,
      canAccessAdmin,
      isVerifyingAdminAccess,
      isMasterAdmin,
      isBusinessUser,
      businessStoreId,
      refreshLiveCatalog,
      searchLiveStoreProducts,
      toast,
      showToast,
      hydrated,
    }),
    [
      addToCart,
      appliedCoupon,
      applyCouponCode,
      authError,
      authLoading,
      authStatus,
      authUser,
      billSummary,
      businessStoreId,
      cachedImageCount,
      canAccessAdmin,
      cancelCartSwitch,
      cancelLiveOrder,
      cart,
      cartsByMode,
      checkLivePaymentStatus,
      claimVoucher,
      claimedVouchers,
      clearAuthError,
      clearCart,
      confirmCartSwitch,
      confirmMartForScan,
      completeLiveMockPayment,
      database,
      deleteCategory,
      deleteMart,
      deleteOffer,
      deleteProduct,
      dismissMartSelectorForScan,
      favorites,
      fulfillment,
      geminiPrefill,
      goBack,
      hasChosenMart,
      hydrated,
      isBusinessUser,
      isMasterAdmin,
      isOnline,
      isUsingLiveCatalog,
      isVerifyingAdminAccess,
      lastSyncError,
      liveCatalogError,
      liveCatalogStatus,
      loadLiveOrderDetails,
      meProfile,
      mode,
      navigate,
      pendingCartConflict,
      pendingScanMartSelection,
      placeOrder,
      refreshIdentity,
      refreshImageCache,
      refreshLiveCatalog,
      refreshLiveOrders,
      roleLabel,
      route,
      searchLiveStoreProducts,
      selectMart,
      selectedMartId,
      selectedOrderId,
      selectedProductId,
      setFulfillment,
      setMode,
      setSelectedMartId,
      setSimulatedOffline,
      showToast,
      signInWithEmail,
      signOut,
      signUpWithEmail,
      simulatedOffline,
      startLiveOrderPayment,
      syncNow,
      syncQueue,
      syncStatus,
      toast,
      toggleFavorite,
      updateCartQuantity,
      updateProfile,
      upsertCategory,
      upsertMart,
      upsertOffer,
      upsertProduct,
    ]
  );

  return <PayMallContext.Provider value={value}>{children}</PayMallContext.Provider>;
};

export function usePayMall(): PayMallContextValue {
  const ctx = useContext(PayMallContext);
  if (!ctx) {
    throw new Error('usePayMall must be used inside PayMallProvider');
  }
  return ctx;
}

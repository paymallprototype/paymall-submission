import { IMG } from '../data/seedData';
import { Category, Mart, Product } from '../types/grocery';
import { callEdgeFunction, EdgeResponse } from './edgeApi';

export interface ShopStore {
  store_id: string;
  name: string;
  address: string | null;
  phone: string | null;
  image_url: string | null;
}

export interface ShopProduct {
  product_id: string;
  name: string;
  barcode: string | null;
  category: string | null;
  unit: string | null;
  image_url: string | null;
  price: number;
  in_stock: boolean;
  quantity?: number | null;
}

export interface CatalogItem {
  product_id: string;
  name: string;
  barcode: string | null;
  category: string | null;
  unit: string | null;
  image_url: string | null;
  price: number;
  cost_price: number | null;
  quantity: number;
  low_stock_level: number;
  low_stock: boolean;
  updated_at: string;
}

export interface CatalogProductRecord {
  product_id: string;
  name: string;
  barcode: string | null;
  category: string | null;
  unit: string;
  image_url: string | null;
}

export interface CatalogSearchResult extends CatalogProductRecord {
  score: number;
  in_store: boolean;
  store_price: number | null;
}

export interface CatalogImportSummary {
  created: number;
  linked: number;
  skipped: number;
  errors: number;
  dry_run: boolean;
}

export interface CatalogImportResult {
  summary: CatalogImportSummary;
  results: Array<{
    row: number;
    name: string | null;
    status: string;
    message?: string;
  }>;
}

const DEFAULT_MART_IMAGES = [IMG.freshMart, IMG.dailyMart, IMG.quickBasket];

export function slugifyCategoryId(categoryName: string | null | undefined): string {
  const cleaned = (categoryName ?? '').trim().toLowerCase();
  if (!cleaned) return 'cat-general';
  if (cleaned.includes('fruit') || cleaned.includes('veg') || cleaned.includes('produce')) {
    return 'cat-fruits';
  }
  if (cleaned.includes('snack') || cleaned.includes('biscuit') || cleaned.includes('noodle') || cleaned.includes('chip')) {
    return 'cat-snacks';
  }
  if (
    !cleaned.includes('dairy') &&
    (cleaned.includes('bakery') || cleaned.includes('bread') || cleaned.includes('cake') || cleaned.includes('pastry'))
  ) {
    return 'cat-bakery';
  }
  if (cleaned.includes('dairy') || cleaned.includes('milk') || cleaned.includes('egg')) {
    return 'cat-dairy';
  }
  if (cleaned.includes('drink') || cleaned.includes('beverage') || cleaned.includes('juice') || cleaned.includes('tea') || cleaned.includes('coffee')) {
    return 'cat-drinks';
  }
  if (cleaned.includes('care') || cleaned.includes('home') || cleaned.includes('clean') || cleaned.includes('personal')) {
    return 'cat-care';
  }
  return `cat-${cleaned.replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'general'}`;
}

export function pickCategoryImage(categoryName: string | null | undefined): string {
  const id = slugifyCategoryId(categoryName);
  switch (id) {
    case 'cat-fruits':
      return IMG.catFruits;
    case 'cat-snacks':
      return IMG.catSnacks;
    case 'cat-dairy':
      return IMG.catDairy;
    case 'cat-drinks':
      return IMG.catDrinks;
    case 'cat-care':
      return IMG.catCare;
    default:
      return IMG.catSnacks;
  }
}

export function mapShopStoreToMart(store: ShopStore, index = 0): Mart {
  const fallbackImg = DEFAULT_MART_IMAGES[index % DEFAULT_MART_IMAGES.length];
  return {
    id: store.store_id,
    name: store.name,
    mode: 'both',
    image: store.image_url?.trim() || fallbackImg,
    rating: 4.5,
    reviewCountLabel: 'Live',
    etaLabel: 'Open',
    discountBadge: '',
    highlightText: store.address ? store.address.split(',')[0] : 'Live Store',
    highlightIcon: 'verified',
    isOpen: true,
    aisleRange: 'Live Catalog',
    locationLabel: store.address?.trim() || 'PayMall Partner Store',
    phone: store.phone,
    isLive: true,
  };
}

export function mapShopProductToProduct(item: ShopProduct, storeId: string): Product {
  const categoryLabel = item.category?.trim() || 'Grocery';
  const unitLabel = item.unit?.trim() || 'pcs';
  const price = Number(item.price) || 0;
  const hasExactQty =
    item.quantity !== undefined && item.quantity !== null && Number.isFinite(Number(item.quantity));
  const stockCount = hasExactQty ? Math.max(0, Number(item.quantity)) : item.in_stock ? 1 : 0;
  return {
    id: item.product_id,
    martId: storeId,
    categoryId: slugifyCategoryId(categoryLabel),
    name: item.name,
    brand: categoryLabel,
    weight: unitLabel,
    price,
    mrp: price,
    unitPriceLabel: `₹${price} / ${unitLabel}`,
    image: item.image_url?.trim() || pickCategoryImage(categoryLabel),
    barcode: item.barcode ?? '',
    aisle: categoryLabel,
    sectionName: categoryLabel,
    stockCount,
    hasExactStock: hasExactQty,
    inStock: hasExactQty ? stockCount > 0 : Boolean(item.in_stock),
    mode: 'both',
    etaLabel: 'Live store pickup & delivery',
    productType: categoryLabel,
    ingredients: `${categoryLabel} (${unitLabel})`,
    isLive: true,
  };
}

export function mapCatalogItemToProduct(item: CatalogItem, storeId: string): Product {
  const categoryLabel = item.category?.trim() || 'Grocery';
  const unitLabel = item.unit?.trim() || 'pcs';
  const price = Number(item.price) || 0;
  const qty = Number(item.quantity) || 0;
  return {
    id: item.product_id,
    martId: storeId,
    categoryId: slugifyCategoryId(categoryLabel),
    name: item.name,
    brand: categoryLabel,
    weight: unitLabel,
    price,
    mrp: price,
    unitPriceLabel: `₹${price} / ${unitLabel}`,
    image: item.image_url?.trim() || pickCategoryImage(categoryLabel),
    barcode: item.barcode ?? '',
    aisle: categoryLabel,
    sectionName: categoryLabel,
    stockCount: qty,
    hasExactStock: true,
    inStock: qty > 0,
    mode: 'both',
    etaLabel: 'Live store inventory',
    productType: categoryLabel,
    ingredients: `${categoryLabel} (${unitLabel})`,
    costPrice: item.cost_price,
    lowStockLevel: item.low_stock_level,
    isLowStock: Boolean(item.low_stock),
    isLive: true,
  };
}

export function deriveCategoriesFromProducts(products: Product[]): Category[] {
  const seen = new Map<string, Category>();
  for (const p of products) {
    const label = p.sectionName?.trim() || p.productType?.trim() || 'Grocery';
    const catId = p.categoryId || slugifyCategoryId(label);
    if (!seen.has(catId)) {
      seen.set(catId, {
        id: catId,
        name: label,
        image: pickCategoryImage(label),
        aisle: label,
        etaLabel: 'Available',
        mode: 'both',
      });
    }
  }
  return Array.from(seen.values());
}

function toQueryString(params: Record<string, string | number | boolean | undefined>): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== '') {
      sp.set(k, String(v));
    }
  }
  const s = sp.toString();
  return s ? `?${s}` : '';
}

// ---------- Shop Edge Function Calls (/functions/v1/shop/*) ----------

export async function fetchShopStores(): Promise<EdgeResponse<{ stores: ShopStore[] }>> {
  return callEdgeFunction<{ stores: ShopStore[] }>('shop/stores', { method: 'GET' });
}

export async function fetchStoreProducts(
  storeId: string,
  params: { q?: string; barcode?: string; limit?: number; offset?: number } = {}
): Promise<EdgeResponse<{ products: ShopProduct[]; total: number; limit: number; offset: number }>> {
  const qs = toQueryString({
    q: params.q?.trim(),
    barcode: params.barcode?.trim(),
    limit: params.limit,
    offset: params.offset,
  });
  return callEdgeFunction(`shop/stores/${encodeURIComponent(storeId)}/products${qs}`, {
    method: 'GET',
  });
}

// ---------- Catalog Edge Function Calls (/functions/v1/catalog/*) ----------

export async function fetchCatalogItems(
  params: { q?: string; low_stock?: boolean; limit?: number; offset?: number } = {}
): Promise<EdgeResponse<{ items: CatalogItem[]; total: number; limit: number; offset: number }>> {
  const qs = toQueryString({
    q: params.q?.trim(),
    low_stock: params.low_stock ? 'true' : undefined,
    limit: params.limit,
    offset: params.offset,
  });
  return callEdgeFunction(`catalog/items${qs}`, { method: 'GET' });
}

export async function searchSharedCatalog(
  q: string
): Promise<EdgeResponse<{ results: CatalogSearchResult[] }>> {
  const qs = toQueryString({ q: q.trim() });
  return callEdgeFunction(`catalog/search${qs}`, { method: 'GET' });
}

export async function lookupCatalogBarcode(
  barcode: string
): Promise<EdgeResponse<{ product: CatalogProductRecord | null; in_store: CatalogItem | null }>> {
  const qs = toQueryString({ barcode: barcode.trim() });
  return callEdgeFunction(`catalog/lookup${qs}`, { method: 'GET' });
}

export interface StoreScopeGuard {
  targetStoreId?: string | null;
  assignedStoreId?: string | null;
  isMasterAdmin?: boolean;
}

export function assertStoreScope(scope?: StoreScopeGuard): string | null {
  if (!scope || scope.isMasterAdmin) return null;
  if (
    scope.assignedStoreId &&
    scope.targetStoreId &&
    scope.targetStoreId !== scope.assignedStoreId
  ) {
    return 'Access denied: you can only modify inventory for your assigned store.';
  }
  return null;
}

export async function createCatalogProduct(
  payload: {
    name: string;
    barcode?: string;
    category?: string;
    unit?: string;
    image_url?: string;
    force?: boolean;
    add_to_store?: {
      price: number;
      cost_price?: number;
      quantity?: number;
      low_stock_level?: number;
    };
  },
  scope?: StoreScopeGuard
): Promise<
  EdgeResponse<{ product: CatalogProductRecord; created: boolean; item: CatalogItem | null }>
> {
  const scopeError = assertStoreScope(scope);
  if (scopeError) {
    return { ok: false, status: 403, ms: 0, data: null, error: scopeError };
  }
  return callEdgeFunction('catalog/products', {
    method: 'POST',
    body: payload,
  });
}

export async function addCatalogItemToStore(
  payload: {
    product_id: string;
    price: number;
    cost_price?: number;
    quantity?: number;
    low_stock_level?: number;
  },
  scope?: StoreScopeGuard
): Promise<EdgeResponse<{ item: CatalogItem }>> {
  const scopeError = assertStoreScope(scope);
  if (scopeError) {
    return { ok: false, status: 403, ms: 0, data: null, error: scopeError };
  }
  return callEdgeFunction('catalog/items', {
    method: 'POST',
    body: payload,
  });
}

export async function patchCatalogItem(
  productId: string,
  payload: {
    price?: number;
    cost_price?: number | null;
    low_stock_level?: number;
    set_quantity?: number;
    add_quantity?: number;
  },
  scope?: StoreScopeGuard
): Promise<EdgeResponse<{ item: CatalogItem }>> {
  const scopeError = assertStoreScope(scope);
  if (scopeError) {
    return { ok: false, status: 403, ms: 0, data: null, error: scopeError };
  }
  return callEdgeFunction(`catalog/items/${encodeURIComponent(productId)}`, {
    method: 'PATCH',
    body: payload,
  });
}

export async function deleteCatalogItem(
  productId: string,
  scope?: StoreScopeGuard
): Promise<EdgeResponse<{ removed: boolean }>> {
  const scopeError = assertStoreScope(scope);
  if (scopeError) {
    return { ok: false, status: 403, ms: 0, data: null, error: scopeError };
  }
  return callEdgeFunction(`catalog/items/${encodeURIComponent(productId)}`, {
    method: 'DELETE',
  });
}

export async function importCatalogRows(
  rows: Array<Record<string, unknown>>,
  dryRun = true
): Promise<EdgeResponse<CatalogImportResult>> {
  return callEdgeFunction('catalog/import', {
    method: 'POST',
    body: { rows, dry_run: dryRun },
  });
}

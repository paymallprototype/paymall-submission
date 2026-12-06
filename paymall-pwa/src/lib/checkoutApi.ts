import { IMG } from '../data/seedData';
import { FulfillmentType, Order, OrderItem, OrderStatus, ShoppingMode } from '../types/grocery';
import { callEdgeFunction, EdgeResponse, HttpMethod } from './edgeApi';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: string | null | undefined): boolean {
  return Boolean(value && UUID_PATTERN.test(value.trim()));
}

export function buildLocalApiUrl(path: string): string {
  const cleanPath = path.trim().replace(/^\/+/, '');
  return cleanPath.startsWith('api/') ? `/${cleanPath}` : `/api/${cleanPath}`;
}

function extractApiErrorMessage(data: unknown, fallbackStatus: number): string {
  if (data && typeof data === 'object') {
    const obj = data as Record<string, unknown>;
    const candidate = obj.error ?? obj.message ?? obj.msg;
    if (typeof candidate === 'string' && candidate.trim()) {
      return candidate.trim();
    }
  }
  if (typeof data === 'string' && data.trim()) {
    return data.trim();
  }
  return `Request failed (${fallbackStatus})`;
}

export async function callExpressApi<T = unknown>(
  path: string,
  options: {
    method?: HttpMethod;
    body?: unknown;
  } = {}
): Promise<EdgeResponse<T>> {
  const method = options.method ?? 'GET';
  const url = buildLocalApiUrl(path);
  const started = typeof performance !== 'undefined' ? performance.now() : Date.now();

  try {
    const headers: Record<string, string> = {};
    let serializedBody: string | undefined;
    if (options.body !== undefined && method !== 'GET') {
      headers['Content-Type'] = 'application/json';
      serializedBody = JSON.stringify(options.body);
    }

    const response = await fetch(url, {
      method,
      headers,
      body: serializedBody,
    });

    const elapsed = Math.round(
      (typeof performance !== 'undefined' ? performance.now() : Date.now()) - started
    );
    const text = await response.text();
    let parsed: unknown = null;
    if (text) {
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = text;
      }
    }

    if (!response.ok) {
      return {
        ok: false,
        status: response.status,
        ms: elapsed,
        data: null,
        error: extractApiErrorMessage(parsed, response.status),
      };
    }

    return {
      ok: true,
      status: response.status,
      ms: elapsed,
      data: parsed as T,
      error: null,
    };
  } catch (err: unknown) {
    const elapsed = Math.round(
      (typeof performance !== 'undefined' ? performance.now() : Date.now()) - started
    );
    const rawMsg = err instanceof Error ? err.message : 'Network error';
    return {
      ok: false,
      status: 0,
      ms: elapsed,
      data: null,
      error: `Local server request failed (${path}): ${rawMsg}`,
    };
  }
}

// ---------- Types matching Backend API ----------

export type ApiFulfilmentType = 'in_store' | 'pickup';

export type ApiOrderStatus = 'pending' | 'paid' | 'completed' | 'cancelled' | 'refunded';

export interface ApiShopOrder {
  order_id: string;
  order_number: string | number | null;
  store_id: string;
  status: ApiOrderStatus;
  total_amount: number;
  total_savings?: number;
  fulfilment_type: string;
  pickup_at: string | null;
  expires_at: string | null;
  created_at: string;
  paid_at: string | null;
  cancel_reason: string | null;
  payment_method?: string | null;
  transaction_id?: string | null;
  delivery_address?: string | null;
  stores?: { name: string } | null;
  items?: OrderItem[];
}

export interface ApiShopOrderLine {
  quantity: number;
  unit_price: number;
  products?: { name: string; unit?: string | null } | null;
}

export interface PaymentStartResponse {
  transaction_id: string;
  gateway: string;
  amount: number;
  currency: string;
  order_id: string;
  expires_at: string;
  next: string;
}

export interface PaymentAttemptRecord {
  transaction_id: string;
  gateway: string;
  method: string | null;
  amount: number;
  currency: string;
  status: string;
  paid_at: string | null;
  created_at: string;
}

export interface PaymentStatusResponse {
  order: {
    order_id: string;
    order_number: string | number | null;
    status: ApiOrderStatus;
    total_amount: number;
    expires_at: string | null;
    paid_at: string | null;
    cancel_reason: string | null;
  };
  payments: PaymentAttemptRecord[];
}

export type PurchaseCostMethod = 'average' | 'latest' | 'keep';

export interface PurchaseBillItemInput {
  product_id: string;
  quantity: number;
  cost_price: number;
}

export interface PurchaseBillItem {
  product_id: string;
  name?: string | null;
  unit?: string | null;
  quantity: number;
  cost_price: number;
}

export interface PurchaseBill {
  bill_id: string;
  supplier: string | null;
  purchased_at: string;
  note: string | null;
  bill_image_url: string | null;
  voided: boolean;
  total_cost: number;
  items: PurchaseBillItem[];
}

export interface ReorderSuggestion {
  product_id: string;
  name: string;
  unit: string;
  quantity: number;
  low_stock_level: number;
  suggested_quantity: number;
  last_supplier: string | null;
  last_cost_price: number | null;
  last_purchased_at: string | null;
}

// ---------- Mappers ----------

export function mapAppFulfilmentToApi(
  mode: ShoppingMode,
  fulfillment: FulfillmentType
): ApiFulfilmentType {
  if (mode === 'instore' || fulfillment === 'instore') return 'in_store';
  return 'pickup';
}

export function mapApiFulfilmentToApp(raw: string | null | undefined): {
  mode: ShoppingMode;
  fulfillment: FulfillmentType;
} {
  const normalized = (raw ?? 'in_store').toLowerCase();
  if (normalized === 'pickup' || normalized === 'takeaway') {
    return { mode: 'online', fulfillment: 'takeaway' };
  }
  if (normalized === 'delivery') {
    return { mode: 'online', fulfillment: 'delivery' };
  }
  return { mode: 'instore', fulfillment: 'instore' };
}

export function mapApiStatusToOrderStatus(
  status: ApiOrderStatus | string,
  fulfillment: FulfillmentType
): {
  status: OrderStatus;
  badgePrimary: string;
  badgeSecondary: string;
} {
  const s = status.toLowerCase();
  switch (s) {
    case 'pending':
      return {
        status: 'Pending',
        badgePrimary: 'Pending',
        badgeSecondary: 'Awaiting Payment',
      };
    case 'paid':
      return {
        status: 'Paid',
        badgePrimary: 'Paid',
        badgeSecondary: fulfillment === 'takeaway' ? 'Ready for Pickup' : 'Confirmed',
      };
    case 'completed':
      return {
        status: fulfillment === 'takeaway' ? 'Picked Up' : 'Completed',
        badgePrimary: 'Completed',
        badgeSecondary: fulfillment === 'delivery' ? 'Delivered' : 'Handed Over',
      };
    case 'cancelled':
      return {
        status: 'Cancelled',
        badgePrimary: 'Cancelled',
        badgeSecondary: 'Order Void',
      };
    case 'refunded':
      return {
        status: 'Refunded',
        badgePrimary: 'Refunded',
        badgeSecondary: 'Amount Returned',
      };
    default:
      return {
        status: 'Paid',
        badgePrimary: status,
        badgeSecondary: 'Updated',
      };
  }
}

export function mapApiOrderLinesToOrderItems(lines: ApiShopOrderLine[]): OrderItem[] {
  return lines.map((line, index) => {
    const unitPrice = Number(line.unit_price) || 0;
    return {
      productId: `line-${index}`,
      name: line.products?.name?.trim() || `Item #${index + 1}`,
      image: IMG.catSnacks,
      weight: line.products?.unit?.trim() || 'pcs',
      quantity: Number(line.quantity) || 1,
      unitPrice,
      unitMrp: unitPrice,
    };
  });
}

export function mapApiOrderToOrder(
  apiOrder: ApiShopOrder,
  options: {
    storeName?: string;
    storeImage?: string;
    items?: OrderItem[];
    paymentMethod?: string;
  } = {}
): Order {
  const { mode, fulfillment } = mapApiFulfilmentToApp(apiOrder.fulfilment_type);
  const { status, badgePrimary, badgeSecondary } = mapApiStatusToOrderStatus(
    apiOrder.status,
    fulfillment
  );
  const dt = new Date(apiOrder.created_at || Date.now());
  const orderCode =
    apiOrder.order_number !== null && apiOrder.order_number !== undefined
      ? String(apiOrder.order_number)
      : apiOrder.order_id.slice(0, 6).toUpperCase();

  return {
    id: apiOrder.order_id,
    orderCode,
    martId: apiOrder.store_id,
    martName: options.storeName || apiOrder.stores?.name || 'PayMall Partner Store',
    martImage: options.storeImage || IMG.freshMart,
    mode,
    fulfillment,
    status,
    statusBadgePrimary: badgePrimary,
    statusBadgeSecondary: badgeSecondary,
    dateGroup: dt.toLocaleDateString('en-US', {
      weekday: 'short',
      month: 'short',
      day: '2-digit',
      year: 'numeric',
    }),
    dateDisplay: dt.toLocaleDateString('en-US', {
      month: 'short',
      day: '2-digit',
      year: 'numeric',
    }),
    timeDisplay: dt.toLocaleTimeString('en-US', {
      hour: '2-digit',
      minute: '2-digit',
    }),
    deliveryAddress: options.items ? undefined : (apiOrder.delivery_address ?? undefined),
    paymentMethod:
      options.paymentMethod ||
      apiOrder.payment_method ||
      (apiOrder.paid_at ? 'UPI' : 'Pending Payment'),
    transactionId: apiOrder.transaction_id ?? undefined,
    totalPaid: Number(apiOrder.total_amount) || 0,
    totalSavings: Number(apiOrder.total_savings) || 0,
    items:
      options.items && options.items.length > 0
        ? options.items
        : Array.isArray(apiOrder.items)
          ? apiOrder.items
          : [],
    createdAt: apiOrder.created_at,
    expiresAt: apiOrder.expires_at,
    paidAt: apiOrder.paid_at,
    cancelReason: apiOrder.cancel_reason,
    isLive: true,
  };
}

function toQueryString(params: Record<string, string | number | undefined>): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== '') {
      sp.set(k, String(v));
    }
  }
  const s = sp.toString();
  return s ? `?${s}` : '';
}

// ---------- Shop Cart, Checkout & Orders (/functions/v1/shop/*) ----------

export async function fetchShopCart(storeId: string): Promise<EdgeResponse<unknown>> {
  const qs = toQueryString({ store_id: storeId });
  return callEdgeFunction(`shop/cart${qs}`, { method: 'GET' });
}

export async function setShopCartItem(payload: {
  store_id: string;
  product_id: string;
  quantity: number;
  unit_price?: number;
  unit_mrp?: number;
  name?: string;
  weight?: string;
  image?: string;
}): Promise<EdgeResponse<unknown>> {
  return callEdgeFunction('shop/cart/items', {
    method: 'PUT',
    body: {
      store_id: payload.store_id,
      product_id: payload.product_id,
      quantity: payload.quantity,
    },
  });
}

export async function clearShopCart(storeId: string): Promise<EdgeResponse<unknown>> {
  const qs = toQueryString({ store_id: storeId });
  return callEdgeFunction(`shop/cart${qs}`, { method: 'DELETE' });
}

export async function checkoutShopCart(payload: {
  store_id: string;
  fulfilment_type?: ApiFulfilmentType;
  pickup_at?: string;
  idempotency_key?: string;
  total_amount?: number;
  total_savings?: number;
  payment_method?: string;
  delivery_address?: string;
  items?: OrderItem[];
}): Promise<EdgeResponse<{ order: ApiShopOrder; duplicate?: boolean }>> {
  return callEdgeFunction<{ order: ApiShopOrder; duplicate?: boolean }>('shop/checkout', {
    method: 'POST',
    body: {
      store_id: payload.store_id,
      fulfilment_type: payload.fulfilment_type,
      pickup_at: payload.pickup_at,
      idempotency_key: payload.idempotency_key,
    },
  });
}

export async function fetchShopOrders(
  status?: ApiOrderStatus
): Promise<EdgeResponse<{ orders: ApiShopOrder[] }>> {
  const qs = toQueryString({ status });
  return callEdgeFunction<{ orders: ApiShopOrder[] }>(`shop/orders${qs}`, {
    method: 'GET',
  });
}

export async function fetchShopOrderDetail(
  orderId: string
): Promise<EdgeResponse<{ order: ApiShopOrder; items: ApiShopOrderLine[] }>> {
  return callEdgeFunction<{ order: ApiShopOrder; items: ApiShopOrderLine[] }>(
    `shop/orders/${encodeURIComponent(orderId)}`,
    { method: 'GET' }
  );
}

export async function cancelShopOrder(
  orderId: string,
  reason?: string
): Promise<EdgeResponse<{ order: ApiShopOrder }>> {
  return callEdgeFunction<{ order: ApiShopOrder }>(
    `shop/orders/${encodeURIComponent(orderId)}/cancel`,
    {
      method: 'POST',
      body: reason ? { reason } : {},
    }
  );
}

// ---------- Customer Payments (/functions/v1/payments/*) ----------

export async function startOrderPayment(
  orderId: string
): Promise<EdgeResponse<PaymentStartResponse>> {
  return callEdgeFunction<PaymentStartResponse>('payments/start', {
    method: 'POST',
    body: { order_id: orderId },
  });
}

export async function completeMockPayment(payload: {
  transaction_id: string;
  outcome: 'success' | 'failed';
  amount?: number;
}): Promise<EdgeResponse<unknown>> {
  return callEdgeFunction('payments/mock/complete', {
    method: 'POST',
    body: payload,
  });
}

export async function fetchPaymentStatus(
  orderId: string
): Promise<EdgeResponse<PaymentStatusResponse>> {
  const qs = toQueryString({ order_id: orderId });
  return callEdgeFunction<PaymentStatusResponse>(`payments/status${qs}`, {
    method: 'GET',
  });
}

// ---------- Wholesaler Purchases (/functions/v1/purchases/*) ----------

export async function recordPurchaseBill(payload: {
  supplier_name?: string;
  purchased_at?: string;
  bill_image_url?: string;
  note?: string;
  cost_method?: PurchaseCostMethod;
  items: PurchaseBillItemInput[];
}): Promise<EdgeResponse<{ bill_id: string; total_cost: number }>> {
  return callEdgeFunction('purchases', {
    method: 'POST',
    body: payload,
  });
}

export async function fetchPurchaseBills(params: {
  period?: string;
  from?: string;
  to?: string;
  supplier?: string;
  product_id?: string;
} = {}): Promise<
  EdgeResponse<{ from: string; to: string; bills: PurchaseBill[]; total_spent: number }>
> {
  const qs = toQueryString({
    period: params.period ?? '30d',
    from: params.from,
    to: params.to,
    supplier: params.supplier,
    product_id: params.product_id,
  });
  return callEdgeFunction(`purchases${qs}`, { method: 'GET' });
}

export async function fetchPurchaseBillDetail(
  billId: string
): Promise<EdgeResponse<{ bill: PurchaseBill }>> {
  return callEdgeFunction(`purchases/${encodeURIComponent(billId)}`, {
    method: 'GET',
  });
}

export async function voidPurchaseBill(
  billId: string
): Promise<EdgeResponse<{ lines_cancelled: number; note: string }>> {
  return callEdgeFunction(`purchases/${encodeURIComponent(billId)}/void`, {
    method: 'POST',
    body: {},
  });
}

export async function fetchReorderSuggestions(): Promise<
  EdgeResponse<{ count: number; suggestions: ReorderSuggestion[] }>
> {
  return callEdgeFunction('purchases/reorder-suggestions', {
    method: 'GET',
  });
}

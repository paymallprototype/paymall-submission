import { callEdgeFunction, EdgeResponse } from './edgeApi';

export type ReportPeriod = 'today' | 'yesterday' | 'week' | '30d' | 'month';
export type StoreOrderStatus =
  | 'any'
  | 'pending'
  | 'paid'
  | 'completed'
  | 'cancelled'
  | 'refunded';
export type CounterPayMethod = 'cash' | 'upi_qr' | 'card';
export type TopProductSortBy = 'profit' | 'revenue' | 'quantity';

export interface AdminOrderRow {
  order_id: string;
  order_number: number;
  customer_id: string;
  customer_name?: string | null;
  store_id?: string;
  stores?: { name?: string | null } | null;
  customers?: { name?: string | null } | null;
  status: string;
  total_amount: number;
  fulfilment_type: string;
  pickup_at: string | null;
  expires_at?: string | null;
  created_at: string;
  paid_at: string | null;
  completed_at?: string | null;
  cancel_reason?: string | null;
  refund_reason?: string | null;
  refunded_at?: string | null;
}

export interface AdminOrderLineItem {
  quantity: number;
  unit_price: number;
  products?: { name?: string | null; unit?: string | null } | null;
}

export interface AdminOrderPayment {
  transaction_id: string;
  gateway: string;
  method: string;
  amount: number;
  status: string;
  paid_at: string | null;
  needs_refund: boolean;
  note: string | null;
}

export interface AdminOrderDetailResponse {
  order: AdminOrderRow;
  customer?: { name?: string | null; phone?: string | null; email?: string | null } | null;
  items: AdminOrderLineItem[];
  payments: AdminOrderPayment[];
}

export interface RefundNeededPayment {
  transaction_id: string;
  order_id: string;
  gateway: string;
  method: string;
  amount: number;
  status?: string;
  note: string | null;
  created_at: string;
  orders?: {
    order_number?: number;
    store_id?: string;
    stores?: { name?: string | null } | null;
  } | null;
}

export interface StoreDueCustomer {
  customer_id: string;
  name?: string | null;
  phone?: string | null;
  unpaid_orders?: number;
  unpaid_amount?: number;
  open_cart_items?: number;
  open_cart_amount?: number;
  [key: string]: unknown;
}

export interface StoreSummaryReport {
  from_date: string;
  to_date: string;
  orders: number;
  revenue: number;
  profit: number | null;
  average_order_value: number;
  items_without_cost?: number;
  refunds?: { orders?: number; amount?: number };
  pending?: { orders?: number; amount?: number };
}

export interface StoreDailyRow {
  day: string;
  orders: number;
  revenue: number;
  profit: number | null;
}

export interface StoreTopProductRow {
  product_id?: string;
  name: string;
  unit?: string;
  quantity: number;
  revenue: number;
  profit: number | null;
}

export interface StoreStockReport {
  total_products?: number;
  total_stock_value?: number;
  total_retail_value?: number;
  low_stock_count?: number;
  out_of_stock_count?: number;
  slow_moving?: Array<{ product_id?: string; name: string; quantity?: number; stock_value?: number }>;
  [key: string]: unknown;
}

export interface StorePurchasesReport {
  from_date: string;
  to_date: string;
  bills?: number;
  total_spent?: number;
  [key: string]: unknown;
}

export interface PlatformStatsResponse {
  stores: number;
  active_stores: number;
  suspended_stores: number;
  business_users: number;
  customers: number;
  products: number;
  orders: number;
}

function toQS(params: Record<string, string | number | undefined>): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== '') sp.set(k, String(v));
  }
  const s = sp.toString();
  return s ? `?${s}` : '';
}

// ---------- Store Orders (/functions/v1/store-orders/*) ----------

export async function fetchStoreOrders(
  params: { status?: StoreOrderStatus; date?: string; limit?: number } = {}
): Promise<EdgeResponse<{ orders: AdminOrderRow[]; now_ist_hint?: string }>> {
  const qs = toQS({
    status: params.status ?? 'any',
    date: params.date,
    limit: params.limit ?? 50,
  });
  return callEdgeFunction(`store-orders${qs}`, { method: 'GET' });
}

export async function fetchStoreOrderDetail(
  orderId: string
): Promise<EdgeResponse<AdminOrderDetailResponse>> {
  return callEdgeFunction(`store-orders/${encodeURIComponent(orderId)}`, { method: 'GET' });
}

export async function recordCounterPayment(
  orderId: string,
  payload: { method: CounterPayMethod; reference?: string }
): Promise<EdgeResponse<{ order: AdminOrderRow; already?: boolean }>> {
  return callEdgeFunction(`store-orders/${encodeURIComponent(orderId)}/pay-counter`, {
    method: 'POST',
    body: payload,
  });
}

export async function completeStoreOrder(
  orderId: string
): Promise<EdgeResponse<{ order: AdminOrderRow; already?: boolean }>> {
  return callEdgeFunction(`store-orders/${encodeURIComponent(orderId)}/complete`, {
    method: 'POST',
    body: {},
  });
}

export async function cancelStoreOrder(
  orderId: string,
  reason?: string
): Promise<EdgeResponse<{ order: AdminOrderRow; already?: boolean }>> {
  return callEdgeFunction(`store-orders/${encodeURIComponent(orderId)}/cancel`, {
    method: 'POST',
    body: reason ? { reason } : {},
  });
}

export async function refundStoreOrder(
  orderId: string,
  payload: { reason?: string; restock?: boolean }
): Promise<EdgeResponse<{ order: AdminOrderRow; already?: boolean; return_by_hand?: number }>> {
  return callEdgeFunction(`store-orders/${encodeURIComponent(orderId)}/refund`, {
    method: 'POST',
    body: payload,
  });
}

export async function fetchStoreDues(): Promise<EdgeResponse<{ customers: StoreDueCustomer[] }>> {
  return callEdgeFunction('store-orders/dues', { method: 'GET' });
}

export async function billCustomerCart(
  customerId: string
): Promise<EdgeResponse<{ order: AdminOrderRow }>> {
  return callEdgeFunction(
    `store-orders/customers/${encodeURIComponent(customerId)}/bill-cart`,
    { method: 'POST', body: {} }
  );
}

export async function fetchStoreRefundsNeeded(): Promise<
  EdgeResponse<{ payments: RefundNeededPayment[] }>
> {
  return callEdgeFunction('store-orders/refunds-needed', { method: 'GET' });
}

export async function resolveStoreRefund(
  transactionId: string,
  note?: string
): Promise<EdgeResponse<{ return_money_by_hand?: boolean }>> {
  return callEdgeFunction(
    `store-orders/transactions/${encodeURIComponent(transactionId)}/resolve-refund`,
    { method: 'POST', body: note ? { note } : {} }
  );
}

// ---------- Store Reports (/functions/v1/reports/*) ----------

export async function fetchStoreReportSummary(
  period: ReportPeriod
): Promise<EdgeResponse<StoreSummaryReport>> {
  return callEdgeFunction(`reports/summary?period=${encodeURIComponent(period)}`, {
    method: 'GET',
  });
}

export async function fetchStoreDailyReport(
  period: ReportPeriod
): Promise<EdgeResponse<{ from_date: string; to_date: string; days: StoreDailyRow[] }>> {
  return callEdgeFunction(`reports/daily?period=${encodeURIComponent(period)}`, {
    method: 'GET',
  });
}

export async function fetchStoreTopProducts(
  period: ReportPeriod,
  by: TopProductSortBy = 'profit',
  limit = 10
): Promise<EdgeResponse<{ from_date: string; to_date: string; products: StoreTopProductRow[] }>> {
  return callEdgeFunction(
    `reports/top-products?period=${encodeURIComponent(period)}&by=${encodeURIComponent(by)}&limit=${limit}`,
    { method: 'GET' }
  );
}

export async function fetchStoreStockReport(): Promise<EdgeResponse<StoreStockReport>> {
  return callEdgeFunction('reports/stock', { method: 'GET' });
}

export async function fetchStorePurchasesReport(
  period: ReportPeriod
): Promise<EdgeResponse<StorePurchasesReport>> {
  return callEdgeFunction(`reports/purchases?period=${encodeURIComponent(period)}`, {
    method: 'GET',
  });
}

// ---------- Platform Admin Orders & Reports (/functions/v1/platform-admin/*) ----------

export async function fetchPlatformOrders(
  params: { store_id?: string; status?: string; order_number?: string } = {}
): Promise<EdgeResponse<{ orders: AdminOrderRow[] }>> {
  const qs = toQS({
    store_id: params.store_id,
    status: params.status && params.status !== 'any' ? params.status : undefined,
    order_number: params.order_number?.trim() || undefined,
  });
  return callEdgeFunction(`platform-admin/orders${qs}`, { method: 'GET' });
}

export async function fetchPlatformOrderDetail(
  orderId: string
): Promise<EdgeResponse<AdminOrderDetailResponse>> {
  return callEdgeFunction(`platform-admin/orders/${encodeURIComponent(orderId)}`, {
    method: 'GET',
  });
}

export async function fetchPlatformRefundsNeeded(): Promise<
  EdgeResponse<{ payments: RefundNeededPayment[] }>
> {
  return callEdgeFunction('platform-admin/refunds-needed', { method: 'GET' });
}

export async function resolvePlatformRefund(
  transactionId: string,
  note?: string
): Promise<EdgeResponse<Record<string, unknown>>> {
  return callEdgeFunction(
    `platform-admin/transactions/${encodeURIComponent(transactionId)}/resolve-refund`,
    { method: 'POST', body: note ? { note } : {} }
  );
}

export async function expirePlatformPendingOrders(): Promise<
  EdgeResponse<{ expired_orders: number }>
> {
  return callEdgeFunction('platform-admin/maintenance/expire-orders', {
    method: 'POST',
    body: {},
  });
}

export async function fetchPlatformStats(): Promise<EdgeResponse<PlatformStatsResponse>> {
  return callEdgeFunction('platform-admin/stats', { method: 'GET' });
}

export async function fetchPlatformOverviewReport(
  period: ReportPeriod
): Promise<EdgeResponse<Record<string, unknown>>> {
  return callEdgeFunction(
    `platform-admin/reports/overview?period=${encodeURIComponent(period)}`,
    { method: 'GET' }
  );
}

export async function fetchPlatformStoresReport(
  period: ReportPeriod
): Promise<EdgeResponse<{ from_date: string; to_date: string; stores: Array<Record<string, unknown>> }>> {
  return callEdgeFunction(
    `platform-admin/reports/stores?period=${encodeURIComponent(period)}`,
    { method: 'GET' }
  );
}

export async function fetchPlatformVoiceReport(
  period: ReportPeriod
): Promise<EdgeResponse<Record<string, unknown>>> {
  return callEdgeFunction(
    `platform-admin/reports/voice?period=${encodeURIComponent(period)}`,
    { method: 'GET' }
  );
}

import React, { useCallback, useEffect, useState } from 'react';
import { usePayMall } from '../../context/PayMallContext';
import {
  AdminOrderDetailResponse,
  AdminOrderRow,
  billCustomerCart,
  cancelStoreOrder,
  completeStoreOrder,
  CounterPayMethod,
  expirePlatformPendingOrders,
  fetchPlatformOrderDetail,
  fetchPlatformOrders,
  fetchPlatformRefundsNeeded,
  fetchStoreDues,
  fetchStoreOrderDetail,
  fetchStoreOrders,
  fetchStoreRefundsNeeded,
  recordCounterPayment,
  RefundNeededPayment,
  refundStoreOrder,
  resolvePlatformRefund,
  resolveStoreRefund,
  StoreDueCustomer,
  StoreOrderStatus,
} from '../../lib/adminApi';

const STATUS_FILTERS: Array<{ id: StoreOrderStatus; label: string }> = [
  { id: 'any', label: 'All' },
  { id: 'pending', label: 'Pending' },
  { id: 'paid', label: 'Paid' },
  { id: 'completed', label: 'Completed' },
  { id: 'cancelled', label: 'Cancelled' },
  { id: 'refunded', label: 'Refunded' },
];

const STATUS_BADGE: Record<string, string> = {
  pending: 'bg-discount-gold text-on-discount-gold',
  paid: 'bg-info-container text-on-info-container',
  completed: 'bg-success text-on-success',
  cancelled: 'bg-light-surface-container-low text-light-on-surface-variant',
  refunded: 'bg-light-error-container text-light-on-error-container',
};

const formatIST = (iso: string | null | undefined): string => {
  if (!iso) return '-';
  return new Date(Date.parse(iso) + 5.5 * 3600e3).toISOString().replace('T', ' ').slice(0, 16);
};

export const OrdersAdminPanel: React.FC = () => {
  const { database, isMasterAdmin, isBusinessUser, isOnline, showToast, refreshLiveCatalog } =
    usePayMall();

  const [statusFilter, setStatusFilter] = useState<StoreOrderStatus>('any');
  const [dateFilter, setDateFilter] = useState<string>('');
  const [storeFilter, setStoreFilter] = useState<string>('');
  const [orderNumberQuery, setOrderNumberQuery] = useState<string>('');
  const [autoRefresh, setAutoRefresh] = useState<boolean>(true);

  const [orders, setOrders] = useState<AdminOrderRow[]>([]);
  const [refundsNeeded, setRefundsNeeded] = useState<RefundNeededPayment[]>([]);
  const [dues, setDues] = useState<StoreDueCustomer[]>([]);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [detail, setDetail] = useState<AdminOrderDetailResponse | null>(null);
  const [detailLoading, setDetailLoading] = useState<boolean>(false);

  // Action states
  const [actionBusy, setActionBusy] = useState<boolean>(false);
  const [payMethod, setPayMethod] = useState<CounterPayMethod>('upi_qr');
  const [payRef, setPayRef] = useState<string>('');
  const [cancelReason, setCancelReason] = useState<string>('');
  const [refundReason, setRefundReason] = useState<string>('');
  const [refundRestock, setRefundRestock] = useState<boolean>(true);

  const loadOrders = useCallback(
    async (silent = false) => {
      if (!isOnline || (!isBusinessUser && !isMasterAdmin)) return;
      if (!silent) setLoading(true);
      setError(null);

      try {
        if (isMasterAdmin && !isBusinessUser) {
          const [ordersRes, refundsRes] = await Promise.all([
            fetchPlatformOrders({
              store_id: storeFilter || undefined,
              status: statusFilter,
              order_number: orderNumberQuery,
            }),
            fetchPlatformRefundsNeeded(),
          ]);
          if (!ordersRes.ok) {
            setError(ordersRes.error || 'Could not load platform orders.');
          } else {
            setOrders(ordersRes.data?.orders ?? []);
          }
          if (refundsRes.ok) {
            setRefundsNeeded(refundsRes.data?.payments ?? []);
          }
        } else {
          const [ordersRes, refundsRes, duesRes] = await Promise.all([
            fetchStoreOrders({
              status: statusFilter,
              date: dateFilter || undefined,
              limit: 60,
            }),
            fetchStoreRefundsNeeded(),
            fetchStoreDues(),
          ]);
          if (!ordersRes.ok) {
            setError(ordersRes.error || 'Could not load store orders.');
          } else {
            setOrders(ordersRes.data?.orders ?? []);
          }
          if (refundsRes.ok) {
            setRefundsNeeded(refundsRes.data?.payments ?? []);
          }
          if (duesRes.ok) {
            setDues(duesRes.data?.customers ?? []);
          }
        }
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [
      dateFilter,
      isBusinessUser,
      isMasterAdmin,
      isOnline,
      orderNumberQuery,
      statusFilter,
      storeFilter,
    ]
  );

  useEffect(() => {
    void loadOrders();
  }, [loadOrders]);

  useEffect(() => {
    if (!autoRefresh) return;
    const timer = window.setInterval(() => {
      void loadOrders(true);
    }, 10000);
    return () => window.clearInterval(timer);
  }, [autoRefresh, loadOrders]);

  const openOrderDetail = useCallback(
    async (orderId: string) => {
      setSelectedOrderId(orderId);
      setDetailLoading(true);
      try {
        const res =
          isMasterAdmin && !isBusinessUser
            ? await fetchPlatformOrderDetail(orderId)
            : await fetchStoreOrderDetail(orderId);
        if (res.ok && res.data) {
          setDetail(res.data);
        } else {
          showToast(res.error || 'Could not load order details.');
        }
      } finally {
        setDetailLoading(false);
      }
    },
    [isBusinessUser, isMasterAdmin, showToast]
  );

  const handlePayCounter = async (orderId: string) => {
    setActionBusy(true);
    try {
      const res = await recordCounterPayment(orderId, {
        method: payMethod,
        reference: payRef.trim() || undefined,
      });
      if (!res.ok) {
        showToast(res.error || 'Counter payment failed.');
        return;
      }
      showToast('Payment recorded.');
      setPayRef('');
      await Promise.all([loadOrders(true), openOrderDetail(orderId)]);
    } finally {
      setActionBusy(false);
    }
  };

  const handleComplete = async (orderId: string) => {
    setActionBusy(true);
    try {
      const res = await completeStoreOrder(orderId);
      if (!res.ok) {
        showToast(res.error || 'Could not complete order.');
        return;
      }
      showToast('Order handed over & completed.');
      await Promise.all([loadOrders(true), openOrderDetail(orderId)]);
    } finally {
      setActionBusy(false);
    }
  };

  const handleCancel = async (orderId: string) => {
    setActionBusy(true);
    try {
      const res = await cancelStoreOrder(orderId, cancelReason.trim() || undefined);
      if (!res.ok) {
        showToast(res.error || 'Could not cancel order.');
        return;
      }
      showToast('Order cancelled and stock returned.');
      setCancelReason('');
      await Promise.all([loadOrders(true), openOrderDetail(orderId), refreshLiveCatalog()]);
    } finally {
      setActionBusy(false);
    }
  };

  const handleRefund = async (orderId: string) => {
    setActionBusy(true);
    try {
      const res = await refundStoreOrder(orderId, {
        reason: refundReason.trim() || undefined,
        restock: refundRestock,
      });
      if (!res.ok) {
        showToast(res.error || 'Refund failed.');
        return;
      }
      const handBack = Number(res.data?.return_by_hand || 0);
      showToast(
        handBack > 0
          ? `Order refunded. Return ₹${handBack} by hand at counter.`
          : 'Order refunded.'
      );
      setRefundReason('');
      await Promise.all([loadOrders(true), openOrderDetail(orderId), refreshLiveCatalog()]);
    } finally {
      setActionBusy(false);
    }
  };

  const handleResolveRefund = async (transactionId: string) => {
    setActionBusy(true);
    try {
      const res =
        isMasterAdmin && !isBusinessUser
          ? await resolvePlatformRefund(transactionId, 'Resolved in admin panel')
          : await resolveStoreRefund(transactionId, 'Resolved in admin panel');
      if (!res.ok) {
        showToast(res.error || 'Could not resolve refund.');
        return;
      }
      showToast('Refund marked resolved.');
      await loadOrders(true);
    } finally {
      setActionBusy(false);
    }
  };

  const handleBillCart = async (customerId: string) => {
    setActionBusy(true);
    try {
      const res = await billCustomerCart(customerId);
      if (!res.ok) {
        showToast(res.error || 'Could not bill customer cart.');
        return;
      }
      showToast('Customer cart converted into an order.');
      await loadOrders(true);
      if (res.data?.order?.order_id) {
        await openOrderDetail(res.data.order.order_id);
      }
    } finally {
      setActionBusy(false);
    }
  };

  const handleExpireOrders = async () => {
    setActionBusy(true);
    try {
      const res = await expirePlatformPendingOrders();
      if (!res.ok) {
        showToast(res.error || 'Could not expire unpaid orders.');
        return;
      }
      showToast(`Expired ${res.data?.expired_orders ?? 0} unpaid orders.`);
      await loadOrders(true);
    } finally {
      setActionBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      {/* Live Orders Header & Filters */}
      <section className="rounded-xl bg-light-surface-container-lowest border border-light-outline-variant p-4 shadow-sm flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2">
            <span
              className={`w-2.5 h-2.5 rounded-full ${
                autoRefresh ? 'bg-success animate-pulse' : 'bg-light-outline-variant'
              }`}
            />
            <h2 className="font-title text-title-md text-light-secondary font-bold">
              {isMasterAdmin && !isBusinessUser ? 'Platform Orders' : 'Live Store Orders'}
            </h2>
          </div>

          <div className="flex items-center gap-2">
            <label className="flex items-center gap-1.5 text-xs text-light-on-surface-variant cursor-pointer">
              <input
                type="checkbox"
                checked={autoRefresh}
                onChange={(e) => setAutoRefresh(e.target.checked)}
              />
              Auto-refresh (10s)
            </label>
            <button
              type="button"
              disabled={loading}
              onClick={() => void loadOrders()}
              className="rounded-full border border-light-outline-variant px-3 py-1 font-label text-label-sm font-semibold text-light-secondary disabled:opacity-50"
            >
              {loading ? 'Refreshing...' : 'Refresh'}
            </button>
          </div>
        </div>

        {/* Status Filter Pills */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
          {STATUS_FILTERS.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => setStatusFilter(s.id)}
              className={`shrink-0 rounded-full px-3 py-1 font-label text-label-sm border transition-colors ${
                statusFilter === s.id
                  ? 'bg-light-secondary text-light-on-secondary border-light-secondary font-bold'
                  : 'bg-light-surface-container-low text-light-on-surface border-light-outline-variant'
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>

        {/* Date or Master Admin Filters */}
        {isMasterAdmin && !isBusinessUser ? (
          <div className="grid grid-cols-2 gap-2">
            <select
              value={storeFilter}
              onChange={(e) => setStoreFilter(e.target.value)}
              className="rounded-lg border border-light-outline-variant bg-light-surface-container-low px-2.5 py-2 text-xs"
            >
              <option value="">All Stores</option>
              {database.marts.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
            <input
              type="number"
              value={orderNumberQuery}
              onChange={(e) => setOrderNumberQuery(e.target.value)}
              placeholder="Order # (e.g. 12)"
              className="rounded-lg border border-light-outline-variant bg-light-surface-container-low px-2.5 py-2 text-xs"
            />
          </div>
        ) : (
          <div className="flex items-center gap-2">
            <input
              type="date"
              value={dateFilter}
              onChange={(e) => setDateFilter(e.target.value)}
              className="rounded-lg border border-light-outline-variant bg-light-surface-container-low px-2.5 py-1.5 text-xs"
            />
            {dateFilter ? (
              <button
                type="button"
                onClick={() => setDateFilter('')}
                className="text-xs text-light-secondary underline"
              >
                Clear date
              </button>
            ) : null}
          </div>
        )}

        {isMasterAdmin ? (
          <div className="flex justify-end">
            <button
              type="button"
              disabled={actionBusy}
              onClick={() => void handleExpireOrders()}
              className="rounded-lg border border-light-outline-variant bg-light-surface-container-low px-3 py-1.5 font-label text-label-sm font-semibold text-light-secondary disabled:opacity-50"
            >
              Expire Unpaid Orders
            </button>
          </div>
        ) : null}

        {error ? <p className="font-body text-body-sm text-light-error">{error}</p> : null}
      </section>

      {/* Selected Order Detail Drawer */}
      {selectedOrderId ? (
        <section className="rounded-xl bg-light-surface-container-lowest border-2 border-light-secondary p-4 shadow-sm flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-title text-title-md text-light-secondary font-bold">
              {detail?.order ? `Order #${detail.order.order_number}` : 'Order Details'}
            </h3>
            <button
              type="button"
              onClick={() => {
                setSelectedOrderId(null);
                setDetail(null);
              }}
              className="rounded-full border border-light-outline-variant px-2.5 py-1 text-xs font-semibold text-light-secondary"
            >
              Close
            </button>
          </div>

          {detailLoading || !detail ? (
            <p className="text-sm text-light-on-surface-variant">Loading order details...</p>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span
                  className={`rounded-full px-2.5 py-0.5 font-bold uppercase ${
                    STATUS_BADGE[detail.order.status] ?? 'bg-light-surface-container-low'
                  }`}
                >
                  {detail.order.status}
                </span>
                <span className="font-bold text-light-secondary">
                  ₹{Number(detail.order.total_amount).toFixed(2)}
                </span>
                <span className="text-light-on-surface-variant">
                  {detail.order.fulfilment_type} • {formatIST(detail.order.created_at)}
                </span>
              </div>

              {detail.customer ? (
                <p className="text-xs text-light-on-surface-variant">
                  Customer: <strong>{detail.customer.name || 'Customer'}</strong>
                  {detail.customer.phone ? ` (${detail.customer.phone})` : ''}
                </p>
              ) : null}

              {/* Items */}
              <div className="rounded-lg bg-light-surface-container-low p-2.5 flex flex-col gap-1">
                <span className="text-xs font-bold text-light-secondary">Items</span>
                {detail.items.map((it, idx) => (
                  <div key={idx} className="flex justify-between text-xs">
                    <span>
                      {it.products?.name ?? 'Item'} × {it.quantity} {it.products?.unit ?? ''}
                    </span>
                    <span className="font-semibold">
                      ₹{(Number(it.quantity) * Number(it.unit_price)).toFixed(2)}
                    </span>
                  </div>
                ))}
              </div>

              {/* Payments */}
              {detail.payments.length > 0 ? (
                <div className="rounded-lg bg-light-surface-container-low p-2.5 flex flex-col gap-1">
                  <span className="text-xs font-bold text-light-secondary">Payments</span>
                  {detail.payments.map((p) => (
                    <div key={p.transaction_id} className="flex justify-between text-xs">
                      <span>
                        {p.gateway}/{p.method} ({p.status})
                      </span>
                      <span className="font-semibold">₹{Number(p.amount).toFixed(2)}</span>
                    </div>
                  ))}
                </div>
              ) : null}

              {/* Store Actions */}
              {isBusinessUser ? (
                <div className="flex flex-col gap-2.5 pt-1 border-t border-light-outline-variant">
                  {detail.order.status === 'pending' ? (
                    <>
                      <div className="flex gap-2 items-center flex-wrap">
                        <select
                          value={payMethod}
                          onChange={(e) => setPayMethod(e.target.value as CounterPayMethod)}
                          className="rounded-lg border border-light-outline-variant bg-light-surface-container-low px-2.5 py-2 text-xs"
                        >
                          <option value="upi_qr">UPI QR</option>
                          <option value="cash">Cash</option>
                          <option value="card">Card</option>
                        </select>
                        <input
                          type="text"
                          value={payRef}
                          onChange={(e) => setPayRef(e.target.value)}
                          placeholder="Ref (optional)"
                          className="flex-1 min-w-[120px] rounded-lg border border-light-outline-variant bg-light-surface-container-low px-2.5 py-2 text-xs"
                        />
                        <button
                          type="button"
                          disabled={actionBusy}
                          onClick={() => void handlePayCounter(detail.order.order_id)}
                          className="rounded-lg bg-light-secondary text-light-on-secondary px-3 py-2 text-xs font-bold disabled:opacity-50"
                        >
                          Take Counter Pay
                        </button>
                      </div>

                      <div className="flex gap-2 items-center">
                        <input
                          type="text"
                          value={cancelReason}
                          onChange={(e) => setCancelReason(e.target.value)}
                          placeholder="Cancel reason (optional)"
                          className="flex-1 rounded-lg border border-light-outline-variant bg-light-surface-container-low px-2.5 py-2 text-xs"
                        />
                        <button
                          type="button"
                          disabled={actionBusy}
                          onClick={() => void handleCancel(detail.order.order_id)}
                          className="rounded-lg border border-light-error text-light-error px-3 py-2 text-xs font-bold disabled:opacity-50"
                        >
                          Cancel Order
                        </button>
                      </div>
                    </>
                  ) : null}

                  {detail.order.status === 'paid' ? (
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={() => void handleComplete(detail.order.order_id)}
                      className="w-full rounded-lg bg-success text-on-success py-2.5 text-xs font-bold disabled:opacity-50"
                    >
                      Hand Over / Complete Order
                    </button>
                  ) : null}

                  {detail.order.status === 'paid' || detail.order.status === 'completed' ? (
                    <div className="flex flex-col gap-2 pt-1">
                      <div className="flex gap-2 items-center">
                        <input
                          type="text"
                          value={refundReason}
                          onChange={(e) => setRefundReason(e.target.value)}
                          placeholder="Refund reason (e.g. wrong item)"
                          className="flex-1 rounded-lg border border-light-outline-variant bg-light-surface-container-low px-2.5 py-2 text-xs"
                        />
                        <button
                          type="button"
                          disabled={actionBusy}
                          onClick={() => void handleRefund(detail.order.order_id)}
                          className="rounded-lg border border-light-error text-light-error px-3 py-2 text-xs font-bold disabled:opacity-50"
                        >
                          Refund
                        </button>
                      </div>
                      <label className="flex items-center gap-1.5 text-xs text-light-on-surface-variant">
                        <input
                          type="checkbox"
                          checked={refundRestock}
                          onChange={(e) => setRefundRestock(e.target.checked)}
                        />
                        Return items to stock (restock)
                      </label>
                    </div>
                  ) : null}
                </div>
              ) : null}
            </>
          )}
        </section>
      ) : null}

      {/* Orders List */}
      <section className="flex flex-col gap-2">
        {orders.length === 0 ? (
          <div className="rounded-xl bg-light-surface-container-lowest border border-light-outline-variant p-4 text-sm text-light-on-surface-variant">
            {loading ? 'Loading orders...' : 'No orders match the current filter.'}
          </div>
        ) : (
          orders.map((o) => (
            <button
              key={o.order_id}
              type="button"
              onClick={() => void openOrderDetail(o.order_id)}
              className="text-left rounded-xl bg-light-surface-container-lowest border border-light-outline-variant p-3.5 shadow-sm flex items-center justify-between gap-3 hover:border-light-secondary transition-colors"
            >
              <div className="min-w-0 flex flex-col gap-0.5">
                <div className="flex items-center gap-2">
                  <span className="font-title text-title-sm text-light-secondary font-bold">
                    #{o.order_number}
                  </span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                      STATUS_BADGE[o.status] ?? 'bg-light-surface-container-low'
                    }`}
                  >
                    {o.status}
                  </span>
                  <span className="text-xs text-light-on-surface-variant truncate">
                    {o.customer_name || o.customers?.name || 'Customer'}
                  </span>
                </div>
                <div className="text-xs text-light-on-surface-variant">
                  {o.stores?.name ? `${o.stores.name} • ` : ''}
                  {o.fulfilment_type} • {formatIST(o.created_at)}
                </div>
              </div>
              <div className="font-title text-title-sm text-light-secondary font-bold shrink-0">
                ₹{Number(o.total_amount).toFixed(2)}
              </div>
            </button>
          ))
        )}
      </section>

      {/* Refunds Needed Queue */}
      {refundsNeeded.length > 0 ? (
        <section className="rounded-xl bg-light-surface-container-lowest border border-light-error/40 p-4 shadow-sm flex flex-col gap-2.5">
          <h3 className="font-title text-title-sm text-light-error font-bold">
            Payments Waiting for Refund ({refundsNeeded.length})
          </h3>
          {refundsNeeded.map((p) => (
            <div
              key={p.transaction_id}
              className="flex items-center justify-between gap-2 text-xs border-t border-light-outline-variant pt-2"
            >
              <div>
                <div className="font-semibold text-light-secondary">
                  Order #{p.orders?.order_number ?? '?'} • ₹{Number(p.amount).toFixed(2)} (
                  {p.method})
                </div>
                {p.note ? <div className="text-light-on-surface-variant">{p.note}</div> : null}
              </div>
              <button
                type="button"
                disabled={actionBusy}
                onClick={() => void handleResolveRefund(p.transaction_id)}
                className="rounded-lg bg-light-secondary text-light-on-secondary px-3 py-1.5 font-bold disabled:opacity-50"
              >
                Mark Refunded
              </button>
            </div>
          ))}
        </section>
      ) : null}

      {/* Store Customer Dues / Open Carts */}
      {isBusinessUser && dues.length > 0 ? (
        <section className="rounded-xl bg-light-surface-container-lowest border border-light-outline-variant p-4 shadow-sm flex flex-col gap-2.5">
          <h3 className="font-title text-title-sm text-light-secondary font-bold">
            Customer Dues & Open Carts ({dues.length})
          </h3>
          {dues.map((d) => (
            <div
              key={d.customer_id}
              className="flex items-center justify-between gap-2 text-xs border-t border-light-outline-variant pt-2"
            >
              <div>
                <div className="font-semibold text-light-secondary">
                  {d.name || d.phone || 'Customer'}
                </div>
                <div className="text-light-on-surface-variant">
                  Unpaid orders: ₹{Number(d.unpaid_amount || 0).toFixed(0)} • Open cart: ₹
                  {Number(d.open_cart_amount || 0).toFixed(0)}
                </div>
              </div>
              {Number(d.open_cart_items || 0) > 0 || Number(d.open_cart_amount || 0) > 0 ? (
                <button
                  type="button"
                  disabled={actionBusy}
                  onClick={() => void handleBillCart(d.customer_id)}
                  className="rounded-lg border border-light-secondary text-light-secondary px-3 py-1.5 font-bold disabled:opacity-50"
                >
                  Bill Cart
                </button>
              ) : null}
            </div>
          ))}
        </section>
      ) : null}
    </div>
  );
};

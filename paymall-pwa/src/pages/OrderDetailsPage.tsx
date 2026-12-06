import React, { useEffect, useMemo, useState } from 'react';
import { MobileShell } from '../components/layout/MobileShell';
import { CachedImage } from '../components/templates/CachedImage';
import { PaymentModal, PaymentModalSession } from '../components/templates/PaymentModal';
import { usePayMall } from '../context/PayMallContext';
import { IMG } from '../data/seedData';
import { isUuid, PaymentStatusResponse } from '../lib/checkoutApi';

export const OrderDetailsPage: React.FC = () => {
  const {
    database,
    selectedOrderId,
    navigate,
    showToast,
    isUsingLiveCatalog,
    loadLiveOrderDetails,
    startLiveOrderPayment,
    checkLivePaymentStatus,
    cancelLiveOrder,
  } = usePayMall();

  const [paymentStatus, setPaymentStatus] = useState<PaymentStatusResponse | null>(null);
  const [loadingLive, setLoadingLive] = useState(false);
  const [actionBusy, setActionBusy] = useState<'pay' | 'status' | 'cancel' | null>(null);
  const [paymentSession, setPaymentSession] = useState<PaymentModalSession | null>(null);

  const order = useMemo(
    () => database.orders.find((o) => o.id === selectedOrderId) ?? database.orders[0],
    [database.orders, selectedOrderId]
  );

  useEffect(() => {
    if (!order || (!isUsingLiveCatalog && !order.isLive) || (!isUuid(order.id) && !order.isLive)) {
      setPaymentStatus(null);
      return;
    }
    let active = true;
    setLoadingLive(true);
    void loadLiveOrderDetails(order.id).then((res) => {
      if (!active) return;
      if (res.ok && res.paymentStatus) {
        setPaymentStatus(res.paymentStatus);
      }
      setLoadingLive(false);
    });
    return () => {
      active = false;
    };
  }, [isUsingLiveCatalog, loadLiveOrderDetails, order?.id, order?.isLive]);

  if (!order) {
    return (
      <MobileShell>
        <div className="p-6 text-center">
          <p className="font-title text-title-md">Order not found</p>
          <button
            type="button"
            onClick={() => navigate('orders')}
            className="mt-4 rounded-full bg-light-secondary text-light-on-secondary px-5 py-2 font-label text-label-md"
          >
            Back to Orders
          </button>
        </div>
      </MobileShell>
    );
  }

  const isOnline = order.mode === 'online';
  const isPending = order.status === 'Pending';
  const isCancelled = order.status === 'Cancelled' || order.status === 'Refunded';
  const isLiveOrder = (isUsingLiveCatalog || Boolean(order.isLive)) && (isUuid(order.id) || Boolean(order.isLive));

  const handlePayNow = async () => {
    setActionBusy('pay');
    try {
      const res = await startLiveOrderPayment(order.id);
      if (!res.ok || !res.data) {
        showToast(res.error || 'Could not start payment for this order.');
        return;
      }
      setPaymentSession({ kind: 'live', order, payment: res.data });
    } finally {
      setActionBusy(null);
    }
  };

  const handleRefreshStatus = async () => {
    setActionBusy('status');
    try {
      const res = await checkLivePaymentStatus(order.id);
      if (!res.ok || !res.data) {
        showToast(res.error || 'Could not check payment status.');
        return;
      }
      setPaymentStatus(res.data);
      showToast(`Order status: ${res.data.order.status}`);
    } finally {
      setActionBusy(null);
    }
  };

  const handleCancelOrder = async () => {
    setActionBusy('cancel');
    try {
      const res = await cancelLiveOrder(order.id, 'Cancelled from Order Details');
      if (!res.ok) {
        showToast(res.error || 'Could not cancel order.');
      }
    } finally {
      setActionBusy(null);
    }
  };

  const handleDownloadInvoice = () => {
    const lines = [
      'PAYMALL TAX INVOICE',
      `Order ID: ${order.id}`,
      `Order Code / PIN: ${order.orderCode}`,
      order.transactionId ? `Transaction Ref: ${order.transactionId}` : '',
      `Store: ${order.martName}`,
      `Status: ${order.status}`,
      `Date: ${order.dateDisplay} ${order.timeDisplay}`,
      `Fulfillment: ${order.fulfillment}`,
      order.deliveryAddress ? `Delivery Address: ${order.deliveryAddress}` : '',
      '----------------------------------------',
      ...order.items.map(
        (i) => `${i.quantity}x ${i.name} (${i.weight}) - ₹${(i.unitPrice * i.quantity).toFixed(2)}`
      ),
      '----------------------------------------',
      `Total (${order.paymentMethod}): ₹${order.totalPaid.toFixed(2)}`,
      `Total Savings: ₹${order.totalSavings.toFixed(2)}`,
    ]
      .filter(Boolean)
      .join('\n');

    const blob = new Blob([lines], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${order.id}-invoice.txt`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast(`Downloaded invoice for ${order.id}`);
  };

  return (
    <MobileShell>
      <header
        className={`px-4 pt-4 pb-4 border-b border-light-outline-variant flex items-center justify-between gap-3 ${
          isOnline ? 'bg-info-container' : 'bg-light-primary'
        }`}
      >
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => navigate('orders')}
            aria-label="Back to Orders"
            className="w-9 h-9 rounded-full bg-light-surface-container-lowest border border-light-outline-variant flex items-center justify-center text-light-secondary"
          >
            <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
              arrow_back
            </span>
          </button>
          <h1
            className={`font-headline text-headline-md ${
              isOnline ? 'text-on-info-container' : 'text-light-on-primary'
            }`}
          >
            Order Details
          </h1>
        </div>

        {isLiveOrder ? (
          <button
            type="button"
            onClick={() => void handleRefreshStatus()}
            disabled={actionBusy !== null || loadingLive}
            aria-label="Refresh order status"
            className="w-9 h-9 rounded-full bg-light-surface-container-lowest border border-light-outline-variant flex items-center justify-center text-light-secondary disabled:opacity-60"
          >
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
              refresh
            </span>
          </button>
        ) : null}
      </header>

      <main className="px-4 pt-4 flex flex-col gap-4">
        {/* Tax Invoice Hero Card */}
        <section className="rounded-lg bg-light-surface-container-lowest border border-light-outline-variant p-4 shadow-sm flex items-center justify-between gap-3">
          <div className="flex flex-col gap-1.5">
            <span className="font-display text-headline-md text-light-secondary font-bold">
              PayMall
            </span>
            <span className="font-label text-label-sm text-light-on-surface-variant tracking-wider uppercase">
              {isOnline ? 'ONLINE ORDER INVOICE' : 'TAX INVOICE'}
            </span>
            <span
              className={`mt-1 w-fit rounded-full px-3 py-1 font-label text-label-sm font-semibold ${
                isOnline
                  ? 'bg-info-container text-on-info-container'
                  : 'bg-light-primary text-light-on-primary'
              }`}
            >
              {order.fulfillment === 'delivery'
                ? 'Home Delivery'
                : order.fulfillment === 'takeaway'
                  ? 'Takeaway Pickup'
                  : 'In-store Purchase'}
            </span>
          </div>
          <CachedImage
            src={IMG.invoiceArt}
            alt="Invoice and grocery bag"
            className="w-28 h-20 rounded-md object-cover"
          />
        </section>

        {/* Order Metadata & Items */}
        <section className="rounded-lg bg-light-surface-container-lowest border border-light-outline-variant p-4 shadow-sm flex flex-col gap-3">
          <div className="flex flex-col gap-1 text-body-md border-b border-light-surface-container pb-3">
            <div>
              <span className="font-semibold text-light-secondary">Store:</span>{' '}
              <span className="text-light-on-surface-variant">{order.martName}</span>
            </div>
            <div>
              <span className="font-semibold text-light-secondary">Order ID:</span>{' '}
              <span className="font-mono text-mono-md text-light-on-surface-variant break-all">
                {order.id}
              </span>
            </div>
            <div>
              <span className="font-semibold text-light-secondary">
                {isOnline ? 'Pickup / Delivery PIN:' : 'Order Number:'}
              </span>{' '}
              <span className="font-mono text-mono-md text-light-secondary font-bold">
                #{order.orderCode}
              </span>
            </div>
            <div>
              <span className="font-semibold text-light-secondary">Date:</span>{' '}
              <span className="text-light-on-surface-variant">
                {order.dateDisplay} • {order.timeDisplay}
              </span>
            </div>
            {order.transactionId ? (
              <div>
                <span className="font-semibold text-light-secondary">Transaction Ref:</span>{' '}
                <span className="font-mono text-mono-md text-success font-bold break-all">
                  {order.transactionId}
                </span>
              </div>
            ) : null}
            {order.deliveryAddress ? (
              <div>
                <span className="font-semibold text-light-secondary">Deliver To:</span>{' '}
                <span className="text-light-on-surface-variant">{order.deliveryAddress}</span>
              </div>
            ) : null}
            {order.cancelReason ? (
              <div>
                <span className="font-semibold text-light-error">Cancellation Reason:</span>{' '}
                <span className="text-light-on-surface-variant">{order.cancelReason}</span>
              </div>
            ) : null}
          </div>

          <h2 className="font-label text-label-md text-light-on-surface-variant uppercase tracking-wider">
            Items ({order.items.length})
          </h2>

          {loadingLive && order.items.length === 0 ? (
            <p className="font-body text-body-sm text-light-on-surface-variant py-2">
              Loading order items...
            </p>
          ) : order.items.length === 0 ? (
            <p className="font-body text-body-sm text-light-on-surface-variant py-2">
              No line items recorded for this order.
            </p>
          ) : (
            <div className="flex flex-col gap-2">
              {order.items.map((item) => (
                <div
                  key={`${item.productId}-${item.weight}-${item.name}`}
                  className="rounded-md bg-light-surface-container-low p-3 flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <CachedImage
                      src={item.image}
                      alt={item.name}
                      className="w-12 h-12 rounded-md object-cover bg-light-surface-container-lowest border border-light-outline-variant shrink-0"
                    />
                    <div className="min-w-0">
                      <div className="font-title text-title-md text-light-secondary font-semibold truncate">
                        {item.quantity} x {item.name}
                      </div>
                      <div className="font-body text-body-sm text-light-on-surface-variant tabular-nums">
                        {item.weight} • ₹{item.unitPrice.toFixed(2)} each
                      </div>
                    </div>
                  </div>
                  <div className="text-right tabular-nums shrink-0">
                    <div className="font-title text-title-md text-light-secondary font-bold">
                      ₹{(item.unitPrice * item.quantity).toFixed(2)}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Order Status Block */}
          <div className="pt-3 flex flex-col items-center text-center gap-2.5">
            <span
              className={`w-12 h-12 rounded-md flex items-center justify-center ${
                isCancelled
                  ? 'bg-light-error-container text-light-on-error-container'
                  : isPending
                    ? 'bg-discount-gold text-on-discount-gold'
                    : isOnline
                      ? 'bg-info-container text-on-info-container'
                      : 'bg-success-container text-on-success-container'
              }`}
            >
              <span className="material-symbols-outlined text-[28px]" aria-hidden="true">
                {isCancelled
                  ? 'cancel'
                  : isPending
                    ? 'hourglass_top'
                    : order.fulfillment === 'delivery'
                      ? 'local_shipping'
                      : 'check_circle'}
              </span>
            </span>
            <div>
              <h3 className="font-headline text-headline-md text-light-secondary">
                {order.status === 'Pending'
                  ? 'Awaiting Payment'
                  : order.status === 'Cancelled'
                    ? 'Order Cancelled'
                    : order.status === 'Refunded'
                      ? 'Order Refunded'
                      : order.status === 'Delivering'
                        ? 'Order On The Way'
                        : order.status === 'Picked Up'
                          ? 'Picked Up Successfully'
                          : 'Order Verified'}
              </h3>
              <p className="font-body text-body-sm text-light-on-surface-variant">
                {isPending
                  ? 'Complete payment before stock hold expires'
                  : isCancelled
                    ? 'Reserved stock has been returned to the store'
                    : order.fulfillment === 'delivery'
                      ? 'Express delivery partner assigned'
                      : 'Digital receipt confirmed'}
              </p>
            </div>

            <div className="w-full rounded-md bg-light-surface-container-low px-3 py-2 flex items-center justify-between text-body-sm tabular-nums">
              <span className="inline-flex items-center gap-1 text-light-secondary font-medium">
                <span className="material-symbols-outlined text-[16px] text-success" aria-hidden="true">
                  payments
                </span>
                {isPending ? 'Due' : 'Paid'} ₹{order.totalPaid.toFixed(2)}
              </span>
              <span className="inline-flex items-center gap-1 text-light-secondary font-medium">
                <span className="material-symbols-outlined text-[16px] text-success" aria-hidden="true">
                  account_balance_wallet
                </span>
                {order.paymentMethod}
              </span>
              <span className="inline-flex items-center gap-1 text-success font-semibold">
                <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                  savings
                </span>
                Saved ₹{order.totalSavings}
              </span>
            </div>
          </div>

          {/* Payment Attempts Timeline (Live Orders) */}
          {paymentStatus && paymentStatus.payments.length > 0 ? (
            <div className="pt-2 border-t border-light-surface-container flex flex-col gap-1.5">
              <h4 className="font-label text-label-sm text-light-on-surface-variant uppercase tracking-wider">
                Payment Attempts
              </h4>
              {paymentStatus.payments.map((txn) => (
                <div
                  key={txn.transaction_id}
                  className="rounded-md bg-light-surface-container-low px-3 py-2 flex items-center justify-between text-body-sm"
                >
                  <div className="min-w-0">
                    <div className="font-mono text-[11px] text-light-secondary truncate">
                      {txn.gateway.toUpperCase()}
                      {txn.method ? ` • ${txn.method.toUpperCase()}` : ''} •{' '}
                      {txn.transaction_id.slice(0, 8)}
                    </div>
                    <div className="font-body text-[11px] text-light-on-surface-variant">
                      {new Date(txn.created_at).toLocaleString()}
                    </div>
                  </div>
                  <span
                    className={`rounded-full px-2.5 py-0.5 font-label text-[11px] font-bold uppercase shrink-0 ${
                      txn.status === 'succeeded' || txn.status === 'paid'
                        ? 'bg-success-container text-on-success-container'
                        : txn.status === 'failed'
                          ? 'bg-light-error-container text-light-on-error-container'
                          : 'bg-discount-gold text-on-discount-gold'
                    }`}
                  >
                    {txn.status}
                  </span>
                </div>
              ))}
            </div>
          ) : null}

          {/* Actions */}
          <div className="flex flex-col gap-2.5 pt-2">
            {isLiveOrder && isPending ? (
              <>
                <button
                  type="button"
                  disabled={actionBusy !== null}
                  onClick={() => void handlePayNow()}
                  className="w-full rounded-md bg-light-primary text-light-on-primary border border-success/25 py-3.5 px-4 font-label text-label-lg font-bold flex items-center justify-center gap-2 shadow-sm disabled:opacity-60"
                >
                  <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                    payments
                  </span>
                  <span>
                    {actionBusy === 'pay'
                      ? 'Starting Payment...'
                      : `Pay Now • ₹${order.totalPaid.toFixed(2)}`}
                  </span>
                </button>
                <button
                  type="button"
                  disabled={actionBusy !== null}
                  onClick={() => void handleCancelOrder()}
                  className="w-full rounded-md bg-light-error-container text-light-on-error-container py-3 px-4 font-label text-label-md font-bold flex items-center justify-center gap-2 disabled:opacity-60"
                >
                  <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                    cancel
                  </span>
                  <span>{actionBusy === 'cancel' ? 'Cancelling...' : 'Cancel Unpaid Order'}</span>
                </button>
              </>
            ) : null}

            <button
              type="button"
              onClick={handleDownloadInvoice}
              className="w-full rounded-md bg-light-secondary text-light-on-secondary py-3.5 px-4 font-label text-label-lg flex items-center justify-center gap-2 shadow-sm"
            >
              <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                download
              </span>
              <span>Download Invoice</span>
            </button>
            <button
              type="button"
              onClick={() => navigate('home')}
              className="w-full rounded-md bg-light-surface-container-lowest border border-light-outline-variant text-light-secondary py-3 px-4 font-label text-label-lg flex items-center justify-center gap-2"
            >
              <span className="material-symbols-outlined text-[18px] text-light-on-surface-variant" aria-hidden="true">
                storefront
              </span>
              <span>Shop More Groceries</span>
            </button>
          </div>
        </section>
      </main>

      <PaymentModal
        session={paymentSession}
        onUpdateSession={setPaymentSession}
        onPaidSuccess={(orderId) => {
          setPaymentSession(null);
          void loadLiveOrderDetails(orderId).then((res) => {
            if (res.ok && res.paymentStatus) setPaymentStatus(res.paymentStatus);
          });
        }}
        onPayLater={(orderId) => {
          setPaymentSession(null);
          void loadLiveOrderDetails(orderId).then((res) => {
            if (res.ok && res.paymentStatus) setPaymentStatus(res.paymentStatus);
          });
        }}
      />
    </MobileShell>
  );
};

import React, { useState } from 'react';
import { MobileShell } from '../components/layout/MobileShell';
import { CachedImage } from '../components/templates/CachedImage';
import { DiscountBadge } from '../components/templates/DiscountBadge';
import { PaymentModal, PaymentModalSession } from '../components/templates/PaymentModal';
import { usePayMall } from '../context/PayMallContext';
import { IMG } from '../data/seedData';

export const CartPage: React.FC = () => {
  const {
    mode,
    fulfillment,
    setFulfillment,
    database,
    selectedMartId,
    navigate,
    goBack,
    cart,
    updateCartQuantity,
    clearCart,
    appliedCoupon,
    applyCouponCode,
    billSummary,
    placeOrder,
    updateProfile,
    showToast,
    isUsingLiveCatalog,
  } = usePayMall();

  const [couponInput, setCouponInput] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<'UPI' | 'Card' | 'PayMall Wallet'>('UPI');
  const [showAddressPicker, setShowAddressPicker] = useState(false);
  const [isCheckingOut, setIsCheckingOut] = useState(false);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [paymentSession, setPaymentSession] = useState<PaymentModalSession | null>(null);

  const isOnlineTheme = mode === 'online';
  const activeMart =
    database.marts.find((m) => m.id === (cart[0]?.martId ?? selectedMartId)) ??
    database.marts.find((m) => m.mode === mode) ??
    database.marts[0];

  const defaultAddr =
    database.profile.addresses.find((a) => a.isDefault) ?? database.profile.addresses[0];

  const handleApplyCoupon = (e: React.FormEvent) => {
    e.preventDefault();
    if (!couponInput.trim()) return;
    const res = applyCouponCode(couponInput);
    if (!res.ok) {
      showToast(res.message);
    } else {
      setCouponInput('');
    }
  };

  const selectDefaultAddress = (addrId: string) => {
    updateProfile({
      ...database.profile,
      addresses: database.profile.addresses.map((a) => ({
        ...a,
        isDefault: a.id === addrId,
      })),
    });
    setShowAddressPicker(false);
  };

  const handleCheckoutClick = async () => {
    if (isCheckingOut || cart.length === 0) return;
    setCheckoutError(null);

    if (!isUsingLiveCatalog) {
      setPaymentSession({
        kind: 'sandbox',
        amount: billSummary.toPay,
        martName: activeMart?.name ?? 'Fresh Mart',
        paymentMethod,
        itemCount: billSummary.itemCount,
        unitCount: billSummary.unitCount,
      });
      return;
    }

    setIsCheckingOut(true);
    try {
      const res = await placeOrder(paymentMethod);
      if (!res.ok) {
        setCheckoutError(res.error || 'Checkout could not be completed.');
        return;
      }
      if (res.liveSession) {
        setPaymentSession({
          kind: 'live',
          order: res.liveSession.order,
          payment: res.liveSession.payment,
        });
      }
    } catch (err: unknown) {
      setCheckoutError(err instanceof Error ? err.message : 'Checkout could not be completed.');
    } finally {
      setIsCheckingOut(false);
    }
  };

  const handleConfirmSandboxPayment = async (transactionId: string) => {
    const res = await placeOrder(paymentMethod, { transactionId });
    setPaymentSession(null);
    if (!res.ok) {
      setCheckoutError(res.error || 'Checkout could not be completed.');
    }
  };

  if (cart.length === 0 && !paymentSession) {
    return (
      <MobileShell>
        <header className="px-4 pt-4 pb-3 flex items-center justify-between">
          <button
            type="button"
            onClick={goBack}
            aria-label="Back"
            className="w-10 h-10 rounded-full bg-light-surface-container-lowest border border-light-outline-variant flex items-center justify-center text-light-secondary shadow-sm"
          >
            <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
              arrow_back
            </span>
          </button>
          <div className="text-center">
            <h1 className="font-headline text-headline-md text-light-secondary">
              {isOnlineTheme ? 'My Cart (Online)' : 'My Cart (In-Store)'}
            </h1>
            <p
              className={`font-body text-body-sm font-medium ${
                isOnlineTheme ? 'text-on-info-container' : 'text-success'
              }`}
            >
              {isOnlineTheme ? 'Express delivery or takeaway' : 'Self-Checkout'}
            </p>
          </div>
          <span className="w-10" aria-hidden="true" />
        </header>

        <main className="px-4 flex-1 flex flex-col items-center justify-center text-center py-10 gap-4">
          <CachedImage
            src={IMG.emptyCart}
            alt="Empty shopping cart"
            className="w-44 h-44 rounded-2xl object-cover shadow-sm border border-light-outline-variant"
          />
          <div>
            <h2 className="font-headline text-headline-md text-light-secondary">
              Your cart is empty
            </h2>
            <p className="font-body text-body-md text-light-on-surface-variant mt-1 max-w-xs">
              {isOnlineTheme
                ? 'Browse online marts or grab flash deals for 20-minute delivery.'
                : 'Pick a mart and scan shelf barcodes to add products to your in-store cart.'}
            </p>
          </div>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => navigate('mart', { martId: activeMart?.id })}
              className={`rounded-full px-6 py-3 font-label text-label-lg font-bold shadow-sm ${
                isOnlineTheme
                  ? 'bg-on-info-container text-on-info'
                  : 'bg-light-secondary text-light-on-secondary'
              }`}
            >
              Browse {activeMart?.name ?? 'Mart'}
            </button>
            {!isOnlineTheme ? (
              <button
                type="button"
                onClick={() => navigate('scan')}
                className="rounded-full bg-light-primary text-light-on-primary px-5 py-3 font-label text-label-lg font-bold shadow-sm"
              >
                Scan Item
              </button>
            ) : null}
          </div>
        </main>
      </MobileShell>
    );
  }

  const stickyCheckoutBar = (
    <div className="flex items-center justify-between gap-3">
      <div className="tabular-nums">
        <div className="font-body text-body-sm text-light-on-surface-variant">
          Total ({billSummary.itemCount} {billSummary.itemCount === 1 ? 'item' : 'items'})
        </div>
        <div className="font-title text-title-lg text-light-secondary font-bold">
          ₹{billSummary.toPay.toFixed(2)}
        </div>
      </div>
      <button
        type="button"
        disabled={isCheckingOut}
        onClick={() => void handleCheckoutClick()}
        className={`rounded-full px-6 py-3 font-label text-label-lg font-bold inline-flex items-center gap-2 shadow-sm transition-colors disabled:opacity-60 ${
          isOnlineTheme
            ? 'bg-light-secondary text-light-on-secondary'
            : 'bg-light-primary text-light-on-primary border border-success/20 hover:bg-light-primary-container'
        }`}
      >
        <span>
          {isCheckingOut
            ? 'Starting Checkout...'
            : isOnlineTheme
              ? 'Place Order'
              : 'Pay & Checkout'}
        </span>
        <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
          arrow_forward
        </span>
      </button>
    </div>
  );

  return (
    <MobileShell stickyBar={stickyCheckoutBar}>
      <header className="px-4 pt-4 pb-3 flex items-center justify-between">
        <button
          type="button"
          onClick={goBack}
          aria-label={`Back to ${activeMart?.name ?? 'Mart'}`}
          className="w-10 h-10 rounded-full bg-light-surface-container-lowest border border-light-outline-variant flex items-center justify-center text-light-secondary shadow-sm"
        >
          <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
            arrow_back
          </span>
        </button>

        <div className="text-center">
          <h1 className="font-headline text-headline-md text-light-secondary">
            {isOnlineTheme ? 'My Cart (Online)' : 'My Cart (In-Store)'}
          </h1>
          <p
            className={`font-body text-body-sm font-medium ${
              isOnlineTheme ? 'text-on-info-container' : 'text-success'
            }`}
          >
            {activeMart?.name ?? 'Fresh Mart'} •{' '}
            {isOnlineTheme ? activeMart?.etaLabel ?? '20 min' : 'Self-Checkout'}
          </p>
        </div>

        <button
          type="button"
          onClick={clearCart}
          aria-label="Clear cart"
          className="w-10 h-10 rounded-full bg-light-surface-container-lowest border border-light-outline-variant flex items-center justify-center text-light-secondary shadow-sm"
        >
          <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
            delete_outline
          </span>
        </button>
      </header>

      <main className="px-4 flex flex-col gap-4">
        {checkoutError ? (
          <div
            role="alert"
            className="rounded-lg bg-light-error-container text-light-on-error-container px-3.5 py-2.5 text-body-sm"
          >
            {checkoutError}
          </div>
        ) : null}

        {isOnlineTheme ? (
          <>
            {/* Fulfillment Mode Toggle */}
            <section className="grid grid-cols-2 p-1 rounded-full bg-light-surface-container-lowest border border-light-outline-variant shadow-sm">
              <button
                type="button"
                onClick={() => setFulfillment('delivery')}
                className={`flex items-center justify-center gap-1.5 py-2 px-3 rounded-full ${
                  fulfillment === 'delivery'
                    ? 'bg-info-container text-on-info-container font-semibold'
                    : 'text-light-on-surface hover:bg-light-surface-container-low'
                }`}
              >
                <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                  local_shipping
                </span>
                <span className="font-label text-label-md">Home Delivery</span>
              </button>
              <button
                type="button"
                onClick={() => setFulfillment('takeaway')}
                className={`flex items-center justify-center gap-1.5 py-2 px-3 rounded-full ${
                  fulfillment === 'takeaway'
                    ? 'bg-info-container text-on-info-container font-semibold'
                    : 'text-light-on-surface hover:bg-light-surface-container-low'
                }`}
              >
                <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                  storefront
                </span>
                <span className="font-label text-label-md">Takeaway Pickup</span>
              </button>
            </section>

            {/* Delivery Address or Pickup Card */}
            <section className="rounded-lg bg-light-surface-container-lowest border border-light-outline-variant p-3.5 shadow-sm flex items-center justify-between gap-3">
              <div className="flex items-start gap-2.5 min-w-0">
                <span className="w-9 h-9 rounded-full bg-info-container text-on-info-container flex items-center justify-center shrink-0">
                  <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                    {fulfillment === 'takeaway' ? 'storefront' : 'location_on'}
                  </span>
                </span>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-title text-title-md text-light-secondary font-bold truncate">
                      {fulfillment === 'takeaway'
                        ? `Pickup at ${activeMart?.name}`
                        : `Deliver to ${defaultAddr?.label ?? 'Home'}`}
                    </span>
                    <span className="rounded-full bg-info-container text-on-info-container px-2 py-0.5 font-label text-[10px] shrink-0">
                      {fulfillment === 'takeaway' ? '15 mins' : activeMart?.etaLabel ?? '20 mins'}
                    </span>
                  </div>
                  <p className="font-body text-body-sm text-light-on-surface-variant truncate">
                    {fulfillment === 'takeaway'
                      ? activeMart?.locationLabel
                      : defaultAddr?.fullAddress}
                  </p>
                </div>
              </div>
              {fulfillment === 'delivery' ? (
                <button
                  type="button"
                  onClick={() => setShowAddressPicker(true)}
                  className="font-label text-label-md text-on-info-container shrink-0"
                >
                  Change
                </button>
              ) : null}
            </section>
          </>
        ) : (
          /* In-Store Banner */
          <section className="rounded-lg bg-light-surface-container-lowest border border-light-outline-variant p-3.5 shadow-sm flex items-center justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <span className="w-9 h-9 rounded-full bg-light-primary text-light-on-primary flex items-center justify-center shrink-0">
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                  storefront
                </span>
              </span>
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-title text-title-md text-light-secondary font-bold">
                    {activeMart?.name ?? 'Fresh Mart'}
                  </span>
                  <span className="rounded-full bg-success-container text-on-success-container px-2 py-0.5 font-label text-[10px] font-semibold">
                    In-Store
                  </span>
                </div>
                <p className="font-body text-body-sm text-light-on-surface-variant">
                  Scan items as you shop and skip the billing queue
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => navigate('scan')}
              className="font-label text-label-md text-success font-semibold shrink-0"
            >
              + Scan
            </button>
          </section>
        )}

        {/* Cart Items */}
        <section className="rounded-lg bg-light-surface-container-lowest border border-light-outline-variant p-3.5 shadow-sm flex flex-col gap-3">
          <div className="flex items-center justify-between pb-2 border-b border-light-surface-container">
            <h2 className="font-headline text-title-lg text-light-secondary">
              {isOnlineTheme
                ? `Items (${billSummary.itemCount})`
                : `Scanned Items (${billSummary.itemCount})`}
            </h2>
            <span
              className={`font-label text-label-sm font-semibold ${
                isOnlineTheme ? 'text-on-info-container' : 'text-success'
              }`}
            >
              {billSummary.unitCount} {billSummary.unitCount === 1 ? 'unit' : 'units'}
            </span>
          </div>

          {cart.map((item, idx) => (
            <div
              key={`${item.productId}-${item.weight}`}
              className={`flex items-center justify-between gap-3 ${
                idx < cart.length - 1 ? 'pb-3 border-b border-light-surface-container' : ''
              }`}
            >
              <div className="flex items-center gap-3 min-w-0">
                <CachedImage
                  src={item.image}
                  alt={item.name}
                  className="w-14 h-14 rounded-md object-cover border border-light-outline-variant shrink-0"
                />
                <div className="min-w-0">
                  <h3 className="font-title text-label-lg text-light-secondary font-semibold truncate">
                    {item.name}
                  </h3>
                  <p className="font-body text-body-sm text-light-on-surface-variant">
                    {item.weight} • {item.aisle}
                  </p>
                  <div className="flex items-baseline gap-1.5 tabular-nums mt-0.5">
                    <span className="font-title text-title-md text-light-secondary font-bold">
                      ₹{item.price * item.quantity}
                    </span>
                    {item.mrp > item.price ? (
                      <span className="font-body text-body-sm text-light-on-surface-variant line-through">
                        ₹{item.mrp * item.quantity}
                      </span>
                    ) : null}
                  </div>
                </div>
              </div>

              <div
                className={`inline-flex items-center gap-2 rounded-full px-2.5 py-1 border shrink-0 ${
                  isOnlineTheme
                    ? 'bg-info-container text-on-info-container border-on-info-container/20'
                    : 'bg-light-primary text-light-on-primary border-success/20'
                }`}
              >
                <button
                  type="button"
                  onClick={() => updateCartQuantity(item.productId, -1)}
                  aria-label={`Decrease quantity of ${item.name}`}
                  className="w-5 h-5 flex items-center justify-center font-bold"
                >
                  −
                </button>
                <span className="font-label text-label-md tabular-nums">{item.quantity}</span>
                {isOnlineTheme ? (
                  <button
                    type="button"
                    onClick={() => updateCartQuantity(item.productId, 1, 'browse')}
                    aria-label={`Increase quantity of ${item.name}`}
                    className="w-5 h-5 flex items-center justify-center font-bold"
                  >
                    +
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => navigate('scan', { martId: item.martId, productId: item.productId })}
                    aria-label={`Scan barcode to add another unit of ${item.name}`}
                    className="w-5 h-5 flex items-center justify-center"
                  >
                    <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                      qr_code_scanner
                    </span>
                  </button>
                )}
              </div>
            </div>
          ))}
        </section>

        {/* Coupon Section */}
        <section className="rounded-lg bg-light-surface-container-lowest border border-light-outline-variant p-3.5 shadow-sm flex flex-col gap-2.5">
          <div className="flex items-center justify-between">
            <span className="font-label text-label-lg text-light-secondary">Promo Coupon</span>
            {appliedCoupon ? (
              <button
                type="button"
                onClick={() => applyCouponCode(null)}
                className="font-label text-label-sm text-light-error"
              >
                Remove ({appliedCoupon.code})
              </button>
            ) : (
              <button
                type="button"
                onClick={() => navigate('offers')}
                className="font-label text-label-sm text-success"
              >
                View all offers
              </button>
            )}
          </div>

          <form onSubmit={handleApplyCoupon} className="flex items-center gap-2">
            <input
              type="text"
              value={couponInput}
              onChange={(e) => setCouponInput(e.target.value)}
              placeholder="Enter code (e.g. ONLINE20)"
              aria-label="Coupon code"
              className="flex-1 rounded-md border border-light-outline-variant px-3 py-2 font-mono text-body-sm uppercase"
            />
            <button
              type="submit"
              className="rounded-md bg-light-secondary text-light-on-secondary px-4 py-2 font-label text-label-md"
            >
              Apply
            </button>
          </form>
        </section>

        {/* Payment Method */}
        <section className="rounded-lg bg-light-surface-container-lowest border border-light-outline-variant p-3.5 shadow-sm flex flex-col gap-2">
          <span className="font-label text-label-lg text-light-secondary">Payment Method</span>
          <div className="grid grid-cols-3 gap-2">
            {(['UPI', 'Card', 'PayMall Wallet'] as const).map((method) => (
              <button
                key={method}
                type="button"
                onClick={() => setPaymentMethod(method)}
                className={`rounded-md py-2 px-2 border font-label text-label-sm transition-colors ${
                  paymentMethod === method
                    ? isOnlineTheme
                      ? 'bg-info-container text-on-info-container border-on-info-container font-bold'
                      : 'bg-light-primary text-light-on-primary border-success font-bold'
                    : 'bg-light-surface-container-low border-light-outline-variant text-light-on-surface'
                }`}
              >
                {method}
              </button>
            ))}
          </div>
        </section>

        {/* Savings & Bill Summary */}
        <section className="rounded-lg bg-light-surface-container-lowest border border-light-outline-variant p-4 shadow-sm flex flex-col gap-2.5">
          <div className="flex items-center justify-between">
            <h2 className="font-headline text-title-lg text-light-secondary">Bill Summary</h2>
            {billSummary.totalSavings > 0 ? (
              <DiscountBadge primary={`You save ₹${billSummary.totalSavings}`} />
            ) : null}
          </div>

          <div className="flex items-center justify-between text-body-md text-light-on-surface-variant tabular-nums">
            <span>Item Total ({billSummary.unitCount} units)</span>
            <span>₹{billSummary.itemTotal.toFixed(2)}</span>
          </div>

          {billSummary.couponDiscount > 0 ? (
            <div className="flex items-center justify-between text-body-md text-success tabular-nums">
              <span>Coupon ({appliedCoupon?.code})</span>
              <span>-₹{billSummary.couponDiscount.toFixed(2)}</span>
            </div>
          ) : null}

          <div className="flex items-center justify-between text-body-md text-light-on-surface-variant tabular-nums">
            <span>
              {isOnlineTheme
                ? fulfillment === 'takeaway'
                  ? 'Pickup Fee'
                  : 'Delivery Fee'
                : 'In-Store Express Fee'}
            </span>
            <span
              className={`font-semibold ${
                isOnlineTheme ? 'text-on-info-container' : 'text-success'
              }`}
            >
              {billSummary.deliveryFee === 0 ? 'FREE' : `₹${billSummary.deliveryFee.toFixed(2)}`}
            </span>
          </div>

          <div className="pt-2 border-t border-light-surface-container flex items-center justify-between tabular-nums">
            <span className="font-title text-title-md text-light-secondary font-bold">To Pay</span>
            <span className="font-title text-title-lg text-light-secondary font-bold">
              ₹{billSummary.toPay.toFixed(2)}
            </span>
          </div>
        </section>
      </main>

      {/* Address Picker Modal */}
      {showAddressPicker ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="address-picker-title"
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-4"
        >
          <div className="w-full max-w-sm rounded-xl bg-light-surface-container-lowest p-5 shadow-xl border border-light-outline-variant flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <h3 id="address-picker-title" className="font-headline text-title-lg text-light-secondary">
                Select Delivery Address
              </h3>
              <button
                type="button"
                onClick={() => setShowAddressPicker(false)}
                aria-label="Close address modal"
              >
                <span className="material-symbols-outlined text-[20px]">close</span>
              </button>
            </div>
            <div className="flex flex-col gap-2">
              {database.profile.addresses.map((addr) => (
                <button
                  key={addr.id}
                  type="button"
                  onClick={() => selectDefaultAddress(addr.id)}
                  className={`text-left rounded-lg border p-3 ${
                    addr.isDefault
                      ? 'bg-info-container border-on-info-container text-on-info-container'
                      : 'bg-light-surface-container-low border-light-outline-variant text-light-secondary'
                  }`}
                >
                  <div className="font-title text-title-md font-bold">{addr.label}</div>
                  <p className="font-body text-body-sm mt-0.5">{addr.fullAddress}</p>
                </button>
              ))}
            </div>
          </div>
        </div>
      ) : null}

      <PaymentModal
        session={paymentSession}
        onUpdateSession={setPaymentSession}
        onConfirmSandbox={handleConfirmSandboxPayment}
        onCancelSandbox={() => setPaymentSession(null)}
        onPaidSuccess={(orderId) => {
          setPaymentSession(null);
          navigate('order-details', { orderId });
        }}
        onPayLater={(orderId) => {
          setPaymentSession(null);
          navigate('order-details', { orderId });
        }}
      />
    </MobileShell>
  );
};

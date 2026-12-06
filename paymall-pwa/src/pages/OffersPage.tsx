import React, { useEffect, useMemo, useState } from 'react';
import { MobileShell } from '../components/layout/MobileShell';
import { CachedImage } from '../components/templates/CachedImage';
import { CouponCard } from '../components/templates/CouponCard';
import { DiscountBadge } from '../components/templates/DiscountBadge';
import { usePayMall } from '../context/PayMallContext';
import { IMG } from '../data/seedData';

const OFFER_CATEGORIES = [
  'All Offers',
  'Flash Sales',
  'Coupons',
  'Vouchers',
  'Partner Ads',
] as const;

export const OffersPage: React.FC = () => {
  const {
    database,
    navigate,
    goBack,
    appliedCoupon,
    applyCouponCode,
    claimedVouchers,
    claimVoucher,
    showToast,
  } = usePayMall();

  const [activeChip, setActiveChip] =
    useState<(typeof OFFER_CATEGORIES)[number]>('All Offers');
  const [countdownSec, setCountdownSec] = useState(45);
  const [notified, setNotified] = useState(false);

  useEffect(() => {
    const id = window.setInterval(() => {
      setCountdownSec((s) => (s > 1 ? s - 1 : 59));
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  const filteredCoupons = useMemo(() => {
    if (activeChip === 'All Offers') return database.offers;
    return database.offers.filter((o) => o.category === activeChip);
  }, [activeChip, database.offers]);

  const showFlashSale = activeChip === 'All Offers' || activeChip === 'Flash Sales';
  const showCoupons =
    activeChip === 'All Offers' ||
    activeChip === 'Coupons' ||
    activeChip === 'Flash Sales' ||
    activeChip === 'Vouchers';
  const showVouchers = activeChip === 'All Offers' || activeChip === 'Vouchers';
  const showPartnerAds = activeChip === 'All Offers' || activeChip === 'Partner Ads';

  const voucherClaimed = claimedVouchers.includes('voucher-egift-1000');

  return (
    <MobileShell>
      {/* Top Bar */}
      <header className="px-4 pt-4 pb-3 flex items-center justify-between">
        <button
          type="button"
          onClick={goBack}
          aria-label="Back to Home"
          className="w-10 h-10 rounded-full bg-light-surface-container-lowest border border-light-outline-variant flex items-center justify-center text-light-secondary shadow-sm"
        >
          <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
            arrow_back
          </span>
        </button>
        <div className="text-center">
          <h1 className="font-headline text-headline-md text-light-secondary">Offers &amp; Deals</h1>
          <p className="font-body text-body-sm text-on-info-container font-medium">
            Online &amp; Takeaway Exclusives
          </p>
        </div>
        <button
          type="button"
          onClick={() => navigate('cart')}
          aria-label="Go to Cart"
          className="w-10 h-10 rounded-full bg-light-surface-container-lowest border border-light-outline-variant flex items-center justify-center text-light-secondary shadow-sm"
        >
          <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
            confirmation_number
          </span>
        </button>
      </header>

      <main className="px-4 flex flex-col gap-4">
        {/* Category Filter Chips */}
        <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
          {OFFER_CATEGORIES.map((chip) => {
            const active = activeChip === chip;
            return (
              <button
                key={chip}
                type="button"
                onClick={() => setActiveChip(chip)}
                className={`shrink-0 rounded-full px-4 py-1.5 font-label text-label-md shadow-sm transition-colors ${
                  active
                    ? 'bg-on-info-container text-on-info font-semibold'
                    : 'bg-light-surface-container-lowest text-light-secondary border border-light-outline-variant'
                }`}
              >
                {chip}
              </button>
            );
          })}
        </div>

        {/* Upcoming Sale Countdown Banner */}
        <section
          style={{ background: 'linear-gradient(135deg, #0F172A 0%, #1E293B 100%)' }}
          className="rounded-xl p-3.5 text-on-info shadow-sm border border-light-outline-variant/30 flex items-center justify-between gap-3"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 rounded-lg bg-discount-gold text-on-discount-gold flex flex-col items-center justify-center shrink-0 shadow-sm tabular-nums">
              <span className="font-mono text-title-md font-bold leading-none">
                {String(countdownSec).padStart(2, '0')}
              </span>
              <span className="font-label text-[9px] font-bold uppercase tracking-wider mt-0.5">
                SEC
              </span>
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-discount-gold animate-pulse shrink-0" />
                <span className="font-label text-[10px] font-bold uppercase tracking-wider text-discount-gold">
                  Sale Starting Soon
                </span>
              </div>
              <h2 className="font-headline text-title-md text-on-info leading-snug truncate">
                50% OFF Lightning Drop
              </h2>
              <p className="font-body text-[11px] text-info-container truncate">
                Fresh fruits, dairy &amp; snacks
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              setNotified(true);
              showToast('Reminder set for Lightning Drop');
            }}
            className="shrink-0 rounded-full bg-discount-gold text-on-discount-gold px-3 py-1.5 font-label text-label-sm font-bold inline-flex items-center gap-1 shadow-sm hover:opacity-95"
          >
            <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
              {notified ? 'check' : 'notifications_active'}
            </span>
            <span>{notified ? 'Notified' : 'Notify'}</span>
          </button>
        </section>

        {/* Hero Flash Sale Banner */}
        {showFlashSale ? (
          <section className="relative rounded-xl overflow-hidden border border-light-outline-variant shadow-sm min-h-[168px] flex flex-col justify-end p-4">
            <CachedImage
              src={IMG.expressBannerOnline}
              alt="Instant online grocery discounts banner"
              className="absolute inset-0 w-full h-full object-cover"
            />
            <div
              style={{
                background:
                  'linear-gradient(90deg, rgba(12,74,110,0.92) 0%, rgba(12,74,110,0.72) 60%, rgba(12,74,110,0.2) 100%)',
              }}
              className="absolute inset-0"
            />
            <div className="relative z-10 flex flex-col items-start gap-2 max-w-[260px]">
              <DiscountBadge primary="FLASH SALE • 02:14:30" />
              <h2 className="font-display text-headline-md text-on-info leading-tight">
                Flat 35% OFF on Fresh Groceries
              </h2>
              <p className="font-body text-body-sm text-info-container">
                Free 20-min delivery on orders above ₹199
              </p>
              <button
                type="button"
                onClick={() => navigate('mart', { martId: 'mart-quickbasket' })}
                className="mt-0.5 inline-flex items-center gap-1 rounded-full bg-light-surface-container-lowest text-on-info-container px-4 py-1.5 font-label text-label-md font-bold shadow-sm hover:bg-light-surface-container-low"
              >
                <span>Shop QuickBasket</span>
                <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                  arrow_forward
                </span>
              </button>
            </div>
          </section>
        ) : null}

        {/* Coupons & Promo Codes */}
        {showCoupons ? (
          <section className="flex flex-col gap-2.5">
            <div className="flex items-center justify-between">
              <h2 className="font-headline text-title-lg text-light-secondary">
                Coupons &amp; Promo Codes
              </h2>
              <span className="font-label text-label-sm text-on-info-container font-semibold">
                Swipe for more →
              </span>
            </div>

            <div className="flex gap-3 overflow-x-auto pb-2 snap-x">
              {filteredCoupons.map((coupon) => (
                <CouponCard
                  key={coupon.id}
                  coupon={coupon}
                  isApplied={appliedCoupon?.code === coupon.code}
                  onApply={(c) => {
                    applyCouponCode(c.code);
                    navigate('cart');
                  }}
                />
              ))}
            </div>
          </section>
        ) : null}

        {/* Gift Vouchers & Cashback */}
        {showVouchers ? (
          <section className="flex flex-col gap-2.5">
            <h2 className="font-headline text-title-lg text-light-secondary">
              Gift Vouchers &amp; Cashback
            </h2>
            <div className="rounded-lg bg-light-surface-container-lowest border border-light-outline-variant p-3.5 shadow-sm flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <CachedImage
                  src={IMG.giftBox}
                  alt="PayMall gift voucher illustration"
                  className="w-14 h-14 rounded-md object-cover border border-light-outline-variant shrink-0"
                />
                <div className="min-w-0">
                  <DiscountBadge primary="Save ₹100" />
                  <h3 className="font-title text-title-md text-light-secondary font-bold mt-1">
                    PayMall E-Gift Voucher
                  </h3>
                  <p className="font-body text-body-sm text-light-on-surface-variant">
                    Buy ₹1,000 grocery voucher for ₹900
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => claimVoucher('voucher-egift-1000')}
                className={`shrink-0 rounded-full px-4 py-2 font-label text-label-md font-semibold ${
                  voucherClaimed
                    ? 'bg-light-primary text-light-on-primary'
                    : 'bg-light-secondary text-light-on-secondary'
                }`}
              >
                {voucherClaimed ? 'Claimed' : 'Claim'}
              </button>
            </div>
          </section>
        ) : null}

        {/* Sponsored & Partner Ads */}
        {showPartnerAds ? (
          <section className="flex flex-col gap-2.5">
            <div className="flex items-center justify-between">
              <h2 className="font-headline text-title-lg text-light-secondary">Sponsored Deals</h2>
              <span className="font-label text-label-sm text-light-on-surface-variant">
                Partner Ads
              </span>
            </div>

            <div className="grid grid-cols-2 gap-3">
              {database.products
                .filter((p) => p.id === 'prod-maggi' || p.id === 'prod-apples-qb')
                .map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => navigate('product', { martId: p.martId, productId: p.id })}
                    className="text-left flex flex-col rounded-lg bg-light-surface-container-lowest border border-light-outline-variant p-2.5 shadow-sm hover:border-light-secondary transition-colors"
                  >
                    <div className="relative rounded-md overflow-hidden h-24 w-full mb-2.5">
                      <CachedImage
                        src={p.image}
                        alt={p.name}
                        className="w-full h-full object-cover"
                      />
                      <span className="absolute top-1.5 left-1.5 rounded-sm bg-light-secondary/85 text-light-on-secondary px-1.5 py-0.5 font-label text-[9px] uppercase">
                        Ad
                      </span>
                    </div>
                    <h3 className="font-title text-label-lg text-light-secondary font-semibold leading-snug">
                      {p.name}
                    </h3>
                    <p className="font-body text-body-sm text-on-info-container font-semibold mt-0.5">
                      {p.storeOfferText || `₹${p.price} Flash Deal`}
                    </p>
                  </button>
                ))}
            </div>
          </section>
        ) : null}
      </main>
    </MobileShell>
  );
};

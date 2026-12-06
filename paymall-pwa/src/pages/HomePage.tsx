import React, { useEffect, useMemo, useRef, useState } from 'react';
import { MobileShell } from '../components/layout/MobileShell';
import { PWAInstallButton } from '../components/layout/PWAInstallButton';
import { BannerCard } from '../components/templates/BannerCard';
import { MartCard } from '../components/templates/MartCard';
import { PayMallAdBanner } from '../components/templates/PayMallAdBanner';
import { usePayMall } from '../context/PayMallContext';
import { filterMarts } from '../utils/commerce';

export const HomePage: React.FC = () => {
  const {
    mode,
    setMode,
    database,
    navigate,
    selectMart,
    updateProfile,
    appliedCoupon,
    applyCouponCode,
    showToast,
    billSummary,
    isUsingLiveCatalog,
    liveCatalogStatus,
    liveCatalogError,
    refreshLiveCatalog,
    canAccessAdmin,
  } = usePayMall();

  const [query, setQuery] = useState('');
  const [sortBy, setSortBy] = useState<'default' | 'rating' | 'discount'>('default');
  const [onlyOpen, setOnlyOpen] = useState(false);
  const [fastEtaOnly, setFastEtaOnly] = useState(false);
  const [hasDiscountOnly, setHasDiscountOnly] = useState(false);
  const [openMenu, setOpenMenu] = useState<'filter' | 'sort' | null>(null);
  const [showLocationModal, setShowLocationModal] = useState(false);

  const menuContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!openMenu) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (
        menuContainerRef.current &&
        !menuContainerRef.current.contains(event.target as Node)
      ) {
        setOpenMenu(null);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpenMenu(null);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [openMenu]);

  const isOnlineTheme = mode === 'online';

  const visibleMarts = useMemo(() => {
    let list = filterMarts(database.marts, mode, query, sortBy);
    if (onlyOpen) list = list.filter((m) => m.isOpen);
    if (hasDiscountOnly) list = list.filter((m) => Boolean(m.discountBadge?.trim()));
    if (fastEtaOnly) {
      list = list.filter((m) => {
        if (mode === 'online') {
          const mins = parseInt(m.etaLabel.replace(/\D/g, ''), 10) || 30;
          return mins <= 30;
        }
        const km = parseFloat((m.distanceKm || '2').replace(/[^\d.]/g, '')) || 2;
        return km <= 1.8;
      });
    }
    return list;
  }, [database.marts, fastEtaOnly, hasDiscountOnly, mode, onlyOpen, query, sortBy]);

  const activeBanner = useMemo(
    () =>
      database.banners.find((b) => b.mode === mode && b.placement === 'home') ??
      database.banners[0],
    [database.banners, mode]
  );

  const paymallAdBanner = useMemo(
    () =>
      database.banners.find((b) => b.placement === 'ad') ??
      database.banners.find((b) => b.id === 'banner-paymall-ad'),
    [database.banners]
  );

  const promoCode = paymallAdBanner?.promoCode || 'PAYMALL50';
  const isAdClaimed = appliedCoupon?.code === promoCode;

  const handleClaimPayMallAd = () => {
    if (isAdClaimed) {
      navigate('offers');
      return;
    }
    const res = applyCouponCode(promoCode);
    if (!res.ok) {
      navigate('offers');
    }
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (visibleMarts.length === 1) {
      selectMart(visibleMarts[0].id);
    }
  };

  const activeFilterCount =
    (onlyOpen ? 1 : 0) + (fastEtaOnly ? 1 : 0) + (hasDiscountOnly ? 1 : 0);

  const selectLocation = (label: string) => {
    updateProfile({
      ...database.profile,
      locationLabel: label,
    });
    setShowLocationModal(false);
    showToast(`Location set to ${label}`);
  };

  const stickyCartBar =
    billSummary.unitCount > 0 ? (
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span
            className={`w-8 h-8 rounded-full flex items-center justify-center ${
              isOnlineTheme
                ? 'bg-info-container text-on-info-container'
                : 'bg-light-primary text-light-on-primary'
            }`}
          >
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
              shopping_bag
            </span>
          </span>
          <div className="flex items-baseline gap-2 tabular-nums">
            <span className="font-body text-body-md text-light-on-surface">
              {billSummary.unitCount} {billSummary.unitCount === 1 ? 'item' : 'items'}
            </span>
            <span className="font-title text-title-md text-light-secondary font-bold">
              ₹{billSummary.itemTotal}
            </span>
          </div>
        </div>
        <button
          type="button"
          onClick={() => navigate('cart')}
          className="rounded-full bg-light-secondary text-light-on-secondary px-5 py-2 font-label text-label-md font-bold"
        >
          View Cart
        </button>
      </div>
    ) : null;

  const isLoadingLive = isUsingLiveCatalog && liveCatalogStatus === 'loading';

  return (
    <MobileShell stickyBar={stickyCartBar}>
      {/* Top Header */}
      <header className="px-4 pt-4 pb-3 flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <h1 className="font-display text-display-lg-mobile text-light-secondary tracking-tight">
            PayMall
          </h1>
          <div className="flex items-center gap-2">
            <PWAInstallButton variant="compact" />
            {canAccessAdmin ? (
              <button
                type="button"
                onClick={() => navigate('admin')}
                aria-label="Open Admin Panel"
                className="h-9 px-3 rounded-full bg-light-surface-container-lowest border border-light-outline-variant flex items-center gap-1 text-light-secondary font-label text-label-sm font-semibold shadow-sm hover:border-light-secondary"
              >
                <span className="material-symbols-outlined text-[17px]" aria-hidden="true">
                  admin_panel_settings
                </span>
                <span>Admin</span>
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => navigate('orders')}
              aria-label="Orders and updates"
              className="relative w-10 h-10 rounded-full bg-light-surface-container-lowest border border-light-outline-variant flex items-center justify-center text-light-secondary shadow-sm"
            >
              <span className="material-symbols-outlined text-[21px]" aria-hidden="true">
                notifications
              </span>
              <span className="absolute top-2 right-2.5 w-2 h-2 rounded-full bg-discount-gold ring-2 ring-light-surface-container-lowest" />
            </button>
            <button
              type="button"
              onClick={() => navigate('accounts')}
              aria-label="Account profile"
              className={`w-10 h-10 rounded-full flex items-center justify-center shadow-sm ${
                isOnlineTheme
                  ? 'bg-on-info-container text-on-info'
                  : 'bg-light-secondary text-light-on-secondary'
              }`}
            >
              <span className="material-symbols-outlined text-[21px]" aria-hidden="true">
                person
              </span>
            </button>
          </div>
        </div>

        {/* Location Selector */}
        <button
          type="button"
          onClick={() => setShowLocationModal(true)}
          className="inline-flex items-center gap-1.5 text-left w-fit"
          aria-label="Change delivery or store location"
        >
          <span
            className={`material-symbols-outlined text-[18px] ${
              isOnlineTheme ? 'text-on-info-container' : 'text-success'
            }`}
            aria-hidden="true"
          >
            location_on
          </span>
          <span className="font-body text-body-md text-light-on-surface font-medium">
            {database.profile.locationLabel}
          </span>
          <span
            className="material-symbols-outlined text-[18px] text-light-on-surface-variant"
            aria-hidden="true"
          >
            keyboard_arrow_down
          </span>
        </button>

        {/* Mode Segmented Toggle */}
        <div
          role="tablist"
          aria-label="Shopping mode"
          className="grid grid-cols-2 p-1 rounded-full bg-light-surface-container-lowest border border-light-outline-variant shadow-sm"
        >
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'instore'}
            onClick={() => setMode('instore')}
            className={`flex items-center justify-center gap-1.5 py-2.5 px-2 rounded-full transition-colors duration-state-change ${
              mode === 'instore'
                ? 'bg-light-primary text-light-on-primary font-semibold'
                : 'text-light-on-surface hover:bg-light-surface-container-low'
            }`}
          >
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
              shopping_bag
            </span>
            <span className="font-label text-[13px] whitespace-nowrap">In-store</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'online'}
            onClick={() => setMode('online')}
            className={`flex items-center justify-center gap-1.5 py-2.5 px-2 rounded-full transition-colors duration-state-change ${
              mode === 'online'
                ? 'bg-info-container text-on-info-container font-semibold'
                : 'text-light-on-surface hover:bg-light-surface-container-low'
            }`}
          >
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
              local_shipping
            </span>
            <span className="font-label text-[13px] whitespace-nowrap">Online / Takeaway</span>
          </button>
        </div>

        {/* Search or Barcode Input */}
        <form onSubmit={handleSearchSubmit} className="relative flex items-center">
          <span
            className="material-symbols-outlined text-[20px] text-light-on-surface-variant absolute left-4 pointer-events-none"
            aria-hidden="true"
          >
            search
          </span>
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={
              isOnlineTheme
                ? 'Search marts for delivery or takeaway...'
                : 'Search nearby marts by name or area...'
            }
            aria-label="Search marts"
            className="w-full rounded-full bg-light-surface-container-lowest border border-light-outline-variant pl-11 pr-12 py-3 text-body-md text-light-on-surface placeholder:text-light-on-surface-variant focus:border-light-secondary focus:outline-none shadow-sm"
          />
          <button
            type="button"
            onClick={() => navigate(isOnlineTheme ? 'offers' : 'scan')}
            aria-label={isOnlineTheme ? 'View offers' : 'Open barcode scanner'}
            className="absolute right-3 w-8 h-8 rounded-full flex items-center justify-center text-light-secondary hover:bg-light-surface-container-low"
          >
            <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
              {isOnlineTheme ? 'local_offer' : 'qr_code_scanner'}
            </span>
          </button>
        </form>

        {/* Filter & Sort Row */}
        <div ref={menuContainerRef} className="relative flex items-center justify-between gap-2 pt-0.5">
          <div className="flex items-center gap-2">
            <button
              type="button"
              aria-haspopup="menu"
              aria-expanded={openMenu === 'filter'}
              onClick={() => setOpenMenu((prev) => (prev === 'filter' ? null : 'filter'))}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full border shadow-sm transition-colors ${
                activeFilterCount > 0 || openMenu === 'filter'
                  ? isOnlineTheme
                    ? 'bg-on-info-container text-on-info border-on-info-container'
                    : 'bg-light-primary text-light-on-primary border-success/30'
                  : 'bg-light-surface-container-lowest border-light-outline-variant text-light-on-surface'
              }`}
            >
              <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                filter_alt
              </span>
              <span className="font-label text-label-md">
                {activeFilterCount > 0 ? `Filters (${activeFilterCount})` : 'Filters'}
              </span>
              <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                {openMenu === 'filter' ? 'expand_less' : 'expand_more'}
              </span>
            </button>

            <button
              type="button"
              aria-haspopup="menu"
              aria-expanded={openMenu === 'sort'}
              onClick={() => setOpenMenu((prev) => (prev === 'sort' ? null : 'sort'))}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full border shadow-sm transition-colors ${
                sortBy !== 'default' || openMenu === 'sort'
                  ? isOnlineTheme
                    ? 'bg-on-info-container text-on-info border-on-info-container'
                    : 'bg-light-primary text-light-on-primary border-success/30'
                  : 'bg-light-surface-container-lowest border-light-outline-variant text-light-on-surface'
              }`}
            >
              <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                sort
              </span>
              <span className="font-label text-label-md">
                {sortBy === 'rating'
                  ? 'Top Rated'
                  : sortBy === 'discount'
                    ? 'Best Offer'
                    : 'Sort'}
              </span>
              <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                {openMenu === 'sort' ? 'expand_less' : 'expand_more'}
              </span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => setFastEtaOnly((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full border shadow-sm transition-colors ${
              fastEtaOnly
                ? isOnlineTheme
                  ? 'bg-on-info-container text-on-info border-on-info-container'
                  : 'bg-light-primary text-light-on-primary border-success/30'
                : 'bg-light-surface-container-lowest border-light-outline-variant text-light-on-surface'
            }`}
          >
            <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
              {isOnlineTheme ? 'schedule' : 'tune'}
            </span>
            <span className="font-label text-label-md">
              {isOnlineTheme ? '30 min' : 'Under 1.8km'}
            </span>
          </button>

          {/* Filter Dropdown */}
          {openMenu === 'filter' ? (
            <div
              role="menu"
              aria-label="Mart filters"
              className="absolute left-0 top-full mt-2 z-30 w-64 rounded-xl bg-light-surface-container-lowest border border-light-outline-variant shadow-xl p-3 flex flex-col gap-1.5"
            >
              <div className="font-label text-label-sm text-light-on-surface-variant uppercase tracking-wide px-1">
                Filter Stores
              </div>

              <button
                type="button"
                role="menuitemcheckbox"
                aria-checked={onlyOpen}
                onClick={() => setOnlyOpen((v) => !v)}
                className="w-full rounded-lg px-2.5 py-2 flex items-center justify-between text-left hover:bg-light-surface-container-low"
              >
                <span className="font-body text-body-md text-light-secondary">Open Now</span>
                <span
                  className={`material-symbols-outlined text-[18px] ${
                    onlyOpen ? 'text-success' : 'text-light-on-surface-variant'
                  }`}
                  aria-hidden="true"
                >
                  {onlyOpen ? 'check_box' : 'check_box_outline_blank'}
                </span>
              </button>

              <button
                type="button"
                role="menuitemcheckbox"
                aria-checked={fastEtaOnly}
                onClick={() => setFastEtaOnly((v) => !v)}
                className="w-full rounded-lg px-2.5 py-2 flex items-center justify-between text-left hover:bg-light-surface-container-low"
              >
                <span className="font-body text-body-md text-light-secondary">
                  {isOnlineTheme ? 'Fast Delivery (≤ 30 min)' : 'Nearby (≤ 1.8 km)'}
                </span>
                <span
                  className={`material-symbols-outlined text-[18px] ${
                    fastEtaOnly ? 'text-success' : 'text-light-on-surface-variant'
                  }`}
                  aria-hidden="true"
                >
                  {fastEtaOnly ? 'check_box' : 'check_box_outline_blank'}
                </span>
              </button>

              <button
                type="button"
                role="menuitemcheckbox"
                aria-checked={hasDiscountOnly}
                onClick={() => setHasDiscountOnly((v) => !v)}
                className="w-full rounded-lg px-2.5 py-2 flex items-center justify-between text-left hover:bg-light-surface-container-low"
              >
                <span className="font-body text-body-md text-light-secondary">
                  Stores with Offers
                </span>
                <span
                  className={`material-symbols-outlined text-[18px] ${
                    hasDiscountOnly ? 'text-success' : 'text-light-on-surface-variant'
                  }`}
                  aria-hidden="true"
                >
                  {hasDiscountOnly ? 'check_box' : 'check_box_outline_blank'}
                </span>
              </button>

              <div className="flex items-center justify-between pt-1.5 mt-0.5 border-t border-light-outline-variant">
                <button
                  type="button"
                  onClick={() => {
                    setOnlyOpen(false);
                    setFastEtaOnly(false);
                    setHasDiscountOnly(false);
                  }}
                  className="px-2 py-1 font-label text-label-sm text-light-on-surface-variant hover:text-light-secondary"
                >
                  Clear all
                </button>
                <button
                  type="button"
                  onClick={() => setOpenMenu(null)}
                  className="rounded-full bg-light-secondary text-light-on-secondary px-3.5 py-1 font-label text-label-sm font-bold"
                >
                  Done
                </button>
              </div>
            </div>
          ) : null}

          {/* Sort Dropdown */}
          {openMenu === 'sort' ? (
            <div
              role="menu"
              aria-label="Sort marts"
              className="absolute left-20 top-full mt-2 z-30 w-56 rounded-xl bg-light-surface-container-lowest border border-light-outline-variant shadow-xl p-2 flex flex-col gap-1"
            >
              <div className="font-label text-label-sm text-light-on-surface-variant uppercase tracking-wide px-2 py-1">
                Sort Stores By
              </div>
              {(
                [
                  { id: 'default', label: 'Recommended' },
                  { id: 'rating', label: 'Top Rated' },
                  { id: 'discount', label: 'Best Offer' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  role="menuitemradio"
                  aria-checked={sortBy === opt.id}
                  onClick={() => {
                    setSortBy(opt.id);
                    setOpenMenu(null);
                  }}
                  className={`w-full rounded-lg px-2.5 py-2 flex items-center justify-between text-left ${
                    sortBy === opt.id
                      ? 'bg-light-primary text-light-on-primary font-semibold'
                      : 'text-light-secondary hover:bg-light-surface-container-low'
                  }`}
                >
                  <span className="font-body text-body-md">{opt.label}</span>
                  {sortBy === opt.id ? (
                    <span className="material-symbols-outlined text-[18px] text-success" aria-hidden="true">
                      check
                    </span>
                  ) : null}
                </button>
              ))}
            </div>
          ) : null}
        </div>
      </header>

      {/* Main Content */}
      <main className="px-4 flex flex-col gap-5 pb-4">
        {activeBanner ? (
          <BannerCard
            banner={activeBanner}
            onAction={() => {
              const fallbackMart = visibleMarts[0] ?? database.marts[0];
              if (fallbackMart) {
                selectMart(
                  activeBanner.targetMartId && !isUsingLiveCatalog
                    ? activeBanner.targetMartId
                    : fallbackMart.id
                );
              }
            }}
          />
        ) : null}

        {/* Live Catalog Sync Error Banner */}
        {isUsingLiveCatalog && liveCatalogStatus === 'error' && liveCatalogError ? (
          <div
            role="alert"
            className="rounded-xl bg-light-error-container text-light-on-error-container px-4 py-3 flex items-center justify-between gap-3"
          >
            <div className="flex items-center gap-2 min-w-0">
              <span className="material-symbols-outlined text-[18px] shrink-0" aria-hidden="true">
                cloud_off
              </span>
              <p className="font-body text-body-sm truncate">{liveCatalogError}</p>
            </div>
            <button
              type="button"
              onClick={() => void refreshLiveCatalog()}
              className="shrink-0 rounded-full bg-light-secondary text-light-on-secondary px-3 py-1 font-label text-label-sm font-bold"
            >
              Retry
            </button>
          </div>
        ) : null}

        {/* Marts Grid */}
        <section aria-labelledby="marts-grid-heading" className="flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <h2 id="marts-grid-heading" className="font-headline text-headline-md text-light-secondary">
              {isOnlineTheme ? 'Online & Takeaway Marts' : 'Nearby Marts'}
            </h2>
            <div className="flex items-center gap-2">
              {isUsingLiveCatalog ? (
                <button
                  type="button"
                  onClick={() => void refreshLiveCatalog()}
                  aria-label="Refresh live stores and products"
                  className="w-7 h-7 rounded-full bg-light-surface-container-lowest border border-light-outline-variant flex items-center justify-center text-light-secondary hover:border-light-secondary"
                >
                  <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                    refresh
                  </span>
                </button>
              ) : null}
              <span
                className={`font-label text-label-md ${
                  isOnlineTheme ? 'text-on-info-container' : 'text-success'
                }`}
              >
                {isLoadingLive
                  ? 'Loading...'
                  : `${visibleMarts.length} ${visibleMarts.length === 1 ? 'store' : 'stores'} open`}
              </span>
            </div>
          </div>

          {isLoadingLive && visibleMarts.length === 0 ? (
            <div className="grid grid-cols-2 gap-3" aria-label="Loading stores">
              {[0, 1].map((idx) => (
                <div
                  key={idx}
                  className="rounded-lg bg-light-surface-container-lowest border border-light-outline-variant p-2.5 animate-pulse flex flex-col gap-2"
                >
                  <div className="h-24 rounded-md bg-light-surface-container" />
                  <div className="h-4 w-3/4 rounded bg-light-surface-container" />
                  <div className="h-3 w-1/2 rounded bg-light-surface-container" />
                </div>
              ))}
            </div>
          ) : visibleMarts.length === 0 ? (
            <div className="rounded-lg bg-light-surface-container-lowest border border-light-outline-variant p-6 text-center">
              <p className="font-title text-title-md text-light-secondary">
                {isUsingLiveCatalog && !query
                  ? 'No open stores found right now'
                  : 'No marts match your filter'}
              </p>
              {query || onlyOpen || fastEtaOnly || hasDiscountOnly || sortBy !== 'default' ? (
                <button
                  type="button"
                  onClick={() => {
                    setQuery('');
                    setOnlyOpen(false);
                    setFastEtaOnly(false);
                    setHasDiscountOnly(false);
                    setSortBy('default');
                  }}
                  className="mt-3 rounded-full bg-light-secondary text-light-on-secondary px-4 py-1.5 font-label text-label-md"
                >
                  Reset filters
                </button>
              ) : isUsingLiveCatalog ? (
                <button
                  type="button"
                  onClick={() => void refreshLiveCatalog()}
                  className="mt-3 rounded-full bg-light-secondary text-light-on-secondary px-4 py-1.5 font-label text-label-md"
                >
                  Refresh Stores
                </button>
              ) : null}
            </div>
          ) : (
            <div className="flex flex-col gap-4">
              <div className="grid grid-cols-2 gap-3 items-stretch">
                {visibleMarts.slice(0, 2).map((mart) => (
                  <MartCard
                    key={mart.id}
                    mart={mart}
                    activeMode={mode}
                    onSelect={(selected) => selectMart(selected.id)}
                  />
                ))}
              </div>

              <PayMallAdBanner
                banner={paymallAdBanner}
                claimed={isAdClaimed}
                onClaim={handleClaimPayMallAd}
              />

              {visibleMarts.length > 2 ? (
                <div className="grid grid-cols-2 gap-3 items-stretch">
                  {visibleMarts.slice(2).map((mart) => (
                    <MartCard
                      key={mart.id}
                      mart={mart}
                      activeMode={mode}
                      onSelect={(selected) => selectMart(selected.id)}
                    />
                  ))}
                </div>
              ) : null}
            </div>
          )}
        </section>
      </main>

      {/* Location Selector Modal */}
      {showLocationModal ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="location-modal-title"
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-4"
        >
          <div className="w-full max-w-sm rounded-xl bg-light-surface-container-lowest border border-light-outline-variant p-5 shadow-xl flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <h3 id="location-modal-title" className="font-headline text-title-lg text-light-secondary">
                Choose Location
              </h3>
              <button
                type="button"
                onClick={() => setShowLocationModal(false)}
                aria-label="Close location modal"
                className="w-8 h-8 rounded-full hover:bg-light-surface-container-low flex items-center justify-center"
              >
                <span className="material-symbols-outlined text-[20px]">close</span>
              </button>
            </div>

            <div className="flex flex-col gap-2">
              {[
                'Green Glen Layout, Bangalore',
                'HSR Layout Sector 2, Bangalore',
                'Bellandur EcoSpace, Bangalore',
                'Indiranagar 100ft Rd, Bangalore',
              ].map((loc) => (
                <button
                  key={loc}
                  type="button"
                  onClick={() => selectLocation(loc)}
                  className={`text-left rounded-lg border p-3 flex items-center justify-between ${
                    database.profile.locationLabel === loc
                      ? 'bg-light-primary border-success/40 text-light-on-primary'
                      : 'bg-light-surface-container-low border-light-outline-variant text-light-secondary'
                  }`}
                >
                  <span className="font-body text-body-md font-medium">{loc}</span>
                  {database.profile.locationLabel === loc ? (
                    <span className="material-symbols-outlined text-[18px] text-success">
                      check_circle
                    </span>
                  ) : null}
                </button>
              ))}
            </div>
          </div>
        </div>
      ) : null}
    </MobileShell>
  );
};

import React, { useMemo, useState } from 'react';
import { MobileShell } from '../components/layout/MobileShell';
import { CachedImage } from '../components/templates/CachedImage';
import { DiscountBadge } from '../components/templates/DiscountBadge';
import { usePayMall } from '../context/PayMallContext';
import { calculateDiscountPercent, findProductByBarcode } from '../utils/commerce';
import { isUuid } from '../lib/checkoutApi';

export const ProductPage: React.FC = () => {
  const {
    mode,
    database,
    selectedMartId,
    selectedProductId,
    goBack,
    navigate,
    addToCart,
    favorites,
    toggleFavorite,
    isOnline,
    isUsingLiveCatalog,
    searchLiveStoreProducts,
    showToast,
  } = usePayMall();

  const product = useMemo(() => {
    const exactInMart = database.products.find(
      (p) => p.id === selectedProductId && p.martId === selectedMartId
    );
    if (exactInMart) return exactInMart;

    const found =
      database.products.find((p) => p.id === selectedProductId) ?? database.products[0];
    if (!found) return undefined;

    if (
      !isUsingLiveCatalog &&
      selectedMartId &&
      found.martId !== selectedMartId &&
      !database.products.some((p) => p.martId === selectedMartId)
    ) {
      return { ...found, martId: selectedMartId };
    }
    return found;
  }, [database.products, isUsingLiveCatalog, selectedMartId, selectedProductId]);

  const [selectedPackIdx, setSelectedPackIdx] = useState(0);
  const [detailsExpanded, setDetailsExpanded] = useState(true);
  const [showBarcodeModal, setShowBarcodeModal] = useState(false);
  const [manualCode, setManualCode] = useState('');

  if (!product) {
    return (
      <MobileShell>
        <div className="p-6 text-center">
          <p className="font-title text-title-md">Product not found</p>
          <button
            type="button"
            onClick={() => navigate('home')}
            className="mt-4 rounded-full bg-light-secondary text-light-on-secondary px-5 py-2 font-label text-label-md"
          >
            Back to Home
          </button>
        </div>
      </MobileShell>
    );
  }

  const isOnlineTheme = mode === 'online';
  const activePack = product.packOptions?.[selectedPackIdx];
  const displayPrice = activePack?.price ?? product.price;
  const displayMrp = activePack?.mrp ?? product.mrp;
  const displayWeight = activePack?.label ?? product.weight;
  const displayUnit = activePack?.unitPriceLabel ?? product.unitPriceLabel;
  const discountPct = calculateDiscountPercent(displayPrice, displayMrp);
  const savings = Math.max(0, displayMrp - displayPrice);
  const isFav = favorites.includes(product.id);

  const handleOnlineAdd = (navigateToCartAfter = false) => {
    const outcome = addToCart(
      product,
      {
        label: displayWeight,
        price: displayPrice,
        mrp: displayMrp,
      },
      { source: 'browse', navigateToCartAfter }
    );
    if (navigateToCartAfter && outcome === 'added') {
      navigate('cart');
    }
  };

  const handleManualBarcodeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = manualCode.trim();
    if (!trimmed) return;

    const sameMartProducts = database.products.filter((p) => p.martId === product.martId);
    let matched = findProductByBarcode(sameMartProducts, trimmed);

    if (!matched && isUsingLiveCatalog && isOnline && isUuid(product.martId)) {
      const liveMatches = await searchLiveStoreProducts(product.martId, '', trimmed);
      matched = liveMatches?.[0];
    }

    if (!matched) {
      showToast('No matching product found in this store');
      return;
    }

    const packData =
      matched.id === product.id && matched.martId === product.martId
        ? { label: displayWeight, price: displayPrice, mrp: displayMrp }
        : undefined;

    const outcome = addToCart(matched, packData, { source: 'barcode' });
    if (outcome !== 'blocked') {
      setShowBarcodeModal(false);
      setManualCode('');
    }
  };

  return (
    <MobileShell>
      {/* Top Contextual Bar */}
      <header className="px-4 pt-4 pb-3 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={goBack}
          aria-label="Back to Mart"
          className="w-9 h-9 rounded-full bg-light-surface-container-lowest border border-light-outline-variant flex items-center justify-center text-light-secondary shrink-0"
        >
          <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
            arrow_back
          </span>
        </button>

        <div className="text-center min-w-0">
          <h1 className="font-headline text-title-lg text-light-secondary truncate">
            {product.name}
          </h1>
          <p className="font-body text-body-sm text-light-on-surface-variant">
            {displayWeight} • {product.brand}
          </p>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => showToast(`Copied ${product.name} share link`)}
            aria-label="Share product"
            className="w-9 h-9 rounded-full bg-light-surface-container-lowest border border-light-outline-variant flex items-center justify-center text-light-secondary"
          >
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
              share
            </span>
          </button>
          <button
            type="button"
            onClick={() => toggleFavorite(product.id)}
            aria-label="Save product"
            className="w-9 h-9 rounded-full bg-light-surface-container-lowest border border-light-outline-variant flex items-center justify-center text-light-secondary"
          >
            <span
              className={`material-symbols-outlined text-[18px] ${
                isFav ? 'text-light-error' : ''
              }`}
              style={isFav ? { fontVariationSettings: "'FILL' 1" } : undefined}
              aria-hidden="true"
            >
              {isFav ? 'favorite' : 'favorite_border'}
            </span>
          </button>
        </div>
      </header>

      <main className="px-4 flex flex-col gap-4">
        {/* Hero Product Summary */}
        <section className="rounded-lg bg-light-surface-container-lowest border border-light-outline-variant p-4 shadow-sm">
          <div className="grid grid-cols-12 gap-4 items-center">
            <div className="col-span-5 flex flex-col items-center">
              <div className="w-full aspect-square rounded-md bg-light-surface-container-low flex items-center justify-center overflow-hidden border border-light-outline-variant/60">
                <CachedImage
                  src={product.image}
                  alt={product.name}
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="flex items-center gap-1.5 mt-2">
                <span className="w-2 h-2 rounded-full bg-light-secondary" />
                <span className="w-1.5 h-1.5 rounded-full bg-light-outline-variant" />
                <span className="w-1.5 h-1.5 rounded-full bg-light-outline-variant" />
              </div>
            </div>

            <div className="col-span-7 flex flex-col gap-2">
              <span
                className={`w-fit rounded-full px-3 py-0.5 font-label text-label-sm ${
                  isOnlineTheme
                    ? 'bg-info-container text-on-info-container'
                    : 'bg-light-primary text-light-on-primary'
                }`}
              >
                {isOnlineTheme ? product.etaLabel || 'Express • 20 min' : 'Available in-store'}
              </span>

              <div className="flex items-center gap-2 flex-wrap tabular-nums">
                <span className="font-display text-display-lg-mobile text-light-secondary font-bold">
                  ₹{displayPrice}
                </span>
                {displayMrp > displayPrice ? (
                  <span className="font-body text-body-md text-light-on-surface-variant line-through">
                    ₹{displayMrp}
                  </span>
                ) : null}
                {discountPct > 0 ? <DiscountBadge primary={`${discountPct}% OFF`} /> : null}
              </div>

              <span className="font-body text-body-sm text-light-on-surface-variant tabular-nums">
                {displayUnit}
              </span>

              {savings > 0 ? (
                <div
                  className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 font-label text-label-sm ${
                    isOnlineTheme
                      ? 'bg-info-container text-on-info-container'
                      : 'bg-teal-tint text-success'
                  }`}
                >
                  <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                    check_circle
                  </span>
                  <span>You save ₹{savings}</span>
                </div>
              ) : null}
            </div>
          </div>
        </section>

        {/* Availability & Add to Cart / Scan CTAs */}
        <section className="rounded-lg bg-light-surface-container-lowest border border-light-outline-variant p-4 shadow-sm flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex flex-col gap-0.5">
              <div
                className={`flex items-center gap-1.5 font-label text-label-lg ${
                  isOnlineTheme ? 'text-on-info-container' : 'text-success'
                }`}
              >
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                  check
                </span>
                <span>
                  {isOnlineTheme ? 'Ready for Express Delivery' : 'Available in this store'}
                </span>
              </div>
              <div className="flex items-center gap-1.5 text-body-sm text-light-on-surface-variant">
                <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                  {isOnlineTheme ? 'local_shipping' : 'location_on'}
                </span>
                <span>
                  {isOnlineTheme
                    ? `${product.sectionName} • Delivery or Takeaway`
                    : `${product.aisle} • ${product.sectionName}`}
                </span>
              </div>
            </div>
            <div
              className={`rounded-md px-3 py-1.5 text-right ${
                isOnlineTheme
                  ? 'bg-info-container text-on-info-container'
                  : 'bg-light-primary text-light-on-primary'
              }`}
            >
              <div className="font-label text-label-md font-bold">
                {product.inStock && product.stockCount > 0 ? 'In Stock' : 'Out of Stock'}
              </div>
              <div className="font-body text-[11px]">
                {product.hasExactStock === false
                  ? product.inStock
                    ? 'Available now'
                    : 'Currently unavailable'
                  : product.stockCount <= 6
                    ? `Only ${product.stockCount} left`
                    : `${product.stockCount} available`}
              </div>
            </div>
          </div>

          {isOnlineTheme ? (
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={!product.inStock || product.stockCount <= 0}
                onClick={() => handleOnlineAdd(false)}
                className="rounded-md py-3.5 px-3 flex items-center justify-center gap-1.5 shadow-sm transition-opacity hover:opacity-95 disabled:opacity-40 bg-on-info-container text-on-info"
              >
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                  add_shopping_cart
                </span>
                <span className="font-label text-label-md font-bold">
                  Add • ₹{displayPrice}
                </span>
              </button>

              <button
                type="button"
                disabled={!product.inStock || product.stockCount <= 0}
                onClick={() => handleOnlineAdd(true)}
                className="rounded-md py-3.5 px-3 flex items-center justify-center gap-1.5 shadow-sm bg-light-primary text-light-on-primary border border-success/20 hover:bg-light-primary-container transition-colors disabled:opacity-40"
              >
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                  bolt
                </span>
                <span className="font-label text-label-md font-bold">Buy Now</span>
              </button>
            </div>
          ) : (
            <div className="flex flex-col gap-2.5">
              <p className="font-body text-body-sm text-light-on-surface-variant">
                Pick the item from the shelf and scan or type its barcode to add it to your in-store cart.
              </p>

              <button
                type="button"
                disabled={!product.inStock || product.stockCount <= 0}
                onClick={() => navigate('scan', { martId: product.martId, productId: product.id })}
                className="w-full rounded-md bg-light-primary text-light-on-primary py-3.5 px-4 flex items-center justify-center gap-2 font-label text-label-lg font-bold hover:bg-light-primary-container transition-colors disabled:opacity-40 shadow-sm"
              >
                <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                  qr_code_scanner
                </span>
                <span>Scan Barcode to Add</span>
              </button>

              <button
                type="button"
                disabled={!product.inStock || product.stockCount <= 0}
                onClick={() => {
                  setManualCode('');
                  setShowBarcodeModal(true);
                }}
                className="w-full rounded-md bg-light-surface-container-lowest border border-light-outline-variant text-light-secondary py-3 px-4 flex items-center justify-center gap-2 hover:bg-light-surface-container-low disabled:opacity-40"
              >
                <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                  keyboard
                </span>
                <span className="font-label text-label-md font-semibold">
                  Enter Barcode Manually
                </span>
              </button>
            </div>
          )}
        </section>

        {/* Pack Size */}
        {product.packOptions && product.packOptions.length > 0 ? (
          <section className="flex flex-col gap-2">
            <h2 className="font-headline text-title-lg text-light-secondary">Pack Size</h2>
            <div className="grid grid-cols-2 gap-3">
              {product.packOptions.map((opt, idx) => {
                const selected = idx === selectedPackIdx;
                return (
                  <button
                    key={opt.label}
                    type="button"
                    onClick={() => setSelectedPackIdx(idx)}
                    className={`relative text-left rounded-md p-3 flex flex-col gap-1 border ${
                      selected
                        ? isOnlineTheme
                          ? 'bg-info-container/70 border-2 border-on-info-container'
                          : 'bg-light-primary/60 border-2 border-success'
                        : 'bg-light-surface-container-lowest border-light-outline-variant'
                    }`}
                  >
                    {opt.badge ? (
                      <span className="absolute -top-2.5 left-3 rounded-full bg-discount-gold text-on-discount-gold px-2 py-0.5 font-label text-[10px] font-bold uppercase">
                        {opt.badge}
                      </span>
                    ) : null}
                    <div className="flex items-center justify-between">
                      <span className="font-label text-label-lg text-light-secondary">
                        {opt.label}
                      </span>
                      <span
                        className="material-symbols-outlined text-[20px] text-light-secondary"
                        aria-hidden="true"
                      >
                        {selected ? 'radio_button_checked' : 'radio_button_unchecked'}
                      </span>
                    </div>
                    <div className="flex items-baseline gap-1.5 tabular-nums">
                      <span className="font-title text-title-md text-light-secondary font-bold">
                        ₹{opt.price}
                      </span>
                      <span className="font-body text-body-sm text-light-on-surface-variant line-through">
                        ₹{opt.mrp}
                      </span>
                    </div>
                    <span className="font-body text-body-sm text-success font-medium tabular-nums">
                      {opt.unitPriceLabel}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>
        ) : null}

        {/* Store Offers */}
        {product.storeOfferText ? (
          <section className="flex flex-col gap-2">
            <h2 className="font-headline text-title-lg text-light-secondary">Offers</h2>
            <div className="rounded-md bg-light-primary border border-light-outline-variant p-3 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="material-symbols-outlined text-[20px] text-success" aria-hidden="true">
                  sell
                </span>
                <div>
                  <div className="font-label text-label-lg text-light-on-primary">Store Offer</div>
                  <div className="font-body text-body-sm text-light-on-surface-variant">
                    {product.storeOfferText}
                  </div>
                </div>
              </div>
              {product.storeOfferBadge ? (
                <span className="rounded-full bg-discount-gold text-on-discount-gold px-3 py-1 font-label text-label-sm font-bold shrink-0">
                  {product.storeOfferBadge}
                </span>
              ) : null}
            </div>
          </section>
        ) : null}

        {/* Product Details */}
        <section className="rounded-lg bg-light-surface-container-lowest border border-light-outline-variant p-4 shadow-sm flex flex-col gap-2">
          <button
            type="button"
            onClick={() => setDetailsExpanded((v) => !v)}
            aria-expanded={detailsExpanded}
            className="flex items-center justify-between w-full text-left"
          >
            <h2 className="font-headline text-title-lg text-light-secondary">Product Details</h2>
            <span
              className="material-symbols-outlined text-[20px] text-light-on-surface-variant"
              aria-hidden="true"
            >
              {detailsExpanded ? 'expand_less' : 'expand_more'}
            </span>
          </button>

          {detailsExpanded ? (
            <>
              <p className="font-body text-body-sm text-light-on-surface-variant">
                <strong className="text-light-secondary">Brand:</strong> {product.brand} •{' '}
                <strong className="text-light-secondary">Weight:</strong> {displayWeight} •{' '}
                <strong className="text-light-secondary">Type:</strong> {product.productType}
              </p>
              <p className="font-body text-body-sm text-light-on-surface-variant text-pretty">
                <strong className="text-light-secondary">Ingredients:</strong>{' '}
                {product.ingredients}
              </p>
            </>
          ) : null}
        </section>
      </main>

      {/* Manual Barcode Modal */}
      {showBarcodeModal ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="manual-barcode-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
        >
          <form
            onSubmit={(e) => void handleManualBarcodeSubmit(e)}
            className="w-full max-w-sm rounded-xl bg-light-surface-container-lowest p-5 shadow-xl border border-light-outline-variant flex flex-col gap-3"
          >
            <h3 id="manual-barcode-title" className="font-headline text-title-lg text-light-secondary">
              Enter Barcode Manually
            </h3>
            <input
              type="text"
              value={manualCode}
              onChange={(e) => setManualCode(e.target.value)}
              placeholder="Enter product barcode"
              aria-label="Barcode number"
              className="w-full rounded-md border border-light-outline-variant px-3 py-2.5 font-mono text-body-md"
              required
            />
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowBarcodeModal(false)}
                className="rounded-full px-4 py-2 font-label text-label-md text-light-on-surface-variant"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-full bg-light-secondary text-light-on-secondary px-5 py-2 font-label text-label-md"
              >
                Add Item
              </button>
            </div>
          </form>
        </div>
      ) : null}
    </MobileShell>
  );
};

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { MobileShell } from '../components/layout/MobileShell';
import { BannerCard } from '../components/templates/BannerCard';
import { CategoryTile } from '../components/templates/CategoryTile';
import { PayMallAdBanner } from '../components/templates/PayMallAdBanner';
import { ProductCard } from '../components/templates/ProductCard';
import { usePayMall } from '../context/PayMallContext';
import { IMG } from '../data/seedData';
import { Product } from '../types/grocery';
import { filterProducts } from '../utils/commerce';

export const MartPage: React.FC = () => {
  const {
    mode,
    database,
    selectedMartId,
    navigate,
    goBack,
    cart,
    addToCart,
    updateCartQuantity,
    billSummary,
    favorites,
    toggleFavorite,
    appliedCoupon,
    applyCouponCode,
    isOnline,
    isUsingLiveCatalog,
    searchLiveStoreProducts,
  } = usePayMall();

  const [search, setSearch] = useState('');
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('all');
  const [sortBy, setSortBy] = useState<'default' | 'price_asc' | 'price_desc' | 'discount'>(
    'default'
  );
  const [inStockOnly, setInStockOnly] = useState(false);
  const [discountedOnly, setDiscountedOnly] = useState(false);
  const [openMenu, setOpenMenu] = useState<'filter' | 'sort' | null>(null);
  const [liveSearchProducts, setLiveSearchProducts] = useState<Product[] | null>(null);

  const menuContainerRef = useRef<HTMLDivElement | null>(null);

  const isOnlineTheme = mode === 'online';

  const mart = useMemo(() => {
    return (
      database.marts.find((m) => m.id === selectedMartId) ??
      database.marts.find((m) => m.mode === 'both' || m.mode === mode) ??
      database.marts[0]
    );
  }, [database.marts, mode, selectedMartId]);

  useEffect(() => {
    setSelectedCategoryId('all');
    setOpenMenu(null);
  }, [mart?.id]);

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

  useEffect(() => {
    const trimmed = search.trim();
    if (!isUsingLiveCatalog || !isOnline || !mart?.id || trimmed.length < 2) {
      setLiveSearchProducts(null);
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      const isBarcode = /^[A-Za-z0-9-]{4,32}$/.test(trimmed) && /\d{4,}/.test(trimmed);
      const res = await searchLiveStoreProducts(
        mart.id,
        isBarcode ? '' : trimmed,
        isBarcode ? trimmed : undefined
      );
      if (!cancelled) {
        setLiveSearchProducts(res);
      }
    }, 250);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [isOnline, isUsingLiveCatalog, mart?.id, search, searchLiveStoreProducts]);

  const martCategories = useMemo(() => {
    const modeFiltered = database.categories.filter(
      (c) => c.mode === 'both' || c.mode === mode
    );
    if (!mart?.id) return modeFiltered;
    const martProductCatIds = new Set(
      database.products.filter((p) => p.martId === mart.id).map((p) => p.categoryId)
    );
    if (martProductCatIds.size === 0) return modeFiltered;
    const scoped = modeFiltered.filter((c) => martProductCatIds.has(c.id));
    return scoped.length > 0 ? scoped : modeFiltered;
  }, [database.categories, database.products, mart?.id, mode]);

  const products = useMemo(() => {
    const sourceList = liveSearchProducts ?? database.products;
    let list = filterProducts(
      sourceList,
      mart?.id ?? null,
      selectedCategoryId,
      liveSearchProducts ? '' : search,
      sortBy
    );
    // In guest offline template mode only, allow shared mode items scoped cleanly to this mart
    if (!isUsingLiveCatalog && list.length === 0 && !search && selectedCategoryId === 'all' && mart) {
      list = filterProducts(
        database.products
          .filter((p) => p.mode === 'both' || p.mode === mode)
          .map((p) => ({ ...p, martId: mart.id })),
        null,
        selectedCategoryId,
        search,
        sortBy
      );
    }
    if (inStockOnly) {
      list = list.filter((p) => p.inStock && p.stockCount > 0);
    }
    if (discountedOnly) {
      list = list.filter((p) => p.mrp > p.price);
    }
    return list;
  }, [
    database.products,
    discountedOnly,
    inStockOnly,
    isUsingLiveCatalog,
    liveSearchProducts,
    mart?.id,
    mode,
    search,
    selectedCategoryId,
    sortBy,
  ]);

  const isFav = mart ? favorites.includes(mart.id) : false;

  const activeFilterCount =
    (inStockOnly ? 1 : 0) +
    (discountedOnly ? 1 : 0) +
    (selectedCategoryId !== 'all' ? 1 : 0);

  const cartQtyMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of cart) {
      if (!mart?.id || item.martId === mart.id) {
        map.set(item.productId, (map.get(item.productId) ?? 0) + item.quantity);
      }
    }
    return map;
  }, [cart, mart?.id]);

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
      navigate(cart.length > 0 ? 'cart' : 'offers');
      return;
    }
    const res = applyCouponCode(promoCode);
    if (!res.ok) {
      navigate('offers');
    }
  };

  const activeCategoryName =
    selectedCategoryId === 'all'
      ? isOnlineTheme
        ? 'All Express Groceries'
        : 'All Shelf Picks'
      : martCategories.find((c) => c.id === selectedCategoryId)?.name ?? 'Products';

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
              {billSummary.unitCount} {billSummary.unitCount === 1 ? 'item' : 'items'} added
            </span>
            <span className="font-title text-title-md text-light-secondary font-bold">
              ₹{billSummary.itemTotal}
            </span>
          </div>
        </div>
        <button
          type="button"
          onClick={() => navigate('cart')}
          className="rounded-full bg-light-secondary text-light-on-secondary px-5 py-2.5 font-label text-label-lg"
        >
          View Cart
        </button>
      </div>
    ) : null;

  return (
    <MobileShell stickyBar={stickyCartBar}>
      <header className="px-4 pt-4 pb-3 flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={goBack}
              aria-label="Back to Home"
              className="w-9 h-9 rounded-full bg-light-surface-container-lowest border border-light-outline-variant flex items-center justify-center text-light-secondary shrink-0"
            >
              <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                arrow_back
              </span>
            </button>
            <div className="min-w-0">
              <h1 className="font-headline text-headline-md text-light-secondary truncate">
                {mart?.name ?? 'Fresh Mart'}
              </h1>
              <div className="flex items-center gap-2 text-body-sm text-light-on-surface-variant tabular-nums">
                <span className="inline-flex items-center gap-0.5 text-light-secondary font-semibold">
                  <span
                    className={`material-symbols-outlined text-[14px] ${
                      isOnlineTheme ? 'text-on-info-container' : 'text-success'
                    }`}
                    style={{ fontVariationSettings: "'FILL' 1" }}
                    aria-hidden="true"
                  >
                    star
                  </span>
                  {mart?.rating.toFixed(1) ?? '4.5'}
                </span>
                <span>({mart?.reviewCountLabel ?? '650'})</span>
                <span>•</span>
                <span
                  className={`inline-flex items-center gap-1 font-medium ${
                    isOnlineTheme ? 'text-on-info-container' : 'text-success'
                  }`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      isOnlineTheme ? 'bg-on-info-container' : 'bg-success'
                    }`}
                    aria-hidden="true"
                  />
                  {isOnlineTheme ? mart?.etaLabel : mart?.isOpen ? 'Open' : 'Closed'}
                </span>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => mart && toggleFavorite(mart.id)}
            aria-label={isFav ? 'Remove store from favorites' : 'Favorite store'}
            className="w-9 h-9 rounded-full bg-light-surface-container-lowest border border-light-outline-variant flex items-center justify-center text-light-secondary shrink-0"
          >
            <span
              className={`material-symbols-outlined text-[20px] ${isFav ? 'text-light-error' : ''}`}
              style={isFav ? { fontVariationSettings: "'FILL' 1" } : undefined}
              aria-hidden="true"
            >
              favorite
            </span>
          </button>
        </div>

        {/* Search Categories or Products */}
        <div className="relative flex items-center">
          <span
            className="material-symbols-outlined text-[20px] text-light-on-surface-variant absolute left-4 pointer-events-none"
            aria-hidden="true"
          >
            search
          </span>
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search categories or products"
            aria-label="Search categories or products"
            className="w-full rounded-full bg-light-surface-container-lowest border border-light-outline-variant pl-11 pr-12 py-2.5 text-body-md text-light-on-surface placeholder:text-light-on-surface-variant focus:border-light-secondary focus:outline-none shadow-sm"
          />
          {!isOnlineTheme ? (
            <button
              type="button"
              onClick={() => navigate('scan', { martId: mart?.id })}
              aria-label="Open barcode scanner"
              className="w-8 h-8 rounded-full flex items-center justify-center text-success hover:bg-light-primary/40 absolute right-2"
            >
              <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                qr_code_scanner
              </span>
            </button>
          ) : (
            <span
              className="material-symbols-outlined text-[20px] absolute right-4 pointer-events-none text-on-info-container"
              aria-hidden="true"
            >
              manage_search
            </span>
          )}
        </div>
      </header>

      <main className="px-4 flex flex-col gap-4">
        {/* Deals Banner */}
        <BannerCard
          banner={{
            id: 'mart-deals',
            mode,
            placement: 'mart',
            title: isOnlineTheme ? 'Express Deals' : 'Deals of the Week',
            subtitle: isOnlineTheme
              ? 'Free delivery on orders above ₹199'
              : 'Buy 1 Get 1 Free on select products',
            ctaLabel: isOnlineTheme ? 'View Offers' : 'Grab Now',
            badgeTop: isOnlineTheme ? 'UP TO 35%' : 'BUY 1 GET 1',
            badgeBottom: isOnlineTheme ? 'OFF' : 'FREE',
            image: isOnlineTheme ? IMG.expressBannerOnline : IMG.homeBannerInstore,
          }}
          onAction={() => {
            if (isOnlineTheme) navigate('offers');
            else setSortBy('discount');
          }}
        />

        {/* Filter / Sort Row */}
        <div ref={menuContainerRef} className="relative flex items-center gap-2">
          <button
            type="button"
            aria-haspopup="menu"
            aria-expanded={openMenu === 'filter'}
            onClick={() => setOpenMenu((prev) => (prev === 'filter' ? null : 'filter'))}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full border transition-colors ${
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
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full border transition-colors ${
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
              {sortBy === 'price_asc'
                ? 'Low to High'
                : sortBy === 'price_desc'
                  ? 'High to Low'
                  : sortBy === 'discount'
                    ? 'Top Discount'
                    : 'Sort'}
            </span>
            <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
              {openMenu === 'sort' ? 'expand_less' : 'expand_more'}
            </span>
          </button>

          <div className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-light-surface-container-lowest border border-light-outline-variant text-light-on-surface ml-auto">
            <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
              {isOnlineTheme ? 'local_shipping' : 'storefront'}
            </span>
            <span className="font-label text-label-md">
              {isOnlineTheme ? mart?.etaLabel ?? '20 min' : mart?.aisleRange ?? 'Aisle 1–7'}
            </span>
          </div>

          {/* Filter Dropdown */}
          {openMenu === 'filter' ? (
            <div
              role="menu"
              aria-label="Product filters"
              className="absolute left-0 top-full mt-2 z-30 w-64 rounded-xl bg-light-surface-container-lowest border border-light-outline-variant shadow-xl p-3 flex flex-col gap-1.5"
            >
              <div className="font-label text-label-sm text-light-on-surface-variant uppercase tracking-wide px-1">
                Filter Products
              </div>

              <button
                type="button"
                role="menuitemcheckbox"
                aria-checked={inStockOnly}
                onClick={() => setInStockOnly((v) => !v)}
                className="w-full rounded-lg px-2.5 py-2 flex items-center justify-between text-left hover:bg-light-surface-container-low"
              >
                <span className="font-body text-body-md text-light-secondary">In Stock Only</span>
                <span
                  className={`material-symbols-outlined text-[18px] ${
                    inStockOnly ? 'text-success' : 'text-light-on-surface-variant'
                  }`}
                  aria-hidden="true"
                >
                  {inStockOnly ? 'check_box' : 'check_box_outline_blank'}
                </span>
              </button>

              <button
                type="button"
                role="menuitemcheckbox"
                aria-checked={discountedOnly}
                onClick={() => setDiscountedOnly((v) => !v)}
                className="w-full rounded-lg px-2.5 py-2 flex items-center justify-between text-left hover:bg-light-surface-container-low"
              >
                <span className="font-body text-body-md text-light-secondary">
                  On Sale / Discounted
                </span>
                <span
                  className={`material-symbols-outlined text-[18px] ${
                    discountedOnly ? 'text-success' : 'text-light-on-surface-variant'
                  }`}
                  aria-hidden="true"
                >
                  {discountedOnly ? 'check_box' : 'check_box_outline_blank'}
                </span>
              </button>

              <div className="font-label text-label-sm text-light-on-surface-variant uppercase tracking-wide px-1 pt-1 border-t border-light-outline-variant">
                Category
              </div>
              <div className="max-h-40 overflow-y-auto flex flex-col gap-0.5">
                <button
                  type="button"
                  role="menuitemradio"
                  aria-checked={selectedCategoryId === 'all'}
                  onClick={() => setSelectedCategoryId('all')}
                  className={`w-full rounded-lg px-2.5 py-1.5 flex items-center justify-between text-left ${
                    selectedCategoryId === 'all'
                      ? 'bg-light-primary text-light-on-primary font-semibold'
                      : 'text-light-secondary hover:bg-light-surface-container-low'
                  }`}
                >
                  <span className="font-body text-body-sm">All Categories</span>
                  {selectedCategoryId === 'all' ? (
                    <span className="material-symbols-outlined text-[16px] text-success" aria-hidden="true">
                      check
                    </span>
                  ) : null}
                </button>
                {martCategories.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    role="menuitemradio"
                    aria-checked={selectedCategoryId === cat.id}
                    onClick={() => setSelectedCategoryId(cat.id)}
                    className={`w-full rounded-lg px-2.5 py-1.5 flex items-center justify-between text-left ${
                      selectedCategoryId === cat.id
                        ? 'bg-light-primary text-light-on-primary font-semibold'
                        : 'text-light-secondary hover:bg-light-surface-container-low'
                    }`}
                  >
                    <span className="font-body text-body-sm truncate">{cat.name}</span>
                    {selectedCategoryId === cat.id ? (
                      <span className="material-symbols-outlined text-[16px] text-success" aria-hidden="true">
                        check
                      </span>
                    ) : null}
                  </button>
                ))}
              </div>

              <div className="flex items-center justify-between pt-1.5 mt-0.5 border-t border-light-outline-variant">
                <button
                  type="button"
                  onClick={() => {
                    setInStockOnly(false);
                    setDiscountedOnly(false);
                    setSelectedCategoryId('all');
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
              aria-label="Sort products"
              className="absolute left-20 top-full mt-2 z-30 w-56 rounded-xl bg-light-surface-container-lowest border border-light-outline-variant shadow-xl p-2 flex flex-col gap-1"
            >
              <div className="font-label text-label-sm text-light-on-surface-variant uppercase tracking-wide px-2 py-1">
                Sort Products By
              </div>
              {(
                [
                  { id: 'default', label: 'Recommended' },
                  { id: 'price_asc', label: 'Price: Low to High' },
                  { id: 'price_desc', label: 'Price: High to Low' },
                  { id: 'discount', label: 'Top Discount' },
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

        {/* Category Strip */}
        <section aria-label="Categories" className="grid grid-cols-5 gap-2">
          {martCategories.map((cat) => (
            <CategoryTile
              key={cat.id}
              category={cat}
              mode={mode}
              selected={selectedCategoryId === cat.id}
              onSelect={(c) =>
                setSelectedCategoryId((prev) => (prev === c.id ? 'all' : c.id))
              }
            />
          ))}
        </section>

        {/* PayMall Side Huge Discount Ad Banner */}
        <PayMallAdBanner
          banner={paymallAdBanner}
          martName={mart?.name}
          claimed={isAdClaimed}
          onClaim={handleClaimPayMallAd}
        />

        {/* Product Grid */}
        <section aria-labelledby="products-heading" className="flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <div>
              <h2 id="products-heading" className="font-headline text-headline-md text-light-secondary">
                {activeCategoryName}
              </h2>
              {!isOnlineTheme ? (
                <p className="font-body text-body-sm text-light-on-surface-variant">
                  Scan or enter shelf barcode to add items in-store
                </p>
              ) : null}
            </div>
            {selectedCategoryId !== 'all' ? (
              <button
                type="button"
                onClick={() => setSelectedCategoryId('all')}
                className={`font-label text-label-md ${
                  isOnlineTheme ? 'text-on-info-container' : 'text-success'
                }`}
              >
                Show all
              </button>
            ) : null}
          </div>

          {products.length === 0 ? (
            <div className="rounded-lg bg-light-surface-container-lowest border border-light-outline-variant p-6 text-center">
              <p className="font-title text-title-md text-light-secondary">
                No products match your search
              </p>
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  setSelectedCategoryId('all');
                  setInStockOnly(false);
                  setDiscountedOnly(false);
                  setSortBy('default');
                }}
                className="mt-3 rounded-full bg-light-secondary text-light-on-secondary px-4 py-1.5 font-label text-label-md"
              >
                Clear filters
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3 items-stretch">
              {products.map((product) => (
                <ProductCard
                  key={product.id}
                  product={product}
                  mode={mode}
                  quantityInCart={cartQtyMap.get(product.id) ?? 0}
                  onSelect={(p) =>
                    navigate('product', { martId: mart?.id ?? p.martId, productId: p.id })
                  }
                  onAdd={(p) => addToCart(p, undefined, { source: 'browse' })}
                  onUpdateQty={(productId, delta) => updateCartQuantity(productId, delta, 'browse')}
                  onScanRequest={(p) =>
                    navigate('scan', { martId: mart?.id ?? p.martId, productId: p.id })
                  }
                />
              ))}
            </div>
          )}
        </section>
      </main>
    </MobileShell>
  );
};

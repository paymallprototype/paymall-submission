import React, { useEffect, useMemo, useState } from 'react';
import { MobileShell } from '../components/layout/MobileShell';
import { CachedImage } from '../components/templates/CachedImage';
import { OrderCard } from '../components/templates/OrderCard';
import { usePayMall } from '../context/PayMallContext';
import { IMG } from '../data/seedData';
import { filterOrders, groupOrdersByDate } from '../utils/commerce';

export const OrdersPage: React.FC = () => {
  const { mode, database, navigate, billSummary, isUsingLiveCatalog, refreshLiveOrders } =
    usePayMall();
  const [filterMode, setFilterMode] = useState<'all' | 'instore' | 'online'>('all');
  const [query, setQuery] = useState('');
  const [newestFirst, setNewestFirst] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    if (isUsingLiveCatalog) {
      void refreshLiveOrders();
    }
  }, [isUsingLiveCatalog, refreshLiveOrders]);

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await refreshLiveOrders();
    } finally {
      setRefreshing(false);
    }
  };

  const isOnlineTheme = mode === 'online';

  const visibleOrders = useMemo(() => {
    const filtered = filterOrders(database.orders, filterMode, query);
    return newestFirst ? filtered : [...filtered].reverse();
  }, [database.orders, filterMode, newestFirst, query]);

  const grouped = useMemo(() => groupOrdersByDate(visibleOrders), [visibleOrders]);

  return (
    <MobileShell>
      <header className="px-4 pt-4 pb-3 flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="font-display text-display-lg-mobile text-light-secondary tracking-tight">
              My Orders
            </h1>
            <p className="font-body text-body-sm text-light-on-surface-variant">
              Track in-store receipts &amp; deliveries
            </p>
          </div>
          <div className="flex items-center gap-2">
            {isUsingLiveCatalog ? (
              <button
                type="button"
                onClick={() => void handleRefresh()}
                disabled={refreshing}
                aria-label="Refresh orders"
                className="w-10 h-10 rounded-full bg-light-surface-container-lowest border border-light-outline-variant flex items-center justify-center text-light-secondary shadow-sm disabled:opacity-60"
              >
                <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                  refresh
                </span>
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => navigate('cart')}
              aria-label={`View Cart (${billSummary.unitCount} items)`}
              className="w-10 h-10 rounded-full bg-light-surface-container-lowest border border-light-outline-variant flex items-center justify-center text-light-secondary shadow-sm"
            >
              <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                shopping_cart
              </span>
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
              <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                person
              </span>
            </button>
          </div>
        </div>

        {/* Mode Filter Toggle */}
        <div className="grid grid-cols-3 p-1 rounded-full bg-light-surface-container-lowest border border-light-outline-variant shadow-sm">
          {(
            [
              { id: 'all', label: 'All Orders' },
              { id: 'instore', label: 'In-store' },
              { id: 'online', label: 'Online' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilterMode(tab.id)}
              className={`py-2 px-3 rounded-full font-label text-label-md transition-colors ${
                filterMode === tab.id
                  ? isOnlineTheme
                    ? 'bg-info-container text-on-info-container font-bold'
                    : 'bg-light-primary text-light-on-primary font-bold'
                  : 'text-light-on-surface hover:bg-light-surface-container-low'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Search */}
        <div className="relative flex items-center">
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
            placeholder="Search by order ID or mart"
            aria-label="Search by order ID or mart"
            className="w-full rounded-full bg-light-surface-container-lowest border border-light-outline-variant pl-11 pr-4 py-3 text-body-md text-light-on-surface placeholder:text-light-on-surface-variant focus:border-light-secondary focus:outline-none shadow-sm"
          />
        </div>

        {/* Sort Row */}
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setNewestFirst((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-light-surface-container-lowest border border-light-outline-variant text-light-on-surface shadow-sm"
          >
            <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
              sort
            </span>
            <span className="font-label text-label-md">
              {newestFirst ? 'Newest First' : 'Oldest First'}
            </span>
          </button>

          <span className="font-label text-label-sm text-light-on-surface-variant">
            {visibleOrders.length} {visibleOrders.length === 1 ? 'order' : 'orders'}
          </span>
        </div>
      </header>

      <main className="px-4 pt-1 flex flex-col gap-5">
        {grouped.length === 0 ? (
          <div className="rounded-xl bg-light-surface-container-lowest border border-light-outline-variant p-6 flex flex-col items-center text-center gap-3 shadow-sm">
            <CachedImage
              src={IMG.emptyOrders}
              alt="No orders found"
              className="w-36 h-36 rounded-xl object-cover"
            />
            <div>
              <h2 className="font-headline text-title-lg text-light-secondary">No orders found</h2>
              <p className="font-body text-body-sm text-light-on-surface-variant mt-1">
                Place an order from your cart or reset filters to see past receipts.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setFilterMode('all');
                setQuery('');
              }}
              className="rounded-full bg-light-secondary text-light-on-secondary px-5 py-2 font-label text-label-md"
            >
              Show All Orders
            </button>
          </div>
        ) : (
          grouped.map((group) => (
            <section key={group.dateGroup} className="flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <h2 className="font-headline text-title-lg text-light-secondary">
                  {group.dateGroup}
                </h2>
                <span
                  className={`font-label text-label-md ${
                    isOnlineTheme ? 'text-on-info-container' : 'text-success'
                  }`}
                >
                  {group.orders.length} {group.orders.length === 1 ? 'order' : 'orders'}
                </span>
              </div>
              {group.orders.map((order) => (
                <OrderCard
                  key={order.id}
                  order={order}
                  onSelect={(o) => navigate('order-details', { orderId: o.id })}
                />
              ))}
            </section>
          ))
        )}
      </main>
    </MobileShell>
  );
};

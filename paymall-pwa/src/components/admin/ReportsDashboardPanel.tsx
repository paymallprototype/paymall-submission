import React, { useCallback, useEffect, useState } from 'react';
import { usePayMall } from '../../context/PayMallContext';
import {
  fetchPlatformOverviewReport,
  fetchPlatformStats,
  fetchPlatformStoresReport,
  fetchPlatformVoiceReport,
  fetchStoreDailyReport,
  fetchStorePurchasesReport,
  fetchStoreReportSummary,
  fetchStoreStockReport,
  fetchStoreTopProducts,
  PlatformStatsResponse,
  ReportPeriod,
  StoreDailyRow,
  StorePurchasesReport,
  StoreStockReport,
  StoreSummaryReport,
  StoreTopProductRow,
  TopProductSortBy,
} from '../../lib/adminApi';

const PERIODS: Array<{ id: ReportPeriod; label: string }> = [
  { id: 'today', label: 'Today' },
  { id: 'yesterday', label: 'Yesterday' },
  { id: 'week', label: 'This Week' },
  { id: '30d', label: 'Last 30d' },
  { id: 'month', label: 'This Month' },
];

const formatCurrency = (val: unknown): string => {
  const n = Number(val);
  return Number.isFinite(n) ? `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}` : '-';
};

export const ReportsDashboardPanel: React.FC = () => {
  const { isMasterAdmin, isBusinessUser, isOnline } = usePayMall();

  const [period, setPeriod] = useState<ReportPeriod>('today');
  const [sortBy, setSortBy] = useState<TopProductSortBy>('profit');
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  // Store Reports State
  const [summary, setSummary] = useState<StoreSummaryReport | null>(null);
  const [daily, setDaily] = useState<StoreDailyRow[]>([]);
  const [topProducts, setTopProducts] = useState<StoreTopProductRow[]>([]);
  const [stock, setStock] = useState<StoreStockReport | null>(null);
  const [purchases, setPurchases] = useState<StorePurchasesReport | null>(null);

  // Platform Reports State
  const [platformStats, setPlatformStats] = useState<PlatformStatsResponse | null>(null);
  const [platformOverview, setPlatformOverview] = useState<Record<string, unknown> | null>(null);
  const [platformStores, setPlatformStores] = useState<Array<Record<string, unknown>>>([]);
  const [platformVoice, setPlatformVoice] = useState<Record<string, unknown> | null>(null);

  const loadReports = useCallback(async () => {
    if (!isOnline || (!isBusinessUser && !isMasterAdmin)) return;
    setLoading(true);
    setError(null);

    try {
      if (isMasterAdmin && !isBusinessUser) {
        const [statsRes, overRes, storesRes, voiceRes] = await Promise.all([
          fetchPlatformStats(),
          fetchPlatformOverviewReport(period),
          fetchPlatformStoresReport(period),
          fetchPlatformVoiceReport(period),
        ]);
        if (!statsRes.ok && !overRes.ok) {
          setError(statsRes.error || overRes.error || 'Could not load platform reports.');
        }
        if (statsRes.ok && statsRes.data) setPlatformStats(statsRes.data);
        if (overRes.ok && overRes.data) setPlatformOverview(overRes.data);
        if (storesRes.ok && storesRes.data) setPlatformStores(storesRes.data.stores ?? []);
        if (voiceRes.ok && voiceRes.data) setPlatformVoice(voiceRes.data);
      } else {
        const [sumRes, dayRes, topRes, stockRes, purRes] = await Promise.all([
          fetchStoreReportSummary(period),
          fetchStoreDailyReport(period),
          fetchStoreTopProducts(period, sortBy, 10),
          fetchStoreStockReport(),
          fetchStorePurchasesReport(period),
        ]);
        if (!sumRes.ok) {
          setError(sumRes.error || 'Could not load store reports.');
        } else if (sumRes.data) {
          setSummary(sumRes.data);
        }
        if (dayRes.ok && dayRes.data) setDaily(dayRes.data.days ?? []);
        if (topRes.ok && topRes.data) setTopProducts(topRes.data.products ?? []);
        if (stockRes.ok && stockRes.data) setStock(stockRes.data);
        if (purRes.ok && purRes.data) setPurchases(purRes.data);
      }
    } finally {
      setLoading(false);
    }
  }, [isBusinessUser, isMasterAdmin, isOnline, period, sortBy]);

  useEffect(() => {
    void loadReports();
  }, [loadReports]);

  return (
    <div className="flex flex-col gap-4">
      {/* Period Selector */}
      <section className="rounded-xl bg-light-surface-container-lowest border border-light-outline-variant p-4 shadow-sm flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-title text-title-md text-light-secondary font-bold">
            {isMasterAdmin && !isBusinessUser ? 'Platform Dashboard' : 'Store Dashboard & Reports'}
          </h2>
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadReports()}
            className="rounded-full border border-light-outline-variant px-3 py-1 font-label text-label-sm font-semibold text-light-secondary disabled:opacity-50"
          >
            {loading ? 'Loading...' : 'Refresh'}
          </button>
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
          {PERIODS.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setPeriod(p.id)}
              className={`shrink-0 rounded-full px-3 py-1 font-label text-label-sm border transition-colors ${
                period === p.id
                  ? 'bg-light-secondary text-light-on-secondary border-light-secondary font-bold'
                  : 'bg-light-surface-container-low text-light-on-surface border-light-outline-variant'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>

        {error ? <p className="font-body text-body-sm text-light-error">{error}</p> : null}
      </section>

      {/* STORE OWNER / BUSINESS VIEW */}
      {isBusinessUser ? (
        <>
          {/* KPI Grid */}
          <section className="grid grid-cols-2 gap-2.5">
            <div className="rounded-xl bg-light-surface-container-lowest border border-light-outline-variant p-3.5 shadow-sm">
              <div className="text-xs text-light-on-surface-variant">Revenue</div>
              <div className="font-headline text-headline-sm text-light-secondary font-bold mt-0.5">
                {formatCurrency(summary?.revenue)}
              </div>
              <div className="text-[11px] text-light-on-surface-variant mt-0.5">
                {summary?.orders ?? 0} paid orders
              </div>
            </div>

            <div className="rounded-xl bg-light-surface-container-lowest border border-light-outline-variant p-3.5 shadow-sm">
              <div className="text-xs text-light-on-surface-variant">Profit</div>
              <div className="font-headline text-headline-sm text-success font-bold mt-0.5">
                {summary?.profit != null ? formatCurrency(summary.profit) : '-'}
              </div>
              <div className="text-[11px] text-light-on-surface-variant mt-0.5">
                Avg order {formatCurrency(summary?.average_order_value)}
              </div>
            </div>

            <div className="rounded-xl bg-light-surface-container-lowest border border-light-outline-variant p-3.5 shadow-sm">
              <div className="text-xs text-light-on-surface-variant">Pending Orders</div>
              <div className="font-title text-title-lg text-light-secondary font-bold mt-0.5">
                {summary?.pending?.orders ?? 0}
              </div>
              <div className="text-[11px] text-light-on-surface-variant mt-0.5">
                Worth {formatCurrency(summary?.pending?.amount ?? 0)}
              </div>
            </div>

            <div className="rounded-xl bg-light-surface-container-lowest border border-light-outline-variant p-3.5 shadow-sm">
              <div className="text-xs text-light-on-surface-variant">Wholesaler Spend</div>
              <div className="font-title text-title-lg text-light-secondary font-bold mt-0.5">
                {formatCurrency(purchases?.total_spent ?? 0)}
              </div>
              <div className="text-[11px] text-light-on-surface-variant mt-0.5">
                Refunded {formatCurrency(summary?.refunds?.amount ?? 0)}
              </div>
            </div>
          </section>

          {/* Stock Health */}
          {stock ? (
            <section className="rounded-xl bg-light-surface-container-lowest border border-light-outline-variant p-4 shadow-sm flex flex-col gap-2">
              <h3 className="font-title text-title-sm text-light-secondary font-bold">
                Inventory & Stock Health
              </h3>
              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="rounded-lg bg-light-surface-container-low p-2.5">
                  <div className="text-[11px] text-light-on-surface-variant">Stock Value</div>
                  <div className="font-title text-title-sm text-light-secondary font-bold">
                    {formatCurrency(stock.total_stock_value ?? stock.total_retail_value ?? 0)}
                  </div>
                </div>
                <div className="rounded-lg bg-light-surface-container-low p-2.5">
                  <div className="text-[11px] text-light-on-surface-variant">Low Stock</div>
                  <div className="font-title text-title-sm text-discount-gold font-bold">
                    {stock.low_stock_count ?? 0}
                  </div>
                </div>
                <div className="rounded-lg bg-light-surface-container-low p-2.5">
                  <div className="text-[11px] text-light-on-surface-variant">Out of Stock</div>
                  <div className="font-title text-title-sm text-light-error font-bold">
                    {stock.out_of_stock_count ?? 0}
                  </div>
                </div>
              </div>
            </section>
          ) : null}

          {/* Top Products */}
          <section className="rounded-xl bg-light-surface-container-lowest border border-light-outline-variant p-4 shadow-sm flex flex-col gap-2.5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-title text-title-sm text-light-secondary font-bold">
                Top Products
              </h3>
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as TopProductSortBy)}
                className="rounded-lg border border-light-outline-variant bg-light-surface-container-low px-2.5 py-1 text-xs"
              >
                <option value="profit">By Profit</option>
                <option value="revenue">By Revenue</option>
                <option value="quantity">By Quantity</option>
              </select>
            </div>
            {topProducts.length === 0 ? (
              <p className="text-xs text-light-on-surface-variant">No sales in this period.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-light-outline-variant text-light-on-surface-variant">
                      <th className="text-left py-1.5 pr-2">Product</th>
                      <th className="text-right py-1.5 px-1">Qty</th>
                      <th className="text-right py-1.5 px-1">Revenue</th>
                      <th className="text-right py-1.5 pl-1">Profit</th>
                    </tr>
                  </thead>
                  <tbody>
                    {topProducts.map((tp, i) => (
                      <tr key={tp.product_id || i} className="border-b border-light-outline-variant/50">
                        <td className="py-1.5 pr-2 font-medium text-light-secondary">{tp.name}</td>
                        <td className="text-right py-1.5 px-1">{tp.quantity}</td>
                        <td className="text-right py-1.5 px-1">{formatCurrency(tp.revenue)}</td>
                        <td className="text-right py-1.5 pl-1 font-semibold text-success">
                          {tp.profit != null ? formatCurrency(tp.profit) : '-'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* Daily Breakdown */}
          {daily.length > 0 ? (
            <section className="rounded-xl bg-light-surface-container-lowest border border-light-outline-variant p-4 shadow-sm flex flex-col gap-2">
              <h3 className="font-title text-title-sm text-light-secondary font-bold">
                Day-by-Day Sales
              </h3>
              <div className="overflow-x-auto">
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-light-outline-variant text-light-on-surface-variant">
                      <th className="text-left py-1.5 pr-2">Day</th>
                      <th className="text-right py-1.5 px-1">Orders</th>
                      <th className="text-right py-1.5 px-1">Revenue</th>
                      <th className="text-right py-1.5 pl-1">Profit</th>
                    </tr>
                  </thead>
                  <tbody>
                    {daily.map((d) => (
                      <tr key={d.day} className="border-b border-light-outline-variant/50">
                        <td className="py-1.5 pr-2">{d.day}</td>
                        <td className="text-right py-1.5 px-1">{d.orders}</td>
                        <td className="text-right py-1.5 px-1">{formatCurrency(d.revenue)}</td>
                        <td className="text-right py-1.5 pl-1">
                          {d.profit != null ? formatCurrency(d.profit) : '-'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          ) : null}
        </>
      ) : null}

      {/* MASTER ADMIN PLATFORM VIEW */}
      {isMasterAdmin && !isBusinessUser ? (
        <>
          {platformStats ? (
            <section className="grid grid-cols-3 gap-2">
              <div className="rounded-xl bg-light-surface-container-lowest border border-light-outline-variant p-3 shadow-sm">
                <div className="text-[11px] text-light-on-surface-variant">Stores</div>
                <div className="font-title text-title-md text-light-secondary font-bold">
                  {platformStats.active_stores}/{platformStats.stores}
                </div>
              </div>
              <div className="rounded-xl bg-light-surface-container-lowest border border-light-outline-variant p-3 shadow-sm">
                <div className="text-[11px] text-light-on-surface-variant">Customers</div>
                <div className="font-title text-title-md text-light-secondary font-bold">
                  {platformStats.customers}
                </div>
              </div>
              <div className="rounded-xl bg-light-surface-container-lowest border border-light-outline-variant p-3 shadow-sm">
                <div className="text-[11px] text-light-on-surface-variant">Total Orders</div>
                <div className="font-title text-title-md text-light-secondary font-bold">
                  {platformStats.orders}
                </div>
              </div>
            </section>
          ) : null}

          {platformOverview ? (
            <section className="rounded-xl bg-light-surface-container-lowest border border-light-outline-variant p-4 shadow-sm flex flex-col gap-2">
              <h3 className="font-title text-title-sm text-light-secondary font-bold">
                Platform Overview
              </h3>
              <pre className="text-xs bg-light-surface-container-low rounded-lg p-3 overflow-x-auto">
                {JSON.stringify(platformOverview, null, 2)}
              </pre>
            </section>
          ) : null}

          {platformStores.length > 0 ? (
            <section className="rounded-xl bg-light-surface-container-lowest border border-light-outline-variant p-4 shadow-sm flex flex-col gap-2">
              <h3 className="font-title text-title-sm text-light-secondary font-bold">
                Store-by-Store Report
              </h3>
              <pre className="text-xs bg-light-surface-container-low rounded-lg p-3 overflow-x-auto">
                {JSON.stringify(platformStores, null, 2)}
              </pre>
            </section>
          ) : null}

          {platformVoice ? (
            <section className="rounded-xl bg-light-surface-container-lowest border border-light-outline-variant p-4 shadow-sm flex flex-col gap-2">
              <h3 className="font-title text-title-sm text-light-secondary font-bold">
                Voice AI Latency & Cost Report
              </h3>
              <pre className="text-xs bg-light-surface-container-low rounded-lg p-3 overflow-x-auto">
                {JSON.stringify(platformVoice, null, 2)}
              </pre>
            </section>
          ) : null}
        </>
      ) : null}
    </div>
  );
};

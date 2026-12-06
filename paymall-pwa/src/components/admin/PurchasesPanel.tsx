import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { usePayMall } from '../../context/PayMallContext';
import {
  fetchPurchaseBills,
  fetchReorderSuggestions,
  isUuid,
  PurchaseBill,
  PurchaseCostMethod,
  recordPurchaseBill,
  ReorderSuggestion,
  voidPurchaseBill,
} from '../../lib/checkoutApi';

interface DraftBillItem {
  key: string;
  productId: string;
  quantity: string;
  costPrice: string;
}

export const PurchasesPanel: React.FC = () => {
  const { database, isBusinessUser, isOnline, businessStoreId, refreshLiveCatalog, showToast } =
    usePayMall();

  const storeProducts = useMemo(
    () =>
      database.products.filter(
        (p) => isUuid(p.id) && (!businessStoreId || p.martId === businessStoreId)
      ),
    [businessStoreId, database.products]
  );

  const [period, setPeriod] = useState<'7d' | '30d' | 'week' | 'month'>('30d');
  const [supplierFilter, setSupplierFilter] = useState('');
  const [bills, setBills] = useState<PurchaseBill[]>([]);
  const [totalSpent, setTotalSpent] = useState<number>(0);
  const [suggestions, setSuggestions] = useState<ReorderSuggestion[]>([]);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [voidingId, setVoidingId] = useState<string | null>(null);
  const [panelError, setPanelError] = useState<string | null>(null);

  // Bill Form State
  const [supplierName, setSupplierName] = useState('');
  const [costMethod, setCostMethod] = useState<PurchaseCostMethod>('average');
  const [note, setNote] = useState('');
  const [draftItems, setDraftItems] = useState<DraftBillItem[]>([
    { key: 'row-1', productId: storeProducts[0]?.id ?? '', quantity: '12', costPrice: '20' },
  ]);

  useEffect(() => {
    if (storeProducts.length === 0) return;
    setDraftItems((prev) =>
      prev.map((row) =>
        row.productId ? row : { ...row, productId: storeProducts[0].id }
      )
    );
  }, [storeProducts]);

  const loadPurchasesData = useCallback(async () => {
    if (!isBusinessUser || !isOnline) return;
    setLoading(true);
    setPanelError(null);
    try {
      const [billsRes, sugRes] = await Promise.all([
        fetchPurchaseBills({
          period,
          supplier: supplierFilter.trim() || undefined,
        }),
        fetchReorderSuggestions(),
      ]);

      if (!billsRes.ok) {
        setPanelError(billsRes.error || 'Could not load purchase bills.');
      } else if (billsRes.data) {
        setBills(billsRes.data.bills ?? []);
        setTotalSpent(Number(billsRes.data.total_spent) || 0);
      }

      if (sugRes.ok && sugRes.data) {
        setSuggestions(sugRes.data.suggestions ?? []);
      }
    } finally {
      setLoading(false);
    }
  }, [isBusinessUser, isOnline, period, supplierFilter]);

  useEffect(() => {
    void loadPurchasesData();
  }, [loadPurchasesData]);

  const draftTotal = useMemo(
    () =>
      draftItems.reduce((sum, item) => {
        const qty = Number(item.quantity) || 0;
        const cost = Number(item.costPrice) || 0;
        return sum + qty * cost;
      }, 0),
    [draftItems]
  );

  const handleUseSuggestion = (sug: ReorderSuggestion) => {
    if (sug.last_supplier && !supplierName.trim()) {
      setSupplierName(sug.last_supplier);
    }
    setDraftItems((prev) => {
      const existingIdx = prev.findIndex((r) => r.productId === sug.product_id);
      if (existingIdx >= 0) {
        return prev.map((r, i) =>
          i === existingIdx
            ? {
                ...r,
                quantity: String(sug.suggested_quantity),
                costPrice: sug.last_cost_price !== null ? String(sug.last_cost_price) : r.costPrice,
              }
            : r
        );
      }
      return [
        ...prev.filter((r) => Boolean(r.productId)),
        {
          key: `row-${Date.now()}-${sug.product_id.slice(0, 6)}`,
          productId: sug.product_id,
          quantity: String(sug.suggested_quantity),
          costPrice: sug.last_cost_price !== null ? String(sug.last_cost_price) : '20',
        },
      ];
    });
    showToast(`Added ${sug.name} to wholesaler bill`);
  };

  const handleSubmitBill = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isBusinessUser || !isOnline) return;
    const validItems = draftItems
      .filter((r) => isUuid(r.productId) && Number(r.quantity) > 0 && Number(r.costPrice) >= 0)
      .map((r) => ({
        product_id: r.productId,
        quantity: Number(r.quantity),
        cost_price: Number(r.costPrice),
      }));

    if (validItems.length === 0) {
      showToast('Select at least one valid product and quantity.');
      return;
    }

    setSubmitting(true);
    setPanelError(null);
    try {
      const res = await recordPurchaseBill({
        supplier_name: supplierName.trim() || undefined,
        cost_method: costMethod,
        note: note.trim() || undefined,
        items: validItems,
      });

      if (!res.ok) {
        setPanelError(res.error || 'Could not record purchase bill.');
        showToast(res.error || 'Failed to record purchase bill');
        return;
      }

      showToast(
        `Purchase recorded (₹${Number(res.data?.total_cost ?? draftTotal).toFixed(2)}) & stock updated`
      );
      setSupplierName('');
      setNote('');
      setDraftItems([
        { key: `row-${Date.now()}`, productId: storeProducts[0]?.id ?? '', quantity: '10', costPrice: '20' },
      ]);
      await Promise.all([refreshLiveCatalog(), loadPurchasesData()]);
    } finally {
      setSubmitting(false);
    }
  };

  const handleVoidBill = async (billId: string) => {
    setVoidingId(billId);
    setPanelError(null);
    try {
      const res = await voidPurchaseBill(billId);
      if (!res.ok) {
        setPanelError(res.error || 'Could not void bill.');
        showToast(res.error || 'Failed to void bill');
        return;
      }
      showToast('Purchase bill voided & stock reversed');
      await Promise.all([refreshLiveCatalog(), loadPurchasesData()]);
    } finally {
      setVoidingId(null);
    }
  };

  if (!isBusinessUser) {
    return (
      <section className="rounded-xl bg-light-surface-container-lowest border border-light-outline-variant p-4 shadow-sm text-center flex flex-col gap-2">
        <h2 className="font-headline text-title-lg text-light-secondary">
          Wholesaler Purchases
        </h2>
        <p className="font-body text-body-sm text-light-on-surface-variant">
          Sign in with a Store Owner or Staff account to record wholesaler bills and inspect reorder suggestions.
        </p>
      </section>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {panelError ? (
        <div
          role="alert"
          className="rounded-lg bg-light-error-container text-light-on-error-container px-3.5 py-2.5 text-body-sm"
        >
          {panelError}
        </div>
      ) : null}

      {/* Reorder Suggestions */}
      <section className="rounded-xl bg-light-surface-container-lowest border border-light-outline-variant p-4 shadow-sm flex flex-col gap-2.5">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="font-headline text-title-md text-light-secondary">
              Reorder Suggestions ({suggestions.length})
            </h2>
            <p className="font-body text-body-sm text-light-on-surface-variant">
              Low-stock store products with last wholesaler &amp; cost
            </p>
          </div>
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadPurchasesData()}
            className="rounded-full bg-light-surface-container-low border border-light-outline-variant px-3 py-1 font-label text-label-sm"
          >
            {loading ? '...' : 'Refresh'}
          </button>
        </div>

        {suggestions.length === 0 ? (
          <p className="font-body text-body-sm text-light-on-surface-variant">
            No low-stock items right now.
          </p>
        ) : (
          <div className="flex flex-col gap-2">
            {suggestions.map((sug) => (
              <div
                key={sug.product_id}
                className="rounded-lg bg-light-surface-container-low p-3 flex items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <div className="font-title text-label-lg text-light-secondary font-semibold truncate">
                    {sug.name} ({sug.unit})
                  </div>
                  <div className="font-body text-[12px] text-light-on-surface-variant">
                    Stock {sug.quantity} / min {sug.low_stock_level} • Suggest +{sug.suggested_quantity}
                    {sug.last_supplier ? ` • ${sug.last_supplier}` : ''}
                    {sug.last_cost_price !== null ? ` (₹${sug.last_cost_price})` : ''}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleUseSuggestion(sug)}
                  className="shrink-0 rounded-full bg-light-primary text-light-on-primary px-3 py-1 font-label text-label-sm font-bold"
                >
                  + Add
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Record Wholesaler Bill Form */}
      <form
        onSubmit={(e) => void handleSubmitBill(e)}
        className="rounded-xl bg-light-surface-container-lowest border border-light-outline-variant p-4 shadow-sm flex flex-col gap-3"
      >
        <h2 className="font-headline text-title-lg text-light-secondary">
          Record Wholesaler Purchase
        </h2>

        <div className="grid grid-cols-2 gap-2.5">
          <label className="flex flex-col gap-1 text-label-sm">
            <span>Supplier Name</span>
            <input
              type="text"
              value={supplierName}
              onChange={(e) => setSupplierName(e.target.value)}
              placeholder="e.g. Metro Cash & Carry"
              className="rounded-md border border-light-outline-variant px-3 py-2 text-body-sm"
            />
          </label>
          <label className="flex flex-col gap-1 text-label-sm">
            <span>Cost Method</span>
            <select
              value={costMethod}
              onChange={(e) => setCostMethod(e.target.value as PurchaseCostMethod)}
              className="rounded-md border border-light-outline-variant px-2.5 py-2 text-body-sm bg-white"
            >
              <option value="average">Weighted Average</option>
              <option value="latest">Latest Cost</option>
              <option value="keep">Keep Existing</option>
            </select>
          </label>
        </div>

        <label className="flex flex-col gap-1 text-label-sm">
          <span>Bill Note (optional)</span>
          <input
            type="text"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="e.g. Weekly dairy & snacks restock"
            className="rounded-md border border-light-outline-variant px-3 py-2 text-body-sm"
          />
        </label>

        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <span className="font-label text-label-md text-light-secondary">Bill Items</span>
            <button
              type="button"
              onClick={() =>
                setDraftItems((prev) => [
                  ...prev,
                  {
                    key: `row-${Date.now()}`,
                    productId: storeProducts[0]?.id ?? '',
                    quantity: '10',
                    costPrice: '20',
                  },
                ])
              }
              className="font-label text-label-sm text-success font-bold"
            >
              + Add Row
            </button>
          </div>

          {draftItems.map((row, idx) => (
            <div
              key={row.key}
              className="rounded-lg bg-light-surface-container-low p-2.5 flex flex-col gap-2"
            >
              <div className="flex items-center gap-2 min-w-0">
                <select
                  aria-label={`Product for row ${idx + 1}`}
                  value={row.productId}
                  onChange={(e) =>
                    setDraftItems((prev) =>
                      prev.map((r) => (r.key === row.key ? { ...r, productId: e.target.value } : r))
                    )
                  }
                  className="flex-1 min-w-0 w-full max-w-full truncate rounded-md border border-light-outline-variant px-2 py-1.5 text-body-sm bg-white"
                >
                  {storeProducts.length === 0 ? (
                    <option value="">No live products loaded</option>
                  ) : (
                    storeProducts.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({p.weight})
                      </option>
                    ))
                  )}
                </select>
                {draftItems.length > 1 ? (
                  <button
                    type="button"
                    onClick={() =>
                      setDraftItems((prev) => prev.filter((r) => r.key !== row.key))
                    }
                    aria-label="Remove item row"
                    className="text-light-error font-label text-label-sm px-2"
                  >
                    Remove
                  </button>
                ) : null}
              </div>

              <div className="grid grid-cols-2 gap-2">
                <label className="flex flex-col gap-0.5 text-[11px] text-light-on-surface-variant">
                  <span>Quantity</span>
                  <input
                    type="number"
                    min="0.01"
                    step="0.01"
                    value={row.quantity}
                    onChange={(e) =>
                      setDraftItems((prev) =>
                        prev.map((r) =>
                          r.key === row.key ? { ...r, quantity: e.target.value } : r
                        )
                      )
                    }
                    className="rounded-md border border-light-outline-variant px-2.5 py-1.5 text-body-sm bg-white"
                    required
                  />
                </label>
                <label className="flex flex-col gap-0.5 text-[11px] text-light-on-surface-variant">
                  <span>Unit Cost (₹)</span>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={row.costPrice}
                    onChange={(e) =>
                      setDraftItems((prev) =>
                        prev.map((r) =>
                          r.key === row.key ? { ...r, costPrice: e.target.value } : r
                        )
                      )
                    }
                    className="rounded-md border border-light-outline-variant px-2.5 py-1.5 text-body-sm bg-white"
                    required
                  />
                </label>
              </div>
            </div>
          ))}
        </div>

        <div className="flex items-center justify-between pt-1 tabular-nums">
          <span className="font-label text-label-md text-light-on-surface-variant">
            Estimated Bill Total
          </span>
          <span className="font-title text-title-md font-bold text-light-secondary">
            ₹{draftTotal.toFixed(2)}
          </span>
        </div>

        <button
          type="submit"
          disabled={submitting || !isOnline || storeProducts.length === 0}
          className="rounded-full bg-light-secondary text-light-on-secondary py-2.5 px-5 font-label text-label-lg font-bold disabled:opacity-60"
        >
          {submitting ? 'Recording Purchase...' : 'Record Purchase & Update Stock'}
        </button>
      </form>

      {/* Bills History */}
      <section className="rounded-xl bg-light-surface-container-lowest border border-light-outline-variant p-4 shadow-sm flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="font-headline text-title-md text-light-secondary">
              Purchase Bills ({bills.length})
            </h2>
            <p className="font-body text-body-sm text-light-on-surface-variant tabular-nums">
              Total spent ({period}): <strong>₹{totalSpent.toFixed(2)}</strong>
            </p>
          </div>
          <select
            aria-label="Purchase period filter"
            value={period}
            onChange={(e) => setPeriod(e.target.value as '7d' | '30d' | 'week' | 'month')}
            className="rounded-full border border-light-outline-variant px-3 py-1 font-label text-label-sm bg-white"
          >
            <option value="7d">Last 7d</option>
            <option value="30d">Last 30d</option>
            <option value="week">This Week</option>
            <option value="month">This Month</option>
          </select>
        </div>

        <div className="flex items-center gap-2">
          <input
            type="search"
            value={supplierFilter}
            onChange={(e) => setSupplierFilter(e.target.value)}
            placeholder="Filter by supplier name..."
            className="flex-1 rounded-lg border border-light-outline-variant px-3 py-1.5 text-body-sm"
          />
          <button
            type="button"
            onClick={() => void loadPurchasesData()}
            className="rounded-full bg-light-secondary text-light-on-secondary px-3.5 py-1.5 font-label text-label-sm font-bold"
          >
            Filter
          </button>
        </div>

        {bills.length === 0 ? (
          <p className="font-body text-body-sm text-light-on-surface-variant">
            No purchase bills recorded for this period.
          </p>
        ) : (
          <div className="flex flex-col gap-2.5">
            {bills.map((bill) => (
              <div
                key={bill.bill_id}
                className="rounded-lg bg-light-surface-container-low border border-light-outline-variant p-3 flex flex-col gap-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-title text-label-lg text-light-secondary font-bold truncate">
                      {bill.supplier || 'Direct Wholesaler'}
                    </div>
                    <div className="font-body text-[12px] text-light-on-surface-variant">
                      {new Date(bill.purchased_at).toLocaleString()}
                      {bill.note ? ` • ${bill.note}` : ''}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="font-title text-title-md font-bold tabular-nums text-light-secondary">
                      ₹{Number(bill.total_cost).toFixed(2)}
                    </div>
                    {bill.voided ? (
                      <span className="inline-block rounded-full bg-light-error-container text-light-on-error-container px-2 py-0.5 font-label text-[10px] font-bold uppercase">
                        Voided
                      </span>
                    ) : (
                      <button
                        type="button"
                        disabled={voidingId === bill.bill_id}
                        onClick={() => void handleVoidBill(bill.bill_id)}
                        className="mt-1 rounded-full bg-light-error-container text-light-on-error-container px-2.5 py-0.5 font-label text-[11px] font-bold disabled:opacity-60"
                      >
                        {voidingId === bill.bill_id ? 'Voiding...' : 'Void Bill'}
                      </button>
                    )}
                  </div>
                </div>

                <div className="flex flex-col gap-1 pt-1 border-t border-light-outline-variant/60">
                  {bill.items.map((item, idx) => (
                    <div
                      key={`${bill.bill_id}-${item.product_id}-${idx}`}
                      className="flex items-center justify-between text-[12px] text-light-on-surface-variant tabular-nums"
                    >
                      <span className="truncate">
                        {item.quantity} {item.unit || 'pcs'} × {item.name || item.product_id.slice(0, 8)}
                      </span>
                      <span>₹{(item.quantity * item.cost_price).toFixed(2)}</span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};

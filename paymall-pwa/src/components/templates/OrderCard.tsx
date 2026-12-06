import React from 'react';
import { Order } from '../../types/grocery';
import { CachedImage } from './CachedImage';
import { DiscountBadge } from './DiscountBadge';

interface OrderCardProps {
  order: Order;
  onSelect?: (order: Order) => void;
}

export const OrderCard: React.FC<OrderCardProps> = ({ order, onSelect }) => {
  const isOnline = order.mode === 'online';

  return (
    <button
      type="button"
      onClick={() => onSelect?.(order)}
      className="text-left w-full rounded-lg bg-light-surface-container-lowest border border-light-outline-variant p-3.5 shadow-sm flex flex-col gap-2.5 hover:border-light-secondary transition-colors duration-state-change"
    >
      <div className="flex items-start justify-between gap-3 w-full">
        <div className="flex items-center gap-3 min-w-0">
          <CachedImage
            src={order.martImage}
            alt={order.martName}
            className="w-12 h-12 rounded-md object-cover border border-light-outline-variant shrink-0"
          />
          <div className="min-w-0">
            <h3 className="font-title text-title-md text-light-secondary font-bold truncate">
              {order.martName}
            </h3>
            <p className="font-mono text-[12px] text-light-on-surface-variant truncate">
              {order.id}
            </p>
          </div>
        </div>

        <div className="flex flex-col items-end gap-1 shrink-0">
          <span className="font-title text-title-md text-light-secondary font-bold tabular-nums">
            ₹{order.totalPaid.toFixed(2)}
          </span>
          <div className="flex items-center gap-1.5">
            <span
              className={`rounded-full px-2.5 py-0.5 font-label text-label-sm ${
                isOnline
                  ? 'bg-info-container text-on-info-container'
                  : 'bg-light-primary text-light-on-primary'
              }`}
            >
              {order.statusBadgePrimary}
            </span>
            <span
              className={`rounded-full px-2.5 py-0.5 font-label text-label-sm ${
                isOnline
                  ? 'bg-light-surface-container-low text-on-info-container'
                  : 'bg-teal-tint text-success'
              }`}
            >
              {order.statusBadgeSecondary}
            </span>
          </div>
        </div>
      </div>

      <div className="flex items-center justify-between gap-2 text-body-sm text-light-on-surface-variant w-full">
        <span className="inline-flex items-center gap-1.5">
          <span
            className={`material-symbols-outlined text-[16px] ${
              isOnline ? 'text-on-info-container' : 'text-success'
            }`}
            aria-hidden="true"
          >
            {order.fulfillment === 'delivery'
              ? 'local_shipping'
              : order.fulfillment === 'takeaway'
                ? 'storefront'
                : 'shopping_bag'}
          </span>
          <span>
            {order.fulfillment === 'delivery'
              ? 'Home Delivery'
              : order.fulfillment === 'takeaway'
                ? 'Takeaway'
                : 'In-store'}{' '}
            • {order.timeDisplay}
          </span>
        </span>
        {order.totalSavings > 0 ? (
          <DiscountBadge primary={`Saved ₹${order.totalSavings}`} />
        ) : null}
      </div>

      <div className="pt-2 border-t border-light-surface-container flex items-center justify-between text-body-sm w-full">
        <span
          className={`inline-flex items-center gap-1.5 font-medium ${
            isOnline ? 'text-on-info-container' : 'text-success'
          }`}
        >
          <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
            verified
          </span>
          <span>
            {order.status} • {order.items.length} {order.items.length === 1 ? 'item' : 'items'}
          </span>
        </span>
        <span className="inline-flex items-center gap-0.5 font-label text-label-sm text-light-secondary">
          View Invoice
          <span
            className="material-symbols-outlined text-[16px] text-light-on-surface-variant"
            aria-hidden="true"
          >
            chevron_right
          </span>
        </span>
      </div>
    </button>
  );
};

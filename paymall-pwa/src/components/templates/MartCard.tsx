import React from 'react';
import { Mart, ShoppingMode } from '../../types/grocery';
import { CachedImage } from './CachedImage';
import { DiscountBadge } from './DiscountBadge';

interface MartCardProps {
  mart: Mart;
  activeMode?: ShoppingMode;
  onSelect?: (mart: Mart) => void;
}

export const MartCard: React.FC<MartCardProps> = ({ mart, activeMode, onSelect }) => {
  const effectiveMode = mart.mode === 'both' ? (activeMode ?? 'instore') : mart.mode;
  const isOnlineMode = effectiveMode === 'online';
  const accentText = isOnlineMode ? 'text-on-info-container' : 'text-success';

  return (
    <button
      type="button"
      onClick={() => onSelect?.(mart)}
      className="text-left flex flex-col rounded-lg bg-light-surface-container-lowest border border-light-outline-variant p-2.5 shadow-sm hover:border-light-secondary transition-colors duration-state-change w-full h-full"
    >
      <div className="relative rounded-md overflow-hidden h-24 w-full mb-3 bg-light-surface-container-low">
        <CachedImage
          src={mart.image}
          alt={mart.name}
          className="w-full h-full object-cover"
        />
        {mart.discountBadge ? (
          <DiscountBadge
            topLabel={mart.discountSubLabel}
            primary={mart.discountBadge}
            secondary="OFF"
            className="absolute bottom-1.5 right-1.5"
          />
        ) : null}
      </div>

      <h3 className="font-title text-title-md text-light-secondary mb-0.5 line-clamp-1">
        {mart.name}
      </h3>

      <div className="flex items-center gap-1 text-body-sm text-light-on-surface-variant mb-1.5 tabular-nums">
        <span
          className={`material-symbols-outlined text-[14px] ${accentText}`}
          style={{ fontVariationSettings: "'FILL' 1" }}
          aria-hidden="true"
        >
          star
        </span>
        <span className="font-semibold text-light-secondary">{mart.rating.toFixed(1)}</span>
        <span>
          •{' '}
          {isOnlineMode
            ? mart.etaLabel
            : mart.distanceKm || (mart.locationLabel ? mart.locationLabel.split(',')[0] : 'Open')}
        </span>
      </div>

      <div className="mt-auto flex items-center justify-between pt-1 border-t border-light-surface-container w-full">
        <span className={`inline-flex items-center gap-1 font-body text-body-sm ${accentText}`}>
          <span className="material-symbols-outlined text-[14px]" aria-hidden="true">
            {mart.highlightIcon || (isOnlineMode ? 'local_shipping' : 'verified')}
          </span>
          <span className="truncate">{mart.highlightText}</span>
        </span>
        <span
          className="material-symbols-outlined text-[16px] text-light-on-surface-variant shrink-0"
          aria-hidden="true"
        >
          chevron_right
        </span>
      </div>
    </button>
  );
};

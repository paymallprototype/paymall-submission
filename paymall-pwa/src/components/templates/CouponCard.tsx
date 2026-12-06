import React from 'react';
import { OfferCoupon } from '../../types/grocery';

interface CouponCardProps {
  coupon: OfferCoupon;
  isApplied?: boolean;
  onApply?: (coupon: OfferCoupon) => void;
}

export const CouponCard: React.FC<CouponCardProps> = ({
  coupon,
  isApplied = false,
  onApply,
}) => {
  return (
    <div
      style={{ background: coupon.gradient }}
      className="w-[156px] h-[156px] shrink-0 snap-start rounded-xl p-3.5 text-on-info shadow-md flex flex-col justify-between"
    >
      <div className="flex items-center justify-between gap-1">
        <span className="rounded-full bg-discount-gold text-on-discount-gold px-2 py-0.5 font-label text-[10px] font-bold uppercase truncate">
          {coupon.badgeLabel}
        </span>
        <span className="material-symbols-outlined text-[18px] text-white/90" aria-hidden="true">
          {coupon.icon || 'local_offer'}
        </span>
      </div>

      <div>
        <p className="font-title text-title-md text-on-info font-bold leading-tight truncate">
          {coupon.title}
        </p>
        <p className="font-body text-[11px] text-white/85 mt-0.5 truncate">
          {coupon.subtitle}
        </p>
      </div>

      <div className="flex items-center justify-between gap-1.5 pt-1 border-t border-white/20">
        <span className="font-mono text-[11px] font-bold text-on-info tracking-tight truncate">
          {coupon.code}
        </span>
        <button
          type="button"
          onClick={() => onApply?.(coupon)}
          className={`rounded-full px-2.5 py-0.5 font-label text-[10px] font-bold transition-opacity hover:opacity-90 ${
            isApplied
              ? 'bg-discount-gold text-on-discount-gold'
              : 'bg-light-surface-container-lowest text-light-secondary'
          }`}
        >
          {isApplied ? 'Applied' : 'Apply'}
        </button>
      </div>
    </div>
  );
};

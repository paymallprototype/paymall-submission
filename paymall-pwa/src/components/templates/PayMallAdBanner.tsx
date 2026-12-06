import React from 'react';
import { IMG } from '../../data/seedData';
import { PromoBanner } from '../../types/grocery';
import { CachedImage } from './CachedImage';
import { DiscountBadge } from './DiscountBadge';

interface PayMallAdBannerProps {
  banner?: PromoBanner;
  martName?: string;
  claimed?: boolean;
  onClaim: () => void;
}

export const PayMallAdBanner: React.FC<PayMallAdBannerProps> = ({
  banner,
  martName,
  claimed = false,
  onClaim,
}) => {
  const title = banner?.title ?? 'FLAT 50% OFF';
  const subtitle = martName
    ? `PayMall Mega Sale at ${martName} • Up to ₹250 OFF`
    : banner?.subtitle ?? 'PayMall Mega Sale • Up to ₹250 OFF across any mart';
  const ctaLabel = claimed
    ? `Applied ${banner?.promoCode || 'PAYMALL50'}`
    : banner?.ctaLabel ?? 'Claim 50% OFF';
  const imageSrc = banner?.image || IMG.paymallAd;

  return (
    <section
      aria-label={`PayMall Sponsored Ad: ${title}`}
      className="relative rounded-xl overflow-hidden border border-[#064E3B]/25 shadow-sm min-h-[126px] flex items-center bg-[#042F24]"
    >
      <CachedImage
        src={imageSrc}
        alt="PayMall Mega Sale grocery collection"
        className="absolute inset-0 w-full h-full object-cover object-right"
      />
      <div
        aria-hidden="true"
        className="absolute inset-0 pointer-events-none"
        style={{
          background:
            'linear-gradient(90deg, rgba(4,47,34,0.98) 0%, rgba(4,47,34,0.93) 48%, rgba(4,47,34,0.52) 68%, rgba(4,47,34,0.06) 92%, rgba(4,47,34,0) 100%)',
        }}
      />

      <div className="relative z-10 p-4 max-w-[60%] flex flex-col items-start gap-1">
        <span className="font-label text-[10px] font-semibold uppercase tracking-wider text-discount-gold">
          PayMall Sponsored Ad
        </span>
        <h2 className="font-display text-headline-md text-white tracking-tight leading-tight">
          {title}
        </h2>
        <p className="font-body text-body-sm text-white/90 text-pretty mb-1.5">
          {subtitle}
        </p>
        <button
          type="button"
          onClick={onClaim}
          className={`inline-flex items-center justify-center gap-1.5 rounded-full px-4 py-1.5 font-label text-label-md font-bold shadow-sm transition-colors ${
            claimed
              ? 'bg-light-primary text-light-on-primary'
              : 'bg-discount-gold text-on-discount-gold hover:opacity-95'
          }`}
        >
          <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
            {claimed ? 'check_circle' : 'bolt'}
          </span>
          <span className="whitespace-nowrap">{ctaLabel}</span>
        </button>
      </div>

      <DiscountBadge
        topLabel={banner?.badgeTop || 'PAYMALL50'}
        primary={banner?.badgeBottom || '50% OFF'}
        className="absolute bottom-3 right-3 z-10 shadow-md"
      />
    </section>
  );
};

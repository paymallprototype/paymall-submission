import React from 'react';
import { PromoBanner } from '../../types/grocery';
import { CachedImage } from './CachedImage';
import { DiscountBadge } from './DiscountBadge';

interface BannerCardProps {
  banner: PromoBanner;
  onAction?: () => void;
}

export const BannerCard: React.FC<BannerCardProps> = ({ banner, onAction }) => {
  const isOnline = banner.mode === 'online';

  return (
    <section
      aria-label={banner.title}
      className={`relative rounded-xl overflow-hidden border border-light-outline-variant shadow-sm min-h-[144px] flex items-center ${
        isOnline ? 'bg-info-container' : 'bg-light-primary'
      }`}
    >
      <CachedImage
        src={banner.image}
        alt={banner.title}
        className="absolute inset-0 w-full h-full object-cover object-right"
      />
      <div
        aria-hidden="true"
        className="absolute inset-0 pointer-events-none"
        style={{
          background: isOnline
            ? 'linear-gradient(90deg, rgba(225,239,254,0.98) 0%, rgba(225,239,254,0.94) 52%, rgba(225,239,254,0.45) 70%, rgba(225,239,254,0) 88%)'
            : 'linear-gradient(90deg, rgba(202,234,214,0.98) 0%, rgba(202,234,214,0.94) 52%, rgba(202,234,214,0.45) 70%, rgba(202,234,214,0) 88%)',
        }}
      />
      <div className="relative z-10 p-4 max-w-[58%] flex flex-col items-start">
        <h2
          className={`font-headline text-headline-md mb-1 ${
            isOnline ? 'text-on-info-container' : 'text-light-on-primary'
          }`}
        >
          {banner.title}
        </h2>
        <p
          className={`font-body text-body-sm mb-3 ${
            isOnline ? 'text-light-on-surface-variant' : 'text-light-on-primary/90'
          }`}
        >
          {banner.subtitle}
        </p>
        <button
          type="button"
          onClick={onAction}
          className={`inline-flex items-center justify-center rounded-full px-4 py-1.5 font-label text-label-md transition-opacity hover:opacity-95 shadow-sm ${
            isOnline
              ? 'bg-on-info-container text-on-info'
              : 'bg-light-secondary text-light-on-secondary'
          }`}
        >
          {banner.ctaLabel}
        </button>
      </div>

      {banner.badgeTop ? (
        <DiscountBadge
          topLabel={banner.badgeTop}
          primary={banner.badgeBottom || ''}
          className="absolute bottom-3 right-3 z-10 shadow-md"
        />
      ) : null}
    </section>
  );
};

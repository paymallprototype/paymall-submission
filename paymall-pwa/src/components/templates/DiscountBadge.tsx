import React from 'react';

interface DiscountBadgeProps {
  primary: string;
  secondary?: string;
  topLabel?: string;
  className?: string;
}

export const DiscountBadge: React.FC<DiscountBadgeProps> = ({
  primary,
  secondary,
  topLabel,
  className = '',
}) => {
  return (
    <span
      className={`discount-tag-clip inline-flex flex-col items-center bg-discount-gold text-on-discount-gold pl-3 pr-2 py-0.5 rounded-r-sm shadow-sm ${className}`}
    >
      {topLabel ? (
        <span className="font-label text-[10px] font-bold leading-tight uppercase">
          {topLabel}
        </span>
      ) : null}
      <span className="font-title text-label-md font-bold leading-none tabular-nums">
        {primary}
      </span>
      {secondary ? (
        <span className="font-label text-[10px] font-bold leading-tight uppercase">
          {secondary}
        </span>
      ) : null}
    </span>
  );
};

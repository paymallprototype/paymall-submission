import React from 'react';
import { Product, ShoppingMode } from '../../types/grocery';
import { calculateDiscountPercent } from '../../utils/commerce';
import { CachedImage } from './CachedImage';
import { DiscountBadge } from './DiscountBadge';

interface ProductCardProps {
  product: Product;
  mode: ShoppingMode;
  quantityInCart?: number;
  onSelect?: (product: Product) => void;
  onAdd?: (product: Product) => void;
  onUpdateQty?: (productId: string, delta: number) => void;
  onScanRequest?: (product: Product) => void;
}

export const ProductCard: React.FC<ProductCardProps> = ({
  product,
  mode,
  quantityInCart = 0,
  onSelect,
  onAdd,
  onUpdateQty,
  onScanRequest,
}) => {
  const discountPct = calculateDiscountPercent(product.price, product.mrp);
  const isOnlineMode = mode === 'online';
  const accentText = isOnlineMode ? 'text-on-info-container' : 'text-success';
  const chipBg = isOnlineMode
    ? 'bg-info-container text-on-info-container'
    : 'bg-teal-tint text-success';
  const dotBg = isOnlineMode ? 'bg-on-info-container' : 'bg-success';

  return (
    <article className="flex flex-col rounded-lg bg-light-surface-container-lowest border border-light-outline-variant p-2.5 shadow-sm hover:border-light-secondary transition-colors duration-state-change">
      <button
        type="button"
        onClick={() => onSelect?.(product)}
        className="text-left flex flex-col w-full"
        aria-label={`View ${product.name}`}
      >
        <div className="relative rounded-md overflow-hidden bg-light-surface-container-low h-28 w-full mb-2.5">
          <CachedImage
            src={product.image}
            alt={product.name}
            className="w-full h-full object-cover"
          />
          {discountPct > 0 ? (
            <DiscountBadge
              primary={`${discountPct}%`}
              secondary="OFF"
              className="absolute top-1.5 right-1.5"
            />
          ) : null}
        </div>

        <div className="flex items-baseline justify-between gap-1 mb-0.5 w-full">
          <h3 className="font-title text-label-lg text-light-secondary font-semibold truncate">
            {product.name}
          </h3>
          <span className="font-body text-body-sm text-light-on-surface-variant shrink-0">
            {product.weight}
          </span>
        </div>

        <div className="flex items-baseline gap-1.5 mb-1.5 tabular-nums">
          <span className="font-title text-title-md text-light-secondary font-bold">
            ₹{product.price}
          </span>
          {product.mrp > product.price ? (
            <span className="font-body text-body-sm text-light-on-surface-variant line-through">
              ₹{product.mrp}
            </span>
          ) : null}
        </div>

        <div className={`flex items-center gap-1 text-body-sm ${accentText} mb-2`}>
          <span className="material-symbols-outlined text-[14px]" aria-hidden="true">
            {isOnlineMode ? 'schedule' : 'info'}
          </span>
          <span className="truncate">
            {isOnlineMode
              ? product.etaLabel || 'Express • 20 min'
              : product.aisle
                ? `In this store • ${product.aisle}`
                : product.sectionName || 'Available in store'}
          </span>
        </div>
      </button>

      <div className="mt-auto flex items-center justify-between gap-1 pt-0.5">
        <span
          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-label text-[10px] ${
            product.inStock && product.stockCount > 0
              ? chipBg
              : 'bg-light-error-container text-light-on-error-container'
          }`}
        >
          <span
            className={`w-1.5 h-1.5 rounded-full ${
              product.inStock && product.stockCount > 0 ? dotBg : 'bg-light-error'
            }`}
            aria-hidden="true"
          />
          {product.inStock && product.stockCount > 0 ? 'In stock' : 'Out of stock'}
        </span>

        {isOnlineMode ? (
          quantityInCart > 0 && onUpdateQty ? (
            <div className="inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 font-label text-label-sm bg-info-container text-on-info-container">
              <button
                type="button"
                onClick={() => onUpdateQty(product.id, -1)}
                aria-label={`Decrease quantity of ${product.name}`}
                className="w-4 h-4 flex items-center justify-center font-bold"
              >
                −
              </button>
              <span className="tabular-nums">{quantityInCart}</span>
              <button
                type="button"
                onClick={() => onUpdateQty(product.id, 1)}
                aria-label={`Increase quantity of ${product.name}`}
                className="w-4 h-4 flex items-center justify-center font-bold"
              >
                +
              </button>
            </div>
          ) : (
            <button
              type="button"
              disabled={!product.inStock || product.stockCount <= 0}
              onClick={() => onAdd?.(product)}
              aria-label={`Add ${product.name} to cart`}
              className="inline-flex items-center justify-center w-7 h-7 rounded-full transition-colors disabled:opacity-40 text-on-info-container hover:bg-info-container"
            >
              <span className="material-symbols-outlined text-[22px]" aria-hidden="true">
                add_circle_outline
              </span>
            </button>
          )
        ) : quantityInCart > 0 && onUpdateQty ? (
          <div className="inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 font-label text-label-sm bg-light-primary text-light-on-primary">
            <button
              type="button"
              onClick={() => onUpdateQty(product.id, -1)}
              aria-label={`Decrease quantity of ${product.name}`}
              className="w-4 h-4 flex items-center justify-center font-bold"
            >
              −
            </button>
            <span className="tabular-nums">{quantityInCart}</span>
            <button
              type="button"
              onClick={() => onScanRequest?.(product)}
              aria-label={`Scan barcode to add ${product.name}`}
              className="w-4 h-4 flex items-center justify-center"
            >
              <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                qr_code_scanner
              </span>
            </button>
          </div>
        ) : (
          <button
            type="button"
            disabled={!product.inStock || product.stockCount <= 0}
            onClick={() => onScanRequest?.(product)}
            aria-label={`Scan barcode to add ${product.name}`}
            className="inline-flex items-center gap-1 rounded-full bg-light-primary text-light-on-primary px-2.5 py-1 font-label text-[11px] font-semibold transition-colors hover:bg-light-primary-container disabled:opacity-40"
          >
            <span className="material-symbols-outlined text-[14px]" aria-hidden="true">
              qr_code_scanner
            </span>
            <span>Scan</span>
          </button>
        )}
      </div>
    </article>
  );
};

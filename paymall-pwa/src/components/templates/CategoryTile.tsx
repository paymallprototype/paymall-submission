import React from 'react';
import { Category, ShoppingMode } from '../../types/grocery';
import { CachedImage } from './CachedImage';

interface CategoryTileProps {
  category: Category;
  mode: ShoppingMode;
  selected?: boolean;
  onSelect?: (category: Category) => void;
}

export const CategoryTile: React.FC<CategoryTileProps> = ({
  category,
  mode,
  selected = false,
  onSelect,
}) => {
  const isOnlineMode = mode === 'online';
  const activeStyle = isOnlineMode
    ? 'bg-info-container border-on-info-container/40 text-on-info-container'
    : 'bg-light-primary border-success/30 text-light-on-primary';

  return (
    <button
      type="button"
      onClick={() => onSelect?.(category)}
      className={`flex flex-col items-center p-1.5 rounded-md border transition-colors ${
        selected
          ? activeStyle
          : 'bg-light-surface-container-lowest border-light-outline-variant text-light-on-surface hover:bg-light-surface-container-low'
      }`}
    >
      <CachedImage
        src={category.image}
        alt={category.name}
        className="w-10 h-10 rounded-sm object-cover mb-1"
      />
      <span className="font-label text-[11px] font-semibold leading-tight truncate max-w-full">
        {category.name}
      </span>
      <span className="font-body text-[10px] text-light-on-surface-variant truncate max-w-full">
        {isOnlineMode ? category.etaLabel : category.aisle}
      </span>
    </button>
  );
};

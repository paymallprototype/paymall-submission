import { CartItem, Product, ShoppingMode } from '../types/grocery';

export type ModeCarts = {
  instore: CartItem[];
  online: CartItem[];
};

export type AddCartSource = 'scan' | 'barcode' | 'browse';

export interface CartAddEvaluation {
  status: 'ok' | 'blocked_instore' | 'mart_conflict' | 'out_of_stock';
  existingMartId?: string;
  existingItemCount?: number;
}

export interface MartSwitchEvaluation {
  status: 'ok' | 'mart_conflict';
  existingMartId?: string;
  existingItemCount?: number;
}

export function evaluateMartSwitch(
  activeCart: CartItem[],
  targetMartId: string
): MartSwitchEvaluation {
  if (!targetMartId || activeCart.length === 0) {
    return { status: 'ok' };
  }

  const existingMartId = activeCart[0].martId;
  if (existingMartId && existingMartId !== targetMartId) {
    const existingItemCount = activeCart.reduce((sum, item) => sum + item.quantity, 0);
    return {
      status: 'mart_conflict',
      existingMartId,
      existingItemCount,
    };
  }

  return { status: 'ok' };
}

export function evaluateAddToCart(
  activeCart: CartItem[],
  product: Pick<Product, 'martId' | 'inStock' | 'stockCount'>,
  mode: ShoppingMode,
  source: AddCartSource
): CartAddEvaluation {
  if (!product.inStock || product.stockCount <= 0) {
    return { status: 'out_of_stock' };
  }

  if (mode === 'instore' && source === 'browse') {
    return { status: 'blocked_instore' };
  }

  if (activeCart.length > 0) {
    const existingMartId = activeCart[0].martId;
    if (existingMartId && existingMartId !== product.martId) {
      const existingItemCount = activeCart.reduce((sum, item) => sum + item.quantity, 0);
      return {
        status: 'mart_conflict',
        existingMartId,
        existingItemCount,
      };
    }
  }

  return { status: 'ok' };
}

export function upsertCartItem(
  items: CartItem[],
  product: Product,
  packOverride?: { label: string; price: number; mrp: number }
): CartItem[] {
  const effectiveWeight = packOverride?.label ?? product.weight;
  const effectivePrice = packOverride?.price ?? product.price;
  const effectiveMrp = packOverride?.mrp ?? product.mrp;

  const existingIdx = items.findIndex(
    (item) => item.productId === product.id && item.weight === effectiveWeight
  );

  if (existingIdx >= 0) {
    return items.map((item, idx) =>
      idx === existingIdx ? { ...item, quantity: item.quantity + 1 } : item
    );
  }

  return [
    ...items,
    {
      productId: product.id,
      martId: product.martId,
      name: product.name,
      image: product.image,
      weight: effectiveWeight,
      aisle: product.aisle,
      price: effectivePrice,
      mrp: effectiveMrp,
      quantity: 1,
    },
  ];
}

export function adjustCartItemQuantity(
  items: CartItem[],
  productId: string,
  delta: number,
  mode: ShoppingMode,
  source: AddCartSource = 'browse'
): { next: CartItem[]; blockedInstore: boolean } {
  if (delta > 0 && mode === 'instore' && source === 'browse') {
    return { next: items, blockedInstore: true };
  }
  const next = items
    .map((item) =>
      item.productId === productId ? { ...item, quantity: item.quantity + delta } : item
    )
    .filter((item) => item.quantity > 0);
  return { next, blockedInstore: false };
}

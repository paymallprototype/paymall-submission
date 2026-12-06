import {
  CartItem,
  Mart,
  OfferCoupon,
  Order,
  Product,
  ShoppingMode,
} from '../types/grocery';

export interface BillSummary {
  itemCount: number;
  unitCount: number;
  itemTotal: number;
  mrpTotal: number;
  mrpSavings: number;
  deliveryFee: number;
  couponDiscount: number;
  totalSavings: number;
  toPay: number;
}

export function calculateDiscountPercent(price: number, mrp: number): number {
  if (mrp <= 0 || price >= mrp) return 0;
  return Math.round(((mrp - price) / mrp) * 100);
}

export function calculateCouponDiscount(
  subtotal: number,
  deliveryFee: number,
  coupon: OfferCoupon | null
): { couponDiscount: number; effectiveDeliveryFee: number; reason?: string } {
  if (!coupon) {
    return { couponDiscount: 0, effectiveDeliveryFee: deliveryFee };
  }
  if (subtotal < coupon.minOrderAmount) {
    return {
      couponDiscount: 0,
      effectiveDeliveryFee: deliveryFee,
      reason: `Minimum order of ₹${coupon.minOrderAmount} required`,
    };
  }
  if (coupon.discountType === 'free_delivery') {
    return {
      couponDiscount: deliveryFee,
      effectiveDeliveryFee: 0,
    };
  }
  if (coupon.discountType === 'flat') {
    const discount = Math.min(subtotal, coupon.discountValue);
    return {
      couponDiscount: discount,
      effectiveDeliveryFee: deliveryFee,
    };
  }
  // percent
  const raw = Math.round((subtotal * coupon.discountValue) / 100);
  const capped = coupon.maxDiscount ? Math.min(raw, coupon.maxDiscount) : raw;
  return {
    couponDiscount: Math.min(subtotal, capped),
    effectiveDeliveryFee: deliveryFee,
  };
}

export function calculateCartSummary(
  items: CartItem[],
  mode: ShoppingMode,
  fulfillment: 'instore' | 'delivery' | 'takeaway',
  coupon: OfferCoupon | null
): BillSummary {
  const itemCount = items.length;
  const unitCount = items.reduce((sum, item) => sum + item.quantity, 0);
  const itemTotal = items.reduce((sum, item) => sum + item.price * item.quantity, 0);
  const mrpTotal = items.reduce((sum, item) => sum + item.mrp * item.quantity, 0);
  const mrpSavings = Math.max(0, mrpTotal - itemTotal);

  const baseDeliveryFee =
    mode === 'online' && fulfillment === 'delivery' && itemTotal > 0 && itemTotal < 199 ? 25 : 0;

  const { couponDiscount, effectiveDeliveryFee } = calculateCouponDiscount(
    itemTotal,
    baseDeliveryFee,
    coupon
  );

  const toPay = Math.max(0, itemTotal + effectiveDeliveryFee - (coupon?.discountType === 'free_delivery' ? 0 : couponDiscount));
  const totalSavings = mrpSavings + couponDiscount;

  return {
    itemCount,
    unitCount,
    itemTotal,
    mrpTotal,
    mrpSavings,
    deliveryFee: effectiveDeliveryFee,
    couponDiscount,
    totalSavings,
    toPay,
  };
}

export function filterMarts(
  marts: Mart[],
  mode: ShoppingMode,
  query: string,
  sortBy: 'rating' | 'discount' | 'default' = 'default'
): Mart[] {
  const q = query.trim().toLowerCase();
  const filtered = marts.filter((m) => {
    if (m.mode !== 'both' && m.mode !== mode) return false;
    if (!q) return true;
    return (
      m.name.toLowerCase().includes(q) ||
      m.locationLabel.toLowerCase().includes(q) ||
      m.highlightText.toLowerCase().includes(q)
    );
  });

  if (sortBy === 'rating') {
    return [...filtered].sort((a, b) => b.rating - a.rating);
  }
  if (sortBy === 'discount') {
    const parsePct = (s: string) => parseInt(s.replace(/\D/g, ''), 10) || 0;
    return [...filtered].sort((a, b) => parsePct(b.discountBadge) - parsePct(a.discountBadge));
  }
  return filtered;
}

export function filterProducts(
  products: Product[],
  martId: string | null,
  categoryId: string | null,
  query: string,
  sortBy: 'default' | 'price_asc' | 'price_desc' | 'discount' = 'default'
): Product[] {
  const q = query.trim().toLowerCase();
  const filtered = products.filter((p) => {
    if (martId && p.martId !== martId) return false;
    if (categoryId && categoryId !== 'all' && p.categoryId !== categoryId) return false;
    if (!q) return true;
    return (
      p.name.toLowerCase().includes(q) ||
      p.brand.toLowerCase().includes(q) ||
      p.barcode.toLowerCase().includes(q) ||
      p.productType.toLowerCase().includes(q)
    );
  });

  if (sortBy === 'price_asc') {
    return [...filtered].sort((a, b) => a.price - b.price);
  }
  if (sortBy === 'price_desc') {
    return [...filtered].sort((a, b) => b.price - a.price);
  }
  if (sortBy === 'discount') {
    return [...filtered].sort(
      (a, b) => calculateDiscountPercent(b.price, b.mrp) - calculateDiscountPercent(a.price, a.mrp)
    );
  }
  return filtered;
}

export function decodeBarcodeToNumber(rawCode: string): string {
  const trimmed = rawCode.trim();
  if (!trimmed) return '';
  const digitsOnly = trimmed.replace(/\D/g, '');
  if (digitsOnly.length > 0 && digitsOnly.length >= trimmed.replace(/[\s-]/g, '').length) {
    return digitsOnly;
  }
  return digitsOnly.length >= 6 ? digitsOnly : trimmed;
}

export function getBarcodeCandidates(rawCode: string): string[] {
  const trimmed = rawCode.trim();
  if (!trimmed) return [];

  const candidates = new Set<string>([trimmed]);
  const numeric = decodeBarcodeToNumber(trimmed);
  if (numeric) {
    candidates.add(numeric);
  }

  if (/^\d+$/.test(numeric)) {
    if (numeric.length === 13 && numeric.startsWith('0')) {
      candidates.add(numeric.slice(1));
    } else if (numeric.length === 12) {
      candidates.add(`0${numeric}`);
    }
  }

  return Array.from(candidates);
}

export function findProductByBarcode(products: Product[], rawCode: string): Product | undefined {
  const candidates = getBarcodeCandidates(rawCode);
  if (candidates.length === 0) return undefined;

  for (const candidate of candidates) {
    const exact = products.find((p) => p.barcode.trim() === candidate);
    if (exact) return exact;
  }

  const candidateSet = new Set(candidates);
  return products.find((p) => {
    const prodNumeric = decodeBarcodeToNumber(p.barcode);
    return prodNumeric !== '' && candidateSet.has(prodNumeric);
  });
}

export function filterOrders(
  orders: Order[],
  modeFilter: 'all' | ShoppingMode,
  query: string
): Order[] {
  const q = query.trim().toLowerCase();
  return orders.filter((o) => {
    if (modeFilter !== 'all' && o.mode !== modeFilter) return false;
    if (!q) return true;
    return (
      o.id.toLowerCase().includes(q) ||
      o.martName.toLowerCase().includes(q) ||
      o.orderCode.toLowerCase().includes(q)
    );
  });
}

export function groupOrdersByDate(orders: Order[]): Array<{ dateGroup: string; orders: Order[] }> {
  const groups = new Map<string, Order[]>();
  for (const order of orders) {
    const existing = groups.get(order.dateGroup) ?? [];
    existing.push(order);
    groups.set(order.dateGroup, existing);
  }
  return Array.from(groups.entries()).map(([dateGroup, list]) => ({
    dateGroup,
    orders: list,
  }));
}

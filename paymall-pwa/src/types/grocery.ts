export type ShoppingMode = 'instore' | 'online';

export type FulfillmentType = 'instore' | 'delivery' | 'takeaway';

export interface Mart {
  id: string;
  name: string;
  mode: ShoppingMode | 'both';
  image: string;
  rating: number;
  reviewCountLabel: string;
  distanceKm?: string;
  etaLabel: string;
  discountBadge: string;
  discountSubLabel?: string;
  highlightText: string;
  highlightIcon: string;
  isOpen: boolean;
  aisleRange?: string;
  locationLabel: string;
  phone?: string | null;
  isLive?: boolean;
}

export interface Category {
  id: string;
  name: string;
  image: string;
  aisle: string;
  etaLabel: string;
  mode: ShoppingMode | 'both';
}

export interface PackOption {
  label: string;
  price: number;
  mrp: number;
  unitPriceLabel: string;
  badge?: string;
}

export interface Product {
  id: string;
  martId: string;
  categoryId: string;
  name: string;
  brand: string;
  weight: string;
  price: number;
  mrp: number;
  unitPriceLabel: string;
  image: string;
  barcode: string;
  aisle: string;
  sectionName: string;
  stockCount: number;
  hasExactStock?: boolean;
  inStock: boolean;
  mode: ShoppingMode | 'both';
  etaLabel: string;
  productType: string;
  ingredients: string;
  storeOfferText?: string;
  storeOfferBadge?: string;
  packOptions?: PackOption[];
  costPrice?: number | null;
  lowStockLevel?: number;
  isLowStock?: boolean;
  isLive?: boolean;
}

export interface OfferCoupon {
  id: string;
  code: string;
  title: string;
  subtitle: string;
  badgeLabel: string;
  discountType: 'percent' | 'flat' | 'free_delivery';
  discountValue: number;
  maxDiscount?: number;
  minOrderAmount: number;
  gradient: string;
  icon: string;
  category: 'Flash Sales' | 'Coupons' | 'Vouchers' | 'Partner Ads';
  mode: ShoppingMode | 'both';
  claimed?: boolean;
}

export interface PromoBanner {
  id: string;
  mode: ShoppingMode | 'both';
  placement: 'home' | 'mart' | 'offers' | 'ad';
  title: string;
  subtitle: string;
  ctaLabel: string;
  badgeTop?: string;
  badgeBottom?: string;
  image: string;
  targetMartId?: string;
  promoCode?: string;
}

export interface CartItem {
  productId: string;
  martId: string;
  name: string;
  image: string;
  weight: string;
  aisle: string;
  price: number;
  mrp: number;
  quantity: number;
}

export interface OrderItem {
  productId: string;
  name: string;
  image: string;
  weight: string;
  quantity: number;
  unitPrice: number;
  unitMrp: number;
}

export type OrderStatus =
  | 'Pending'
  | 'Paid'
  | 'Completed'
  | 'Cancelled'
  | 'Refunded'
  | 'Delivering'
  | 'Delivered'
  | 'Exited'
  | 'Picked Up';

export interface Order {
  id: string;
  orderCode: string;
  martId: string;
  martName: string;
  martImage: string;
  mode: ShoppingMode;
  fulfillment: FulfillmentType;
  status: OrderStatus;
  statusBadgePrimary: string;
  statusBadgeSecondary: string;
  dateGroup: string;
  dateDisplay: string;
  timeDisplay: string;
  deliveryAddress?: string;
  paymentMethod: string;
  transactionId?: string;
  totalPaid: number;
  totalSavings: number;
  items: OrderItem[];
  createdAt: string;
  expiresAt?: string | null;
  paidAt?: string | null;
  cancelReason?: string | null;
  isLive?: boolean;
}

export interface Address {
  id: string;
  label: string;
  fullAddress: string;
  isDefault: boolean;
}

export interface UserProfile {
  name: string;
  phone: string;
  email: string;
  memberSince: string;
  verified: boolean;
  walletBalance: number;
  savedCardsCount: number;
  locationLabel: string;
  addresses: Address[];
}

export interface GroceryDatabase {
  marts: Mart[];
  categories: Category[];
  products: Product[];
  offers: OfferCoupon[];
  banners: PromoBanner[];
  orders: Order[];
  profile: UserProfile;
  version: number;
  lastSyncedAt: string;
}

export type SyncMutationType =
  | 'UPSERT_MART'
  | 'DELETE_MART'
  | 'UPSERT_CATEGORY'
  | 'DELETE_CATEGORY'
  | 'UPSERT_PRODUCT'
  | 'DELETE_PRODUCT'
  | 'UPSERT_OFFER'
  | 'DELETE_OFFER'
  | 'PLACE_ORDER'
  | 'UPDATE_PROFILE';

export interface SyncMutation {
  mutationId: string;
  type: SyncMutationType;
  payload: unknown;
  createdAt: string;
  attempts: number;
  lastError?: string;
}

export interface AnalyzedImageResult {
  productName: string;
  brand: string;
  categorySuggestion: string;
  estimatedWeight: string;
  estimatedPriceInr: number;
  estimatedMrpInr: number;
  detectedBarcode: string;
  description: string;
  nutritionOrIngredients: string;
  confidence: 'high' | 'medium' | 'low';
  matchedProductId?: string | null;
}

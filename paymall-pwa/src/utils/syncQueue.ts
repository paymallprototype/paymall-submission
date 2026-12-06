import {
  Category,
  GroceryDatabase,
  Mart,
  OfferCoupon,
  Order,
  Product,
  SyncMutation,
  SyncMutationType,
  UserProfile,
} from '../types/grocery';

export function createMutation(
  type: SyncMutationType,
  payload: unknown,
  idPrefix = 'mut'
): SyncMutation {
  return {
    mutationId: `${idPrefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    type,
    payload,
    createdAt: new Date().toISOString(),
    attempts: 0,
  };
}

export function applyOptimisticMutation(
  db: GroceryDatabase,
  mutation: SyncMutation
): GroceryDatabase {
  const next: GroceryDatabase = {
    ...db,
    marts: [...db.marts],
    categories: [...db.categories],
    products: [...db.products],
    offers: [...db.offers],
    orders: [...db.orders],
    version: db.version + 1,
  };

  switch (mutation.type) {
    case 'UPSERT_MART': {
      const mart = mutation.payload as Mart;
      const idx = next.marts.findIndex((m) => m.id === mart.id);
      if (idx >= 0) next.marts[idx] = mart;
      else next.marts.unshift(mart);
      break;
    }
    case 'DELETE_MART': {
      const { id } = mutation.payload as { id: string };
      next.marts = next.marts.filter((m) => m.id !== id);
      break;
    }
    case 'UPSERT_CATEGORY': {
      const cat = mutation.payload as Category;
      const idx = next.categories.findIndex((c) => c.id === cat.id);
      if (idx >= 0) next.categories[idx] = cat;
      else next.categories.push(cat);
      break;
    }
    case 'DELETE_CATEGORY': {
      const { id } = mutation.payload as { id: string };
      next.categories = next.categories.filter((c) => c.id !== id);
      break;
    }
    case 'UPSERT_PRODUCT': {
      const product = mutation.payload as Product;
      const idx = next.products.findIndex((p) => p.id === product.id);
      if (idx >= 0) next.products[idx] = product;
      else next.products.unshift(product);
      break;
    }
    case 'DELETE_PRODUCT': {
      const { id } = mutation.payload as { id: string };
      next.products = next.products.filter((p) => p.id !== id);
      break;
    }
    case 'UPSERT_OFFER': {
      const offer = mutation.payload as OfferCoupon;
      const idx = next.offers.findIndex((o) => o.id === offer.id);
      if (idx >= 0) next.offers[idx] = offer;
      else next.offers.unshift(offer);
      break;
    }
    case 'DELETE_OFFER': {
      const { id } = mutation.payload as { id: string };
      next.offers = next.offers.filter((o) => o.id !== id);
      break;
    }
    case 'PLACE_ORDER': {
      const order = mutation.payload as Order;
      if (!next.orders.some((o) => o.id === order.id)) {
        next.orders.unshift(order);
        next.products = next.products.map((p) => {
          const ordered = order.items.find((item) => item.productId === p.id);
          if (!ordered) return p;
          const remaining = Math.max(0, p.stockCount - ordered.quantity);
          return {
            ...p,
            stockCount: remaining,
            inStock: remaining > 0,
          };
        });
      }
      break;
    }
    case 'UPDATE_PROFILE': {
      next.profile = mutation.payload as UserProfile;
      break;
    }
  }

  return next;
}

export function enqueueMutation(
  queue: SyncMutation[],
  mutation: SyncMutation
): SyncMutation[] {
  // Deduplicate rapid updates to the same entity ID where safe
  if (
    mutation.type === 'UPSERT_PRODUCT' ||
    mutation.type === 'UPSERT_MART' ||
    mutation.type === 'UPSERT_CATEGORY' ||
    mutation.type === 'UPSERT_OFFER'
  ) {
    const entityId = (mutation.payload as { id?: string })?.id;
    if (entityId) {
      const filtered = queue.filter(
        (m) => !(m.type === mutation.type && (m.payload as { id?: string })?.id === entityId)
      );
      return [...filtered, mutation];
    }
  }
  return [...queue, mutation];
}

export function reconcileWithServer(
  serverDb: GroceryDatabase,
  pendingQueue: SyncMutation[]
): GroceryDatabase {
  return pendingQueue.reduce(
    (acc, mut) => applyOptimisticMutation(acc, mut),
    serverDb
  );
}

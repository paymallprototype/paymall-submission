import assert from 'node:assert/strict';
import test from 'node:test';
import { Product } from '../types/grocery';
import {
  adjustCartItemQuantity,
  evaluateAddToCart,
  evaluateMartSwitch,
  ModeCarts,
  upsertCartItem,
} from './cartRules';

function makeProduct(overrides: Partial<Product> = {}): Product {
  return {
    id: 'prod-1',
    martId: 'mart-a',
    categoryId: 'cat-snacks',
    name: 'Kurkure',
    brand: 'PepsiCo',
    weight: '60g',
    price: 20,
    mrp: 25,
    unitPriceLabel: '₹20 / 60g',
    image: '/kurkure.jpg',
    barcode: '8901491101813',
    aisle: 'Aisle 3',
    sectionName: 'Snacks',
    stockCount: 10,
    inStock: true,
    mode: 'both',
    etaLabel: '20 min',
    productType: 'Snacks',
    ingredients: 'Corn',
    ...overrides,
  };
}

test('in-store and online carts remain completely independent', () => {
  const carts: ModeCarts = { instore: [], online: [] };
  const prod = makeProduct();

  carts.instore = upsertCartItem(carts.instore, prod);
  assert.equal(carts.instore.length, 1);
  assert.equal(carts.online.length, 0);

  carts.online = upsertCartItem(carts.online, makeProduct({ id: 'prod-2', martId: 'mart-b' }));
  assert.equal(carts.instore.length, 1);
  assert.equal(carts.instore[0].productId, 'prod-1');
  assert.equal(carts.online.length, 1);
  assert.equal(carts.online[0].productId, 'prod-2');
});

test('evaluateAddToCart blocks direct browse adds in in-store mode but allows barcode/scan', () => {
  const prod = makeProduct();
  assert.equal(evaluateAddToCart([], prod, 'instore', 'browse').status, 'blocked_instore');
  assert.equal(evaluateAddToCart([], prod, 'instore', 'scan').status, 'ok');
  assert.equal(evaluateAddToCart([], prod, 'instore', 'barcode').status, 'ok');
  assert.equal(evaluateAddToCart([], prod, 'online', 'browse').status, 'ok');
});

test('evaluateAddToCart detects active cart conflict when switching to a different mart', () => {
  const prodA = makeProduct({ id: 'prod-a', martId: 'mart-a' });
  const prodB = makeProduct({ id: 'prod-b', martId: 'mart-b' });

  const cartWithMartA = upsertCartItem([], prodA);
  const sameMartResult = evaluateAddToCart(
    cartWithMartA,
    makeProduct({ id: 'prod-a2', martId: 'mart-a' }),
    'online',
    'browse'
  );
  assert.equal(sameMartResult.status, 'ok');

  const conflictResult = evaluateAddToCart(cartWithMartA, prodB, 'online', 'browse');
  assert.equal(conflictResult.status, 'mart_conflict');
  assert.equal(conflictResult.existingMartId, 'mart-a');
  assert.equal(conflictResult.existingItemCount, 1);
});

test('evaluateMartSwitch detects active cart conflict when choosing a different mart', () => {
  const prodA = makeProduct({ id: 'prod-a', martId: 'mart-a' });
  const cartWithMartA = upsertCartItem([], prodA);

  assert.equal(evaluateMartSwitch([], 'mart-b').status, 'ok');
  assert.equal(evaluateMartSwitch(cartWithMartA, 'mart-a').status, 'ok');

  const conflict = evaluateMartSwitch(cartWithMartA, 'mart-b');
  assert.equal(conflict.status, 'mart_conflict');
  assert.equal(conflict.existingMartId, 'mart-a');
  assert.equal(conflict.existingItemCount, 1);
});

test('adjustCartItemQuantity allows decrementing in instore mode but blocks direct browse increment', () => {
  const cart = upsertCartItem([], makeProduct());
  const incBlocked = adjustCartItemQuantity(cart, 'prod-1', 1, 'instore', 'browse');
  assert.equal(incBlocked.blockedInstore, true);
  assert.equal(incBlocked.next[0].quantity, 1);

  const incScan = adjustCartItemQuantity(cart, 'prod-1', 1, 'instore', 'barcode');
  assert.equal(incScan.blockedInstore, false);
  assert.equal(incScan.next[0].quantity, 2);

  const decInstore = adjustCartItemQuantity(incScan.next, 'prod-1', -1, 'instore', 'browse');
  assert.equal(decInstore.blockedInstore, false);
  assert.equal(decInstore.next[0].quantity, 1);
});

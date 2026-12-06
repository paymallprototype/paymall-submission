import test from 'node:test';
import assert from 'node:assert/strict';
import { INITIAL_DATABASE } from '../data/seedData';
import {
  calculateCartSummary,
  calculateCouponDiscount,
  calculateDiscountPercent,
  decodeBarcodeToNumber,
  filterMarts,
  filterOrders,
  filterProducts,
  findProductByBarcode,
  groupOrdersByDate,
} from './commerce';

test('calculateDiscountPercent computes accurate percentage savings', () => {
  assert.equal(calculateDiscountPercent(99, 129), 23);
  assert.equal(calculateDiscountPercent(20, 25), 20);
  assert.equal(calculateDiscountPercent(100, 100), 0);
  assert.equal(calculateDiscountPercent(120, 100), 0);
});

test('calculateCartSummary computes totals, MRP savings, delivery fee, and coupon discounts', () => {
  const items = [
    {
      productId: 'prod-apples',
      martId: 'mart-quickbasket',
      name: 'Fresh Red Apples',
      image: '',
      weight: '1 kg',
      aisle: 'Aisle 1',
      price: 99,
      mrp: 129,
      quantity: 1,
    },
    {
      productId: 'prod-bananas',
      martId: 'mart-quickbasket',
      name: 'Yellow Bananas',
      image: '',
      weight: '6 Pcs',
      aisle: 'Aisle 1',
      price: 55,
      mrp: 70,
      quantity: 1,
    },
  ];

  // Subtotal = 154 (< 199, so delivery fee 25 applies online)
  const noCoupon = calculateCartSummary(items, 'online', 'delivery', null);
  assert.equal(noCoupon.itemTotal, 154);
  assert.equal(noCoupon.mrpSavings, 45);
  assert.equal(noCoupon.deliveryFee, 25);
  assert.equal(noCoupon.toPay, 179);

  // With FREEDEL coupon
  const freeDel = INITIAL_DATABASE.offers.find((o) => o.code === 'FREEDEL')!;
  const withFreeDel = calculateCartSummary(items, 'online', 'delivery', freeDel);
  assert.equal(withFreeDel.deliveryFee, 0);
  assert.equal(withFreeDel.toPay, 154);
  assert.equal(withFreeDel.totalSavings, 70);

  // With ONLINE20 coupon (20% of 154 = 31)
  const online20 = INITIAL_DATABASE.offers.find((o) => o.code === 'ONLINE20')!;
  const withOnline20 = calculateCartSummary(items, 'instore', 'instore', online20);
  assert.equal(withOnline20.couponDiscount, 31);
  assert.equal(withOnline20.toPay, 123);
});

test('calculateCouponDiscount enforces minimum order amount', () => {
  const fresh100 = INITIAL_DATABASE.offers.find((o) => o.code === 'FRESH100')!;
  const res = calculateCouponDiscount(200, 0, fresh100);
  assert.equal(res.couponDiscount, 0);
  assert.ok(res.reason?.includes('599'));
});

test('filterMarts and filterProducts filter by mode, mart, category, and search query', () => {
  const instoreMarts = filterMarts(INITIAL_DATABASE.marts, 'instore', '');
  assert.equal(instoreMarts.length, 4);

  const onlineMarts = filterMarts(INITIAL_DATABASE.marts, 'online', 'quick');
  assert.equal(onlineMarts.length, 1);
  assert.equal(onlineMarts[0].id, 'mart-quickbasket');

  const snacks = filterProducts(INITIAL_DATABASE.products, 'mart-fresh', 'cat-snacks', 'kurkure');
  assert.equal(snacks.length, 1);
  assert.equal(snacks[0].id, 'prod-kurkure');
});

test('findProductByBarcode locates matching product by barcode', () => {
  const found = findProductByBarcode(INITIAL_DATABASE.products, '8901491101813');
  assert.ok(found);
  assert.equal(found.name, 'Kurkure Masala Munch');
  assert.equal(findProductByBarcode(INITIAL_DATABASE.products, ' 8901-491-101813 ')?.id, 'prod-kurkure');
  assert.equal(findProductByBarcode(INITIAL_DATABASE.products, '0000000'), undefined);
});

test('decodeBarcodeToNumber extracts numeric barcode values while preserving store QR text', () => {
  assert.equal(decodeBarcodeToNumber(' 8901491-101813 \n'), '8901491101813');
  assert.equal(decodeBarcodeToNumber('mart-fresh'), 'mart-fresh');

  const upcProduct = {
    ...INITIAL_DATABASE.products[0],
    id: 'prod-upc',
    barcode: '123456789012',
  };
  assert.equal(findProductByBarcode([upcProduct], '0123456789012')?.id, 'prod-upc');
});

test('filterOrders and groupOrdersByDate organize orders accurately', () => {
  const instoreOrders = filterOrders(INITIAL_DATABASE.orders, 'instore', '');
  assert.equal(instoreOrders.length, 2);
  const grouped = groupOrdersByDate(INITIAL_DATABASE.orders);
  assert.equal(grouped.length, 2);
  assert.equal(grouped[0].dateGroup, 'Sat, Apr 11 2026');
});

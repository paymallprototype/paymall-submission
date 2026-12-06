import test from 'node:test';
import assert from 'node:assert/strict';
import { INITIAL_DATABASE } from '../data/seedData';
import {
  applyOptimisticMutation,
  createMutation,
  enqueueMutation,
  reconcileWithServer,
} from './syncQueue';

test('applyOptimisticMutation adds new product and decrements stock on order', () => {
  const mut = createMutation('UPSERT_PRODUCT', {
    ...INITIAL_DATABASE.products[0],
    id: 'prod-avocado',
    name: 'Organic Avocado',
    price: 149,
    mrp: 180,
    stockCount: 10,
  });

  const updated = applyOptimisticMutation(INITIAL_DATABASE, mut);
  assert.equal(updated.products[0].id, 'prod-avocado');
  assert.equal(updated.version, INITIAL_DATABASE.version + 1);

  const orderMut = createMutation('PLACE_ORDER', {
    id: 'ORD-TEST-1',
    orderCode: 'TST1',
    martId: 'mart-fresh',
    martName: 'Fresh Mart',
    martImage: '',
    mode: 'instore',
    fulfillment: 'instore',
    status: 'Exited',
    statusBadgePrimary: 'Paid',
    statusBadgeSecondary: 'Exited',
    dateGroup: 'Sat, Apr 11 2026',
    dateDisplay: 'Apr 11, 2026',
    timeDisplay: '12:00 PM',
    paymentMethod: 'UPI',
    totalPaid: 298,
    totalSavings: 62,
    createdAt: '2026-04-11T12:00:00.000Z',
    items: [
      {
        productId: 'prod-avocado',
        name: 'Organic Avocado',
        image: '',
        weight: '2 Pcs',
        quantity: 2,
        unitPrice: 149,
        unitMrp: 180,
      },
    ],
  });

  const afterOrder = applyOptimisticMutation(updated, orderMut);
  assert.equal(afterOrder.orders[0].id, 'ORD-TEST-1');
  assert.equal(afterOrder.products.find((p) => p.id === 'prod-avocado')?.stockCount, 8);
});

test('enqueueMutation deduplicates repeated upserts for the same entity id', () => {
  const m1 = createMutation('UPSERT_PRODUCT', {
    ...INITIAL_DATABASE.products[0],
    id: 'prod-new',
    price: 100,
  });
  const m2 = createMutation('UPSERT_PRODUCT', {
    ...INITIAL_DATABASE.products[0],
    id: 'prod-new',
    price: 120,
  });

  const q1 = enqueueMutation([], m1);
  const q2 = enqueueMutation(q1, m2);
  assert.equal(q2.length, 1);
  assert.equal((q2[0].payload as { price: number }).price, 120);
});

test('reconcileWithServer replays pending offline mutations on top of server database', () => {
  const offlineAdd = createMutation('UPSERT_MART', {
    ...INITIAL_DATABASE.marts[0],
    id: 'mart-offline-new',
    name: 'Offline Test Mart',
  });
  const reconciled = reconcileWithServer(INITIAL_DATABASE, [offlineAdd]);
  assert.ok(reconciled.marts.some((m) => m.id === 'mart-offline-new'));
});

import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildLocalApiUrl,
  cancelShopOrder,
  checkoutShopCart,
  clearShopCart,
  completeMockPayment,
  fetchPaymentStatus,
  fetchShopCart,
  fetchShopOrderDetail,
  fetchShopOrders,
  isUuid,
  mapApiFulfilmentToApp,
  mapApiOrderLinesToOrderItems,
  mapApiOrderToOrder,
  mapApiStatusToOrderStatus,
  mapAppFulfilmentToApi,
  setShopCartItem,
  startOrderPayment,
} from './checkoutApi';

test('isUuid validates UUID v4 strings cleanly', () => {
  assert.equal(isUuid('6e6e8f24-39e2-4a2b-8f12-9cd7b71a4321'), true);
  assert.equal(isUuid('mart-fresh'), false);
  assert.equal(isUuid(null), false);
});

test('mapAppFulfilmentToApi converts PayMall modes to backend fulfilment_type values', () => {
  assert.equal(mapAppFulfilmentToApi('instore', 'instore'), 'in_store');
  assert.equal(mapAppFulfilmentToApi('online', 'takeaway'), 'pickup');
  assert.equal(mapAppFulfilmentToApi('online', 'delivery'), 'delivery');
});

test('mapApiFulfilmentToApp maps backend fulfilment_type back into UI mode & fulfillment', () => {
  assert.deepEqual(mapApiFulfilmentToApp('in_store'), { mode: 'instore', fulfillment: 'instore' });
  assert.deepEqual(mapApiFulfilmentToApp('pickup'), { mode: 'online', fulfillment: 'takeaway' });
  assert.deepEqual(mapApiFulfilmentToApp('delivery'), { mode: 'online', fulfillment: 'delivery' });
});

test('mapApiStatusToOrderStatus maps pending, paid, completed, cancelled, refunded', () => {
  assert.equal(mapApiStatusToOrderStatus('pending', 'instore').status, 'Pending');
  assert.equal(mapApiStatusToOrderStatus('paid', 'takeaway').badgeSecondary, 'Ready for Pickup');
  assert.equal(mapApiStatusToOrderStatus('completed', 'takeaway').status, 'Picked Up');
  assert.equal(mapApiStatusToOrderStatus('cancelled', 'instore').status, 'Cancelled');
  assert.equal(mapApiStatusToOrderStatus('refunded', 'delivery').status, 'Refunded');
});

test('mapApiOrderToOrder and mapApiOrderLinesToOrderItems transform API responses accurately', () => {
  const items = mapApiOrderLinesToOrderItems([
    { quantity: 2, unit_price: 45, products: { name: 'Maggi Noodles', unit: 'pack' } },
  ]);
  const order = mapApiOrderToOrder(
    {
      order_id: '7d1a3d02-1111-4444-8888-aaaaaaaaaaaa',
      order_number: 1042,
      store_id: '2a1a3d02-1111-4444-8888-bbbbbbbbbbbb',
      status: 'pending',
      total_amount: 90,
      fulfilment_type: 'pickup',
      pickup_at: null,
      expires_at: '2026-12-06T12:00:00Z',
      created_at: '2026-12-06T11:45:00Z',
      paid_at: null,
      cancel_reason: null,
      stores: { name: 'Sunrise Mart' },
    },
    { items }
  );

  assert.equal(order.id, '7d1a3d02-1111-4444-8888-aaaaaaaaaaaa');
  assert.equal(order.orderCode, '1042');
  assert.equal(order.martName, 'Sunrise Mart');
  assert.equal(order.status, 'Pending');
  assert.equal(order.mode, 'online');
  assert.equal(order.fulfillment, 'takeaway');
  assert.equal(order.totalPaid, 90);
  assert.equal(order.items.length, 1);
  assert.equal(order.items[0].name, 'Maggi Noodles');
  assert.equal(order.isLive, true);
});

test('buildLocalApiUrl normalizes paths to relative /api/* Express routes', () => {
  assert.equal(buildLocalApiUrl('shop/cart/items'), '/api/shop/cart/items');
  assert.equal(buildLocalApiUrl('/shop/checkout'), '/api/shop/checkout');
  assert.equal(buildLocalApiUrl('/api/payments/start'), '/api/payments/start');
});

test('cart, order, and payment APIs call relative Express /api/* routes and never Supabase Edge Functions', async () => {
  const originalFetch = globalThis.fetch;
  const calls: Array<{ url: string; method: string; body?: string }> = [];

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input.toString();
    calls.push({
      url,
      method: init?.method ?? 'GET',
      body: typeof init?.body === 'string' ? init.body : undefined,
    });
    return new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }) as typeof fetch;

  try {
    await setShopCartItem({ store_id: 'mart-fresh', product_id: 'prod-kurkure', quantity: 2 });
    await fetchShopCart('mart-fresh');
    await clearShopCart('mart-fresh');
    await checkoutShopCart({ store_id: 'mart-fresh', fulfilment_type: 'in_store' });
    await fetchShopOrders();
    await fetchShopOrderDetail('ord-123');
    await cancelShopOrder('ord-123', 'Changed mind');
    await startOrderPayment('ord-123');
    await completeMockPayment({ transaction_id: 'TXN_1', outcome: 'success', amount: 45 });
    await fetchPaymentStatus('ord-123');

    assert.deepEqual(
      calls.map((c) => `${c.method} ${c.url}`),
      [
        'PUT /api/shop/cart/items',
        'GET /api/shop/cart?store_id=mart-fresh',
        'DELETE /api/shop/cart?store_id=mart-fresh',
        'POST /api/shop/checkout',
        'GET /api/shop/orders',
        'GET /api/shop/orders/ord-123',
        'POST /api/shop/orders/ord-123/cancel',
        'POST /api/payments/start',
        'POST /api/payments/mock/complete',
        'GET /api/payments/status?order_id=ord-123',
      ]
    );

    for (const c of calls) {
      assert.equal(c.url.startsWith('/api/'), true);
      assert.equal(c.url.includes('/functions/v1/'), false);
    }
  } finally {
    globalThis.fetch = originalFetch;
  }
});


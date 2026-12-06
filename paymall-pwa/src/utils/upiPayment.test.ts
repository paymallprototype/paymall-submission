import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildQrServerUrl,
  buildUpiPaymentUri,
  formatUpiAmount,
  generateTransactionRefId,
} from './upiPayment';

test('formatUpiAmount formats positive INR amounts to two decimals and guards invalid inputs', () => {
  assert.equal(formatUpiAmount(149), '149.00');
  assert.equal(formatUpiAmount(99.5), '99.50');
  assert.equal(formatUpiAmount(-10), '0.00');
  assert.equal(formatUpiAmount(Number.NaN), '0.00');
});

test('buildUpiPaymentUri produces standard UPI deep link for PayMall', () => {
  const uri = buildUpiPaymentUri(245.5);
  assert.equal(uri, 'upi://pay?pa=paymall@upi&pn=PayMall&am=245.50&cu=INR');
});

test('buildQrServerUrl encodes UPI URI into qrserver image endpoint', () => {
  const uri = buildUpiPaymentUri(100);
  const qrUrl = buildQrServerUrl(uri, 220);
  assert.ok(qrUrl.startsWith('https://api.qrserver.com/v1/create-qr-code/'));
  assert.ok(qrUrl.includes('size=220x220'));
  const parsed = new URL(qrUrl);
  assert.equal(parsed.searchParams.get('data'), uri);
});

test('generateTransactionRefId generates unique TXN_ prefixed reference IDs', () => {
  const id1 = generateTransactionRefId(1700000000000, 'abc123');
  assert.equal(id1, `TXN_${(1700000000000).toString(36).toUpperCase()}_ABC123`);
  const id2 = generateTransactionRefId();
  const id3 = generateTransactionRefId();
  assert.ok(id2.startsWith('TXN_'));
  assert.ok(id3.startsWith('TXN_'));
  assert.notEqual(id2, id3);
});

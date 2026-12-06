import test from 'node:test';
import assert from 'node:assert/strict';
import { filterProducts } from '../utils/commerce';
import {
  deriveCategoriesFromProducts,
  mapCatalogItemToProduct,
  mapShopProductToProduct,
  mapShopStoreToMart,
  slugifyCategoryId,
} from './shopApi';

test('slugifyCategoryId normalizes store categories cleanly', () => {
  assert.equal(slugifyCategoryId('Fresh Fruits'), 'cat-fruits');
  assert.equal(slugifyCategoryId('Snacks & Biscuits'), 'cat-snacks');
  assert.equal(slugifyCategoryId('Dairy & Eggs'), 'cat-dairy');
  assert.equal(slugifyCategoryId('Bakery'), 'cat-bakery');
  assert.notEqual(slugifyCategoryId('Dairy'), slugifyCategoryId('Bakery'));
  assert.equal(slugifyCategoryId('Soft Drinks'), 'cat-drinks');
  assert.equal(slugifyCategoryId('Personal Care'), 'cat-care');
  assert.equal(slugifyCategoryId('Spices & Masala'), 'cat-spices-masala');
});

test('mapShopStoreToMart transforms /shop/stores response into Mart model', () => {
  const mart = mapShopStoreToMart(
    {
      store_id: '11111111-1111-1111-1111-111111111111',
      name: 'Sunrise Kirana',
      address: 'Baner, Pune',
      phone: '9876543210',
      image_url: null,
    },
    0
  );

  assert.equal(mart.id, '11111111-1111-1111-1111-111111111111');
  assert.equal(mart.name, 'Sunrise Kirana');
  assert.equal(mart.mode, 'both');
  assert.equal(mart.locationLabel, 'Baner, Pune');
  assert.equal(mart.isLive, true);
  assert.ok(mart.image.length > 0);
});

test('mapShopProductToProduct and mapCatalogItemToProduct map live Edge Function fields accurately', () => {
  const storeId = '11111111-1111-1111-1111-111111111111';
  const shopProd = mapShopProductToProduct(
    {
      product_id: '22222222-2222-2222-2222-222222222222',
      name: 'Parle-G Biscuit',
      barcode: '9000000000100',
      category: 'Biscuits',
      unit: 'pcs',
      image_url: 'https://example.com/parleg.jpg',
      price: 10,
      in_stock: true,
    },
    storeId
  );

  assert.equal(shopProd.id, '22222222-2222-2222-2222-222222222222');
  assert.equal(shopProd.martId, storeId);
  assert.equal(shopProd.price, 10);
  assert.equal(shopProd.mrp, 10);
  assert.equal(shopProd.inStock, true);
  assert.equal(shopProd.image, 'https://example.com/parleg.jpg');
  assert.equal(shopProd.isLive, true);
  assert.equal(shopProd.ingredients.includes('9000000000100'), false);

  const catProd = mapCatalogItemToProduct(
    {
      product_id: '22222222-2222-2222-2222-222222222222',
      name: 'Parle-G Biscuit',
      barcode: '9000000000100',
      category: 'Biscuits',
      unit: 'pcs',
      image_url: null,
      price: 10,
      cost_price: 8,
      quantity: 3,
      low_stock_level: 10,
      low_stock: true,
      updated_at: '2026-12-05T08:00:00Z',
    },
    storeId
  );

  assert.equal(catProd.stockCount, 3);
  assert.equal(catProd.costPrice, 8);
  assert.equal(catProd.lowStockLevel, 10);
  assert.equal(catProd.isLowStock, true);
  assert.equal(catProd.inStock, true);
  assert.equal(catProd.ingredients.includes('9000000000100'), false);

  const categories = deriveCategoriesFromProducts([shopProd, catProd]);
  assert.equal(categories.length, 1);
  assert.equal(categories[0].name, 'Biscuits');
});

test('deriveCategoriesFromProducts and filterProducts keep Dairy separate from Bakery', () => {
  const storeId = '11111111-1111-1111-1111-111111111111';
  const dairyProd = mapShopProductToProduct(
    {
      product_id: '33333333-3333-3333-3333-333333333333',
      name: 'Fresh Milk 1L',
      barcode: '8901234560001',
      category: 'Dairy',
      unit: '1 L',
      image_url: null,
      price: 60,
      in_stock: true,
    },
    storeId
  );
  const bakeryProd = mapShopProductToProduct(
    {
      product_id: '44444444-4444-4444-4444-444444444444',
      name: 'Whole Wheat Bread',
      barcode: '8901234560002',
      category: 'Bakery',
      unit: '400 g',
      image_url: null,
      price: 45,
      in_stock: true,
    },
    storeId
  );

  const categories = deriveCategoriesFromProducts([dairyProd, bakeryProd]);
  assert.equal(categories.length, 2);

  const dairyOnly = filterProducts([dairyProd, bakeryProd], storeId, 'cat-dairy', '');
  assert.equal(dairyOnly.length, 1);
  assert.equal(dairyOnly[0].name, 'Fresh Milk 1L');
});

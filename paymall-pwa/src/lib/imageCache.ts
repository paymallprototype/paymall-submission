import { GroceryDatabase } from '../types/grocery';

export const IMAGE_CACHE_NAME = 'paymall-images-v2';

let legacyCachePurged = false;

async function purgeLegacyImageCache(): Promise<void> {
  if (legacyCachePurged || typeof caches === 'undefined') return;
  legacyCachePurged = true;
  try {
    await caches.delete('paymall-images-v1');
  } catch {
    // Ignore Cache Storage deletion failures
  }
}

export function collectDatabaseImageUrls(db: GroceryDatabase): string[] {
  const urls = new Set<string>();
  for (const m of db.marts) {
    if (m.image && !m.image.startsWith('data:')) urls.add(m.image);
  }
  for (const c of db.categories) {
    if (c.image && !c.image.startsWith('data:')) urls.add(c.image);
  }
  for (const p of db.products) {
    if (p.image && !p.image.startsWith('data:')) urls.add(p.image);
  }
  for (const b of db.banners) {
    if (b.image && !b.image.startsWith('data:')) urls.add(b.image);
  }
  for (const o of db.orders) {
    if (o.martImage && !o.martImage.startsWith('data:')) urls.add(o.martImage);
    for (const item of o.items) {
      if (item.image && !item.image.startsWith('data:')) urls.add(item.image);
    }
  }
  return Array.from(urls);
}

export async function ensureImageCached(url: string): Promise<boolean> {
  if (!url || url.startsWith('data:') || typeof caches === 'undefined') {
    return false;
  }
  try {
    await purgeLegacyImageCache();
    const cache = await caches.open(IMAGE_CACHE_NAME);
    const existing = await cache.match(url);
    if (existing) {
      const existingType = existing.headers.get('content-type') || '';
      if (!existingType || existingType.startsWith('image/')) {
        return true;
      }
      await cache.delete(url);
    }

    try {
      const corsResp = await fetch(url, { mode: 'cors', credentials: 'omit' });
      const contentType = corsResp.headers.get('content-type') || '';
      if (corsResp.ok && (!contentType || contentType.startsWith('image/'))) {
        await cache.put(url, corsResp.clone());
        return true;
      }
    } catch {
      // Fall back to opaque no-cors response caching for cross-origin CDNs
    }

    if (url.startsWith('http://') || url.startsWith('https://')) {
      const opaqueResp = await fetch(url, { mode: 'no-cors', credentials: 'omit' });
      if (opaqueResp && opaqueResp.type === 'opaque') {
        await cache.put(url, opaqueResp.clone());
        return true;
      }
    }
  } catch {
    return false;
  }
  return false;
}

export async function prefetchInventoryImages(db: GroceryDatabase): Promise<number> {
  if (typeof caches === 'undefined') return 0;
  const urls = collectDatabaseImageUrls(db);
  const batchSize = 4;

  for (let i = 0; i < urls.length; i += batchSize) {
    const batch = urls.slice(i, i + batchSize);
    await Promise.allSettled(batch.map((u) => ensureImageCached(u)));
  }

  return getCachedImageCount();
}

export async function getCachedImageCount(): Promise<number> {
  if (typeof caches === 'undefined') return 0;
  try {
    const cache = await caches.open(IMAGE_CACHE_NAME);
    const keys = await cache.keys();
    return keys.length;
  } catch {
    return 0;
  }
}

export async function fileToCompressedDataUrl(
  file: File,
  maxDimension = 640
): Promise<{ dataUrl: string; mimeType: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read image file'));
    reader.onload = () => {
      const rawUrl = String(reader.result ?? '');
      const img = new Image();
      img.onerror = () => {
        resolve({ dataUrl: rawUrl, mimeType: file.type || 'image/jpeg' });
      };
      img.onload = () => {
        const scale = Math.min(1, maxDimension / Math.max(img.width, img.height));
        const width = Math.max(1, Math.round(img.width * scale));
        const height = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve({ dataUrl: rawUrl, mimeType: file.type || 'image/jpeg' });
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        const outMime = file.type === 'image/png' ? 'image/png' : 'image/jpeg';
        const dataUrl = canvas.toDataURL(outMime, 0.82);
        resolve({ dataUrl, mimeType: outMime });
      };
      img.src = rawUrl;
    };
    reader.readAsDataURL(file);
  });
}
